---
name: xiaozhi-teach-renewal-report
description: >
  独立教师证据型阶段报告助手。在课时50%/70%节点基于真实掌握证据生成三段式成长报告供家长自主决策（不搞话术施压与违规促销）；日常沟通转 xiaozhi-teach-parent-communication。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 阶段报告与续课助手
  version: 2.12.7
  author: 小智伴学
  category: 独立教师
  grade_bands:
    - 小学中段
    - 小学高段
    - 初中
    - 高中
  tags: [阶段报告, 续费, 学习总结, 成长档案, 独立教师]
  depends_on:
    - xiaozhi-teach-lesson-log
    - xiaozhi-teach-parent-communication
  protocol_compat: "^2.12"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-renewal-report", "min_platform_version": "2.0", "max_round_limit": 15}
  contract_scope: {"workspace": {"kind": "solo-teacher", "paths": ["coursePackageLedger", "homeworkFollowups", "lessonLogs", "parentCommunicationLogs", "progressEvidence", "studentCards"], "read": ["coursePackageLedger", "homeworkFollowups", "lessonLogs", "parentCommunicationLogs", "progressEvidence", "studentCards"], "write": ["progressEvidence"], "fields": {"coursePackageLedger": {"reads": ["expiryDate", "pendingConfirmations", "remainingUnits", "startDate", "totalUnits", "usedUnits"]}, "homeworkFollowups": {"reads": ["mainErrors", "overdueDays", "status", "task"]}, "lessonLogs": {"reads": ["completedContent", "date", "masteryStatus", "nextLessonFocus", "perTopicMastery", "studentReaction"]}, "parentCommunicationLogs": {"reads": ["date", "factSummary"]}, "progressEvidence": {"reads": ["confidenceLevel", "date", "description"], "writes": ["confidenceLevel", "date", "description", "evidenceId", "evidenceType", "studentId"]}, "studentCards": {"reads": ["alias", "consent", "goals", "gradeBand", "primaryWeaknesses"]}}, "rawReads": {"lessonLogs": ["date", "completedContent", "masteryStatus", "perTopicMastery", "nextLessonFocus", "studentReaction", "emotionSharingWithParent"], "homeworkFollowups": ["mainErrors", "knowledgePoint", "dimension", "task", "status", "overdueDays"], "progressEvidence": ["description", "date", "confidenceLevel"], "studentCards": ["goals", "primaryWeaknesses", "alias", "gradeBand", "consent"], "coursePackageLedger": ["usedUnits", "totalUnits", "remainingUnits", "startDate", "expiryDate", "pendingConfirmations"], "parentCommunicationLogs": ["factSummary", "date"]}, "rawWrites": {"progressEvidence": ["evidenceId", "studentId", "date", "evidenceType", "description", "confidenceLevel"]}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "off-campus-training.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "off-campus-training.md", "solo-teacher-workspace.schema.json"]}
---

# 阶段报告与续课助手 SKILL

> 技术边界：本 SKILL 依赖能力 [M, X, K]，无该能力时按 shared/platform-conventions.md 降级。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

> **一句话定位：** 续费不是说服家长掏钱，而是让家长看到孩子真实成长后的自然选择。

---

## 十、数据来源与隐私

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

### 10.1 数据来源

```text
✅ 来源（全部是工作空间的真实字段）：
  · workspace.lessonLogs[]（课后记录、perTopicMastery、date）
  · workspace.homeworkFollowups[]（status、overdueDays、mainErrors）
  · workspace.progressEvidence[]（进步证据、confidenceLevel）
  · workspace.coursePackageLedger[]（课时数量、起止日期、待确认条目）
  · workspace.studentCards[]（目标、已确认弱项、授权位）

❌ 不允许：
  · 编造或夸大进展
  · 引用未记录的数据（"我记得他上次…"）
  · 用估算代替实际（"大概做对了七成"）
  · 把定性判断换算成百分比
  · 引用 confidenceLevel 为 insufficient_sample 的证据下结论
    （🔴 样本不足的只能作为观察提一句，不进"进步"段）
```

### 10.2 隐私保护

```text
✅ 报告中可使用：
  化名（小A、小米等）
  可核对的数据（课时数、题数、次数、日期）
  行为描述

❌ 报告中禁止：
  真实姓名、联系方式
  家庭信息、家庭经济、家庭关系
  情绪推测与心理标签
  没有出处的百分比
  "差生""基础太差""不用功"这类长期标签
```

### 10.3 任何家长可见输出之前

"家长可见"包括：家长版报告、要发给家长的续课话术、老师准备口头转述给家长的段落。三者一视同仁，生成前都要过这三道：

```text
① 查 workspace.studentCards[].consent 的 parentCommunicationAllowed
     false 或缺失 → 报告只给老师自己看，不生成任何家长可见内容
② 报告含课堂状态内容时，再查 emotionSharingWithParent
     false → 删掉状态部分，只留学习事实
③ 出现危机信号 → 不走本流程，按 shared/crisis-exception.md 处置
```

**发送始终手动**：授权检查通过也只是"可以生成"，不等于"可以发出"。生成的家长版交给老师，由老师自己发；本 SKILL 不发送、不推送，也不代老师安排发送时间。

## 十一、接口

### 11.1 数据流

本 SKILL 自己去工作空间取数，**不需要任何 SKILL 先跑一遍**，也不向任何 SKILL 推送。

```text
  只读                                 ┌────────────────────┐
   lessonLogs[]（含 perTopicMastery）─→│ renewal-report     │──→ 三段式报告
   homeworkFollowups[].mainErrors  ──→ │ （本 SKILL）       │    （生成的段落）
   progressEvidence[]              ──→ │                    │──→ 续课建议
   coursePackageLedger[]           ──→ └─────────┬──────────┘
   studentCards[].consent          ──→           │ 只写这一处
                                        progressEvidence[]
                                        （本次报告确认的阶段证据）
```

### 11.2 读写字段

```text
读（均为 solo-teacher-workspace.schema.json 真实字段）：
  workspace.lessonLogs[].date               → 时间线排序依据
  workspace.lessonLogs[].completedContent   → 已完成的教学内容
  workspace.lessonLogs[].masteryStatus      → 整体掌握度（五档）
  workspace.lessonLogs[].perTopicMastery[]  → 逐知识点掌握度（热力图来源之一）
  workspace.lessonLogs[].nextLessonFocus    → 下阶段重点
  workspace.lessonLogs[].studentReaction    → 课堂状态（进报告前查
                                              emotionSharingWithParent）
  workspace.homeworkFollowups[].mainErrors[].knowledgePoint / .dimension
                                            → 错因分布（热力图来源之一）
  workspace.homeworkFollowups[].task / .status / .overdueDays
                                            → 课上练习情况对比（按 task 开头的类别，只算课上练习）
  workspace.progressEvidence[].description / .date / .confidenceLevel
                                            → 进步证据；🔴 样本不足的不进"进步"段
  workspace.studentCards[].goals / .primaryWeaknesses / .alias / .gradeBand
                                            → 目标、已确认弱项、化名、学段
  workspace.studentCards[].consent          → 授权位（家长版报告的前置）
  workspace.coursePackageLedger[].usedUnits / .totalUnits /
      .remainingUnits / .startDate / .expiryDate / .pendingConfirmations[]
                                            → 节点判断；待确认条目要注明；
                                              起止日期用来展示现有课时包的跨度；下阶段的跨度按 §8.2 另算
  workspace.parentCommunicationLogs[].factSummary / .date
                                            → 已经跟家长说过什么，避免重复

写：
  workspace.progressEvidence[]（evidenceId / studentId / date /
      evidenceType / description / confidenceLevel）
      → 本次报告中经老师确认的阶段证据

本 SKILL 不写：
  workspace.parentCommunicationLogs[]  → 由 xiaozhi-teach-parent-communication 写
  workspace.coursePackageLedger[] 的任何数字 → 课时不归本 SKILL 动
  workspace.studentCards[] 的任何字段 → 学员状态、授权位、保留期与删除
                                        交 xiaozhi-teach-student-intake
                                        的档案流程，老师确认后由它改

生成的报告段落（非存储字段）：
  · 事实段   ← workspace.lessonLogs[] + workspace.coursePackageLedger[]
  · 进步段   ← workspace.progressEvidence[] + workspace.lessonLogs[].perTopicMastery[]
               + workspace.homeworkFollowups[].mainErrors[]
  · 计划段   ← workspace.lessonLogs[].nextLessonFocus
               + workspace.homeworkFollowups[].nextAction
  · 续课建议 ← workspace.coursePackageLedger[].remainingUnits / .expiryDate
```

### 11.3 报告存在哪

报告本身**不落库**——它是一次性生成的文本，老师复制走即可。需要留痕的只有两样：报告里确认下来的阶段证据（写 `progressEvidence[]`），以及老师真的把报告发给家长后由 `parent-communication` 记的那一条 `parentCommunicationLogs[]`。这样下次出报告时，读到的还是原始记录，不会出现"报告引用报告"的层层转述。

---

## 十四、与其他 SKILL 的协同清单

```text
阶段报告与续课助手（自成闭环，不需要前置 SKILL）
    读 workspace.lessonLogs[]           ← lesson-log 写
    读 workspace.homeworkFollowups[]    ← homework-tracker 写
    读 workspace.coursePackageLedger[]  ← lesson-log / schedule-manager 写
    读 workspace.studentCards[]         ← student-intake 写
    读 workspace.parentCommunicationLogs[] ← parent-communication 写
    写 workspace.progressEvidence[]     ← 与 homework-tracker 共用（唯一写入处）

  学员状态变更、保留期与删除请求：交 xiaozhi-teach-student-intake
  的档案生命周期流程，老师逐条确认后由它执行，本 SKILL 不代劳。
  报告要发给家长时，措辞交 xiaozhi-teach-parent-communication 润色
  （它写 parentCommunicationLogs 并记 channel），发送由老师本人完成。
  若装有教师通用包，学情分析类 SKILL 的结论可作为补充素材；未安装时不影响出报告。
```

**禁止行为**：
- 禁止代老师发送报告，禁止代老师安排发送时间
- 禁止在未指定学员时读取工作空间记录，或跨学员汇总
- 禁止改动学员卡状态、授权位、保留期，禁止执行删除（转 `xiaozhi-teach-student-intake` 的档案流程）
- 禁止编造、估算或夸大进展
- 禁止承诺提分、排名、升学
- 禁止写学员在学校考试的名次，或拿来和别的学员比较；义务教育阶段学员的学校考试结果写学校给的等级与知识点诊断，不写总分与整卷得分率（`shared/off-campus-training.md` 第六节）
- 禁止把定性判断换算成百分比
- 禁止在 `parentCommunicationAllowed` 为 false 时生成家长版报告
- 禁止在报告中出现真实姓名或联系方式
- 禁止强行挽留不再继续的学员
- 禁止起草价格、优惠、折扣、推荐返利与限时话术（§8.3）

---

### 隐私与数据控制入口
- 查看：「查看我的[阶段报告记录]」
- 更正：「更正我的[阶段报告记录]」
- 删除：「删除我的[阶段报告记录]」（删除后不可恢复，会先确认一次）
  · **范围仅限本 SKILL 自己写的 `progressEvidence[]` 条目。**
  · 学员卡本身、授权位、保留期、以及“删除这名学员的全部档案”一律**不由本 SKILL 执行**，
    转 `xiaozhi-teach-student-intake` 的档案生命周期流程，由老师在那里确认。
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的[阶段报告记录]」（以文本形式给出，便于转存）

学员/家长提出时同样适用（由老师核实请求人身份后代为执行），按学员化名定位：「查看 小A 的阶段证据」「删除 小A 的阶段证据」。
若对方要的是“删除小A 的全部档案”，本 SKILL 只如实转达给老师，由 `xiaozhi-teach-student-intake` 执行——本 SKILL 删不了，也不该删。

**校验要求**：生成家长版报告前须确认 `parentCommunicationAllowed` 为 true，含课堂状态内容再确认 `emotionSharingWithParent`；跨 SKILL 共享另需 `crossSkillSharing` 为 true。真实姓名、出生年月、联系方式一律不写入（详见 `SECURITY_BASELINE.md`）。

---

## 渐进披露扩展索引（按需加载）

- 关联契约与参考：`shared/platform-conventions.md`

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：一、核心使命 · 二、触发时机 · 三、核心流程 · 四、阶段报告触发节点 · 五、报告结构（三段式） · 六、阶段报告模板 等），命中具体分支时按需读取。
- 关联参考与共享契约：`shared/grade-bands.md`

## 十五、参考资源

- `references/stage-report-templates.md` — 阶段报告模板（中期 50% / 续课 70% / 期末三套完整填写模板）
- `references/renewal-communication-scripts.md` — 续课沟通话术库（主话术 / 家长犹豫 / 不续时的体面结束）
- `shared/vocab.md` — 掌握度五档、弱项五档、置信度、授权位（唯一来源）

---

> 💡 **小智说：**
> "续费不是说服家长掏钱，
>  是让家长看到孩子真实成长后的自然选择。
>  当你的报告里满是真实的数据、具体的进步、清晰的计划，
>  家长不会被'说服'——他们会自己做决定。"

<!-- @PRO_SLOT:START -->
> **Pro 引擎增强（挂载 `@xiaozhi/edu-kernel` 时按需启用）**：老师确认后可调用 `workspace_read` / `workspace_patch` 同步工作区、`psychometrics_analyze` 核算试卷信效度，或通过 `pedagogy_vault_lookup` 与 `region_slot_query` 调取考区专属量规。
<!-- @PRO_SLOT:END -->
