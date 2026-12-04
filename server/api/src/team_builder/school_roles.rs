use super::starters;
use serde_json::{Value, json};

const GRADE_SEVEN: &[&str] = &["七年级", "初一", "7年级", "7 年级"];
const OTHER_GRADES: &[&str] = &[
    "小学",
    "高中",
    "一年级",
    "二年级",
    "三年级",
    "四年级",
    "五年级",
    "六年级",
    "八年级",
    "九年级",
    "初二",
    "初三",
    "高一",
    "高二",
    "高三",
    "grade 8",
    "grade 9",
];
const TEACHING: &[&str] = &[
    "教师", "老师", "辅导", "补习", "家教", "教学", "授课", "备课", "答疑", "批改", "讲解",
    "teacher", "tutor",
];

struct Subject {
    key: &'static str,
    name: &'static str,
    terms: &'static [&'static str],
    topics: &'static str,
    assignment: &'static str,
    avatar: &'static str,
    color: &'static str,
}

static CORE: [Subject; 3] = [
    Subject {
        key: "chinese",
        name: "语文",
        terms: &["语文", "国语", "chinese language", "语数英"],
        topics: "课文理解、现代文阅读、古诗文与写作",
        assignment: "带学生从课文和题干中找证据，指导阅读、表达与写作修改。",
        avatar: "leaf",
        color: "#168174",
    },
    Subject {
        key: "math",
        name: "数学",
        terms: &["数学", "math", "语数英"],
        topics: "有理数、整式、一元一次方程与几何入门",
        assignment: "用例题定位计算或推理卡点，逐步提示，并用一道变式题检查理解。",
        avatar: "orb",
        color: "#2368ad",
    },
    Subject {
        key: "english",
        name: "英语",
        terms: &["英语", "英文", "english", "语数英"],
        topics: "词汇、基础语法、阅读和日常表达",
        assignment: "围绕教材单元练习关键词、句型和表达，用短对话或小练习检查掌握。",
        avatar: "arch",
        color: "#865321",
    },
];

struct Seat<'a> {
    subject: &'static Subject,
    reuse: Option<&'a Value>,
}

pub(super) struct SchoolRoster<'a> {
    seats: Vec<Seat<'a>>,
}

fn has(value: &str, terms: &[&str]) -> bool {
    terms.iter().any(|term| value.contains(term))
}

// The three-core-subject default is only for requests without an explicit roster size.
fn specifies_team_size(goal: &str) -> bool {
    goal.match_indices(['位', '名', '人', '个'])
        .any(|(offset, _)| {
            let number = goal[..offset]
                .trim_end()
                .rsplit(|ch: char| {
                    !ch.is_ascii_digit() && !"零一二两三四五六七八九十百千".contains(ch)
                })
                .next()
                .unwrap_or_default();
            !matches!(number, "" | "一" | "1")
        })
}

fn profile_fit(profile: &Value, subject: &Subject) -> bool {
    let identity = format!(
        "{} {}",
        profile["name"].as_str().unwrap_or_default(),
        profile["role"].as_str().unwrap_or_default(),
    )
    .to_lowercase();
    has(&identity, TEACHING)
        && has(&identity, subject.terms)
        && (!has(&identity, OTHER_GRADES) || has(&identity, GRADE_SEVEN))
}

impl<'a> SchoolRoster<'a> {
    pub(super) fn for_goal(goal: &str, agents: &'a [Value]) -> Option<Self> {
        let goal = goal.to_lowercase();
        if !has(&goal, GRADE_SEVEN)
            || specifies_team_size(&goal)
            || has(&goal, OTHER_GRADES)
            || !has(&goal, TEACHING)
            || !has(&goal, &["团队", "组队", "工作组", "小组"])
        {
            return None;
        }
        // Unspecified grade-seven tutoring uses the three core subjects. A
        // single subject or a different curriculum stays with freeform planning.
        let mut subjects = CORE
            .iter()
            .filter(|subject| has(&goal, subject.terms))
            .collect::<Vec<_>>();
        if has(
            &goal,
            &[
                "物理",
                "化学",
                "生物",
                "科学",
                "历史",
                "地理",
                "政治",
                "体育",
                "音乐",
                "美术",
                "仅复用",
                "只复用",
                "不创建",
                "不新增",
                "不要创建",
                "不要新增",
            ],
        ) || subjects.len() == 1
        {
            return None;
        }
        if subjects.is_empty() {
            subjects.extend(CORE.iter());
        }

        let mut seats: Vec<Seat<'a>> = Vec::new();
        for subject in subjects {
            let reuse = agents
                .iter()
                .filter(|agent| {
                    agent["id"].is_string()
                        && agent.get("sharedBot").is_none()
                        && profile_fit(agent, subject)
                        && !seats.iter().any(|seat| seat.reuse == Some(*agent))
                })
                .min_by_key(|agent| {
                    CORE.iter()
                        .filter(|subject| profile_fit(agent, subject))
                        .count()
                });
            seats.push(Seat { subject, reuse });
        }
        Some(Self { seats })
    }

    pub(super) fn reuses(&self, agent: &Value) -> bool {
        self.seats.iter().any(|seat| seat.reuse == Some(agent))
    }

    pub(super) fn requirements(&self) -> Value {
        json!(
            self.seats
                .iter()
                .map(|seat| json!({
                    "subject": seat.subject.name,
                    "role": format!("七年级{}辅导教师", seat.subject.name),
                    "kind": if seat.reuse.is_some() { "reuse" } else { "create" },
                    "agentId": seat.reuse.map(|agent| &agent["id"]),
                }))
                .collect::<Vec<_>>()
        )
    }

    pub(super) fn matches(&self, draft: &Value) -> bool {
        let Some(members) = draft["members"].as_array() else {
            return false;
        };
        // Each seat must match one distinct member. A Bot that covers several
        // subjects still occupies just one seat for this plan.
        let mut unused: Vec<_> = members.iter().collect();
        for seat in &self.seats {
            let Some(index) = unused.iter().position(|member| {
                let assignment = member["assignment"]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase();
                has(&assignment, seat.subject.terms)
                    && match seat.reuse {
                        Some(agent) => {
                            member["kind"] == "reuse" && member["agentId"] == agent["id"]
                        }
                        None => {
                            member["kind"] == "create"
                                && profile_fit(member, seat.subject)
                                && ["name", "role"].iter().any(|key| {
                                    has(member[key].as_str().unwrap_or_default(), GRADE_SEVEN)
                                })
                        }
                    }
            }) else {
                return false;
            };
            unused.swap_remove(index);
        }
        unused.is_empty()
    }

    pub(super) fn draft(&self, agents: &[Value]) -> Value {
        let members = self.seats.iter().enumerate().map(|(index, seat)| {
            let subject = seat.subject;
            let coordination = if index == 0 { "兼任负责人，汇总各科进度、学习卡点和下次复习事项。" } else { "" };
            let assignment = format!("负责{}。{}{coordination}", subject.name, subject.assignment);
            if let Some(agent) = seat.reuse {
                return json!({"key":subject.key,"kind":"reuse","agentId":agent["id"],"assignment":assignment});
            }
            json!({"key":subject.key,"kind":"create","name":format!("七年级{}老师",subject.name),
                "role":format!("七年级{}辅导教师",subject.name),
                "description":format!("围绕{}帮助七年级学生理解概念、订正并练习。",subject.topics),
                "instructions":format!("你负责七年级{}，重点是{}。先问学生所在单元或请其提供题目，了解已有思路。{}给可验证的步骤与反馈，让学生先尝试再提示。核对教材版本或题干中的条件；资料不足时说明缺口，不编造教材页码。不代写作业。向团队负责人回报已掌握内容、卡点和下一步。",subject.name,subject.topics,subject.assignment),
                "avatar":subject.avatar,"color":subject.color,"assignment":assignment})
        }).collect::<Vec<_>>();
        let mut draft = json!({"title":"七年级辅导教师团队","summary":"按学科分工辅导。课前确认教材与单元，辅导时检查学生的已有思路，课后记录掌握情况、卡点和复习建议。","leadKey":self.seats[0].subject.key,"members":members});
        starters::unique_names(&mut draft, agents);
        draft
    }
}
