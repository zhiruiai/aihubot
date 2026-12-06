// A group alias counts only while its owner's membership and personal Bot still
// exist. Check bindings in batches across the separate platform and user databases.
use crate::{db::State, error::Result, workspace::WorkspaceStore};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};

#[derive(Default)]
pub(in crate::workspace) struct MemberBotCounts {
    hosts: HashMap<String, (Arc<WorkspaceStore>, Vec<(usize, String)>)>,
}

impl MemberBotCounts {
    pub(in crate::workspace) fn include(
        &mut self,
        store: &Arc<WorkspaceStore>,
        index: usize,
        conversation: &str,
    ) {
        self.hosts
            .entry(store.workspace_id.clone())
            .or_insert_with(|| (store.clone(), Vec::new()))
            .1
            .push((index, conversation.to_owned()));
    }

    pub(in crate::workspace) async fn complete(
        self,
        state: &State,
        covers: &mut [Value],
    ) -> Result<()> {
        let mut bindings = Vec::new();
        for (wid, (store, rooms)) in self.hosts {
            // The caller registered only groups whose roster this viewer can read.
            let batch: Vec<(i64, String, String, String, String, i64)> = sqlx::query_as(
                "SELECT json_extract(room.value,'$[0]'), b.conversation_id,b.owner_id,
                        b.source_workspace,b.source_agent,b.joined_at
                 FROM json_each(?) room
                 JOIN group_member_bots b ON b.conversation_id=json_extract(room.value,'$[1]')
                 JOIN agents a ON a.id=b.agent_id
                 JOIN conversations c ON c.id=b.conversation_id
                 WHERE json_extract(a.data,'$.groupMemberBot')=b.conversation_id
                   AND json_extract(a.data,'$.ownerUserId')=b.owner_id
                   AND json_extract(c.data,'$.isGroup')=1
                   AND json_extract(c.data,'$.isHumanDirect') IS NOT 1
                   AND EXISTS (SELECT 1 FROM json_each(c.data,'$.agentIds') WHERE value=b.agent_id)"
            ).bind(json!(rooms).to_string()).fetch_all(&store.pool).await?;
            bindings.extend(batch.into_iter().map(|(index, cid, owner, source, bot, joined)| {
                json!({"index":index,"host":wid,"cid":cid,"owner":owner,"source":source,"bot":bot,"joined":joined})
            }));
        }
        if bindings.is_empty() {
            return Ok(());
        }
        // Resolve the same personal workspace and membership epoch as active_source.
        let sources: Vec<(String,String,String)> = sqlx::query_as(
            "SELECT source.id,source.storage_key,json_group_array(json_array(
                       json_extract(b.value,'$.index'),json_extract(b.value,'$.bot'),p.user_id))
             FROM json_each(?) b
             JOIN collaboration_people p ON p.workspace_id=json_extract(b.value,'$.host')
                AND p.conversation_id=json_extract(b.value,'$.cid')
                AND p.user_id=json_extract(b.value,'$.owner') AND p.joined_at=json_extract(b.value,'$.joined')
             JOIN collaboration_groups g USING(workspace_id,conversation_id)
             JOIN users u ON u.id=p.user_id AND u.status='active'
             JOIN users creator ON creator.id=g.created_by AND creator.status='active'
             JOIN workspaces host ON host.id=p.workspace_id AND host.status='active'
             JOIN workspaces source ON source.id=json_extract(b.value,'$.source')
             WHERE source.id=(SELECT w.id FROM memberships m JOIN workspaces w ON w.id=m.workspace_id
                 WHERE m.user_id=p.user_id AND m.role='owner' AND w.kind='personal' AND w.status='active'
                 ORDER BY w.created_at,w.id LIMIT 1)
             GROUP BY source.id,source.storage_key"
        ).bind(json!(bindings).to_string()).fetch_all(&state.pool).await?;
        for (wid, key, candidates) in sources {
            let source = state.workspace.get(&wid, &key).await?;
            let counts: Vec<(i64,i64)> = sqlx::query_as(
                "SELECT json_extract(member.value,'$[0]') AS idx,COUNT(*)
                 FROM json_each(?) member JOIN agents a ON a.id=json_extract(member.value,'$[1]')
                 WHERE json_type(a.data,'$.sharedBot') IS NULL AND json_type(a.data,'$.groupMemberBot') IS NULL
                   AND (json_type(a.data,'$.ownerUserId') IS NULL
                     OR json_extract(a.data,'$.ownerUserId')=json_extract(member.value,'$[2]'))
                 GROUP BY idx"
            ).bind(candidates).fetch_all(&source.pool).await?;
            for (index, count) in counts {
                let total = &mut covers[index as usize]["avatarMemberCount"];
                *total = json!(total.as_i64().unwrap_or(0) + count);
            }
        }
        Ok(())
    }
}
