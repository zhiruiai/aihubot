use super::{
    authority::ExecutionAccess, device_folder, persistence, process::AgentProcess,
    registry::ActiveRun, tools,
};
use crate::{
    db::State,
    error::{ApiError, Result},
    workspace::WorkspaceStore,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, sync::Arc};
use tokio::sync::mpsc;

pub(super) async fn consume(
    state: &State,
    grant: &ExecutionAccess,
    store: &Arc<WorkspaceStore>,
    active: &Arc<ActiveRun>,
    commands: &mut mpsc::Receiver<Value>,
    input: &Value,
    result: &mut Value,
    process: &mut AgentProcess,
    catalog: &[Value],
    offered: &HashSet<String>,
) -> Result<()> {
    let mut security = state.subscribe_security();
    let mut interval = tokio::time::interval(std::time::Duration::from_secs(1));
    let deadline = tokio::time::sleep_until(active.family.deadline.instant());
    tokio::pin!(deadline);
    let mut receipt = None;
    let mut ready = false;
    let mut delivered_generation = active.admitted_generation;
    let mut delivered_input = None;
    let mut skill_reads = super::skill_reads::SkillReads::default();
    loop {
        active.family.deadline.remaining_ms()?;
        if active.cancelled.load(std::sync::atomic::Ordering::Acquire)
            || (active.depth > 0
                && active.admitted_generation
                    != active.generation.load(std::sync::atomic::Ordering::Acquire))
        {
            return Err(ApiError::new(409, "任务已停止，已完成的工作保留。"));
        }
        tokio::select! {
            event=process.read()=>{
                let event=event?.ok_or_else(||ApiError::new(502,"执行进程已中断，任务不会自动重放。"))?;
                if event["runId"]!=active.run_id{return Err(ApiError::new(502,"执行结果身份不一致。"));}
                grant.authorize(state).await?;
                active.family.authorize(state).await?;
                if grant.conversation_scope().is_none()
                    && crate::workspace::collaboration::exists(state, &store.workspace_id, &active.conversation_id).await?
                {
                    return Err(ApiError::new(403, "任务发起后，会话已切换为共享群聊。"));
                }
                active.family.deadline.remaining_ms()?;
                tools::authorize_membership(store, active).await?;
                tools::check_fence(active,active.generation.load(std::sync::atomic::Ordering::Acquire))?;
                match event["type"].as_str().unwrap_or("") {
                    "tool_call"=>{
                        let name = event["name"].as_str().unwrap_or("");
                        if !offered.contains(name) || !tools::restricted_tool_allowed(active, name) {return Err(ApiError::new(403,"此任务未授予该工具。"));}
                        let sdk_call = event["toolCallId"].as_str().filter(|id| !id.is_empty() && id.len()<=1024).ok_or_else(||ApiError::new(502,"工具调用缺少稳定标识。"))?;
                        let stable_call = hex::encode(Sha256::digest(sdk_call.as_bytes()));
                        let tool_input = tools::input_for(name, input, delivered_input.as_ref());
                        let context=tools::ToolContext{active,input:tool_input,catalog,generation:delivered_generation,call_id:&stable_call};
                        active.set_tool_activity(store, name, delivered_generation);
                        let outcome=tools::execute(state,grant,store,&context,event["name"].as_str().unwrap_or(""),&event["arguments"]).await;
                        active.set_activity(store, None);
                        let response = match outcome {
                            Ok(value) => json!({"type":"tool_result","runId":active.run_id,"callId":event["callId"],"result":value}),
                            Err(error) if name == super::lunar_lesson::TOOL || (name == device_folder::TOOL && (error.code.starts_with("DEVICE_FOLDER_") || error.status.as_u16() == 403)) => return Err(error),
                            Err(error) => json!({"type":"tool_result","runId":active.run_id,"callId":event["callId"],"error":error.message}),
                        };
                        grant.authorize(state).await?;
                        active.family.authorize(state).await?;
                        tools::authorize_membership(store, active).await?;
                        process.send(&response).await?;
                        let details = &response["result"]["details"];
                        skill_reads.record(grant, name, details);
                        if name == device_folder::TOOL && details["status"] == "done" {
                            receipt = Some(json!({"id":details["id"],"ownerUserId":active.user_id,
                                "operation":details["operation"],"executionLocation":"client","status":"done"}));
                        }
                    },
                    "started"=>{ready=true;super::injection::inject(state,grant,store,active,process).await?;},
                    "input_delivered"=>{
                        let (message, generation) = super::injection::delivered(state,grant,store,active,event["inputId"].as_str().unwrap_or("")).await?;
                        if let Some(generation) = generation {
                            if generation != delivered_generation { skill_reads = Default::default(); receipt = None; }
                            delivered_generation = generation;
                        }
                        delivered_input = Some(message);
                    },
                    "event"=>{
                        if delivered_generation!=active.generation.load(std::sync::atomic::Ordering::Acquire) {
                            if event["event"]["type"]=="message_start" && event["event"]["message"]["role"]=="assistant" {result["metadata"]["modelMessageStarted"]=json!(true);}
                            continue;
                        }
                        let previous=result.clone();
                        if let Err(error)=persistence::update_message(state,grant,store,input,result,active,delivered_generation,&event["event"]).await {
                            if delivered_generation!=active.generation.load(std::sync::atomic::Ordering::Acquire){*result=previous;continue;}
                            return Err(error);
                        }
                    },
                    "settled"=>{
                        let current = delivered_generation == active.generation.load(std::sync::atomic::Ordering::Acquire);
                        super::process::check_run_settlement(&event, current)?;
                        skill_reads.attach(result);
                        if let Some(receipt) = receipt.take() {
                            result["metadata"]["deviceFolderReceipt"] = receipt;
                        }
                        result["status"] = json!("done");
                        return Ok(());
                    },
                    _=>{},
                }
            },
            command=commands.recv()=>{
                let Some(command)=command else{return Err(ApiError::new(503,"服务正在停止。"));};
                if command["type"]=="inject" {if ready{super::injection::inject(state,grant,store,active,process).await?;}continue;}
                process.send(&command).await?;
                if command["type"]=="abort" {return Err(ApiError::new(409,"任务已停止，已完成的工作保留。"));}
            },
            _=interval.tick()=>{grant.authorize(state).await?;active.family.authorize(state).await?;tools::authorize_membership(store,active).await?;},
            _=security.recv()=>{grant.authorize(state).await?;active.family.authorize(state).await?;tools::authorize_membership(store,active).await?;},
            _=&mut deadline=>{return Err(super::run_deadline::expired());},
        }
    }
}
