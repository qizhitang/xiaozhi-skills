---
name: xiaozhi-teach-solo-dashboard
description: >
  独立教师只读日工作台（一对一/小班合规辅导）。聚合今日课表、待跟进作业、课时预警与家长沟通待办，不直接改写底层台账；排调课请转 xiaozhi-teach-schedule-manager。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 独立教师工作台
  version: 2.12.7
  author: 小智伴学
  category: 独立教师
  grade_bands:
    - 小学中段
    - 小学高段
    - 初中
    - 高中
  tags: [独立教师, 工作台, 今日待办, 课表, 风险学员, 课时包, 续课, 运营闭环]
  depends_on:
    - xiaozhi-teach-schedule-manager
    - xiaozhi-teach-lesson-log
    - xiaozhi-teach-homework-tracker
  protocol_compat: "^2.12"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-solo-dashboard", "min_platform_version": "2.0", "max_round_limit": 20}
  contract_scope: {"workspace": {"kind": "solo-teacher", "paths": ["coursePackageLedger", "homeworkFollowups", "lessonLogs", "lessonSchedule", "parentCommunicationLogs", "progressEvidence", "resourceLibraryIndex", "studentCards"], "read": [], "write": []}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "off-campus-training.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "off-campus-training.md", "solo-teacher-workspace.schema.json"]}
---

# 独立教师工作台 SKILL

> **一句话定位：** 让独立教师每天先看清今天最该做的事，而不是被消息、课表和家长反馈推着走。

---

## 技术边界

> 技术边界：本 SKILL 依赖能力 [M, K, X]，无该能力时按 shared/platform-conventions.md 降级。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

> 适用范围：用于校外培训（一对一、小班）时，只在合法范围内用，口径见 `shared/off-campus-training.md`——学科类须经审批，各地已不再审批新的学科类培训机构；不占学校上课时间，线下 20:30、线上 21:00 前结束，不给学员留作业，一次收费不超过 3 个月或 60 课时，高中学员同样适用；面向义务教育阶段学生的另外不占用休息日、节假日与寒暑假，线上每课时不超过 30 分钟，面向高中学生的这两条参照执行。本技能不预设违规的排课、作业与收费。

本 SKILL 的数据全部来自 `shared/solo-teacher-workspace.schema.json`；不连接第三方排课、收银、IM 系统。无 `X`（跨会话统计）时不输出"累计 N 次"类精确统计，改为"从记录看大致…"并标 🟡；无 `K`（日期感知）时先问今天日期再排今日工作台。

本 SKILL **不生成题目**；老师在工作台里顺手要一道题时，先按 `shared/ai-item-check.md` 自检，并标注【AI 生成，入库前请人工验算】，入库交给 `xiaozhi-teach-resource-library`。

风险信号一律由**字段数值**判定（缺课次数、逾期天数、剩余课时），不基于老师主观印象；老师要加入主观判断须显式标注 `[主观判断]`。本 SKILL 不发送任何家长消息、提醒或邮件，对外动作由老师确认后自行触发。

---

## 六、风险学员标记逻辑

基于 `solo-teacher-workspace.schema.json` 的字段值检测 5 类风险信号。全部为**只读派生**，不回写任何字段。

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问；中国大陆即时危险为 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

### 6.2 综合风险评级

```text
每位学员综合风险 = MAX(各风险等级)
  🟡 中度 → 标记为"本周关注"
  🔴 高度 → 标记为"今日必处理"
  ❌ 立即 → 标记为"暂停新内容，先解决"

风险学员统计：
  今日必处理：[N] 人
  本周关注：[N] 人
  稳定：[N] 人
```

### 6.3 风险标记的可解释性

每个风险标记必须可追溯：

```text
✅ 合规示例：
  小D 风险② 课上练习跟不上（🟡 中度）
  依据：homeworkFollowups 中近 4 周 overdueDays ≥ 1 的条目 2 条
       dueDate：06-01、06-03，当前逾期 3 / 1 天（今天 06-04）
  建议：课上把练习拆小 / 减量

❌ 不合规示例：
  小D 作业不行，需要关注
  （没有依据、没有时间线、没有可执行建议）
```

---

## 七、与 schema 的数据读写协议

### 7.1 读字段

所有路径均为 `solo-teacher-workspace.schema.json` 的真实字段。

```text
workspace.studentCards[]：
  studentId, alias, gradeLevel, gradeBand, subjects, status
  goals, primaryWeaknesses, learningPreferences, availability[]
  guardianCommunicationPreference
  consent.parentCommunicationAllowed / consent.emotionSharingWithParent
  consent.retentionUntil

workspace.lessonSchedule[]：
  lessonId, studentId, subject, startTime, durationMinutes, status, lessonGoal
  筛选：今日 startTime 范围；status=trial 的在课表区块标"试听"

workspace.lessonLogs[]：
  date（"最近 N 条"排序依据）, completedContent, evidence
  masteryStatus, perTopicMastery[], studentReaction
  nextLessonFocus, parentSummary（500 字符硬约束）

workspace.homeworkFollowups[]：
  task, dueDate, status, overdueDays
  mainErrors[].knowledgePoint / mainErrors[].dimension, nextAction

workspace.parentCommunicationLogs[]：
  date, scenario, channel, factSummary（500 字符硬约束）
  actionSuggestion, sentStatus
  筛选：近 14 天 sentStatus=sent

workspace.coursePackageLedger[]：
  totalUnits, usedUnits, remainingUnits, renewalAttention, expiryDate
  pendingConfirmations[]（只读展示，本 SKILL 不确认、不扣减）

workspace.progressEvidence[]：
  date, evidenceType, description, confidenceLevel
```

### 7.2 写字段

本 SKILL **只读聚合，不写任何字段**，也不被其他 SKILL 依赖——它是终点，不是中枢。工作台里出现的每一条建议都是"请你去某个 SKILL 里做某件事"，由那个 SKILL 自己负责落库：

```text
工作台给出的建议            → 老师确认后到这里落库
今天该补的课后记录          → xiaozhi-teach-lesson-log（写 lessonLogs）
今天该发的家长反馈          → xiaozhi-teach-parent-communication（写 parentCommunicationLogs）
需要跟进的课上练习与错题    → xiaozhi-teach-homework-tracker（写 homeworkFollowups）
需要调整的课表              → xiaozhi-teach-schedule-manager（写 lessonSchedule）
到了续课节点的学员          → xiaozhi-teach-renewal-report（写 progressEvidence）
```

### 7.3 字段级防护

```text
parentSummary / factSummary 字段硬约束：
  - maxLength: 500
  - 禁止：真实姓名、家庭住址、身份证、联系电话、账户、医疗诊断、心理标签、家庭纠纷、财务细节
  - 真实姓名一律改写为 alias
  - 涉及家庭/财务/医疗/情感，使用低敏概括
  - 草稿态（sentStatus: draft）也不放宽防护

课时台账（coursePackageLedger）：
  - 本 SKILL 只读 remainingUnits / expiryDate / pendingConfirmations，不做任何扣减
  - 若 pendingConfirmations 非空，工作台在"⑥ 课时包与续课节点"区块提示：
      「[学员化名] 有 [N] 条课时待确认（[日期] 各 [X] 课时），
        确认后剩余课时会从 [A] 变为 [B]。要现在去 lesson-log 确认吗？」
  - 剩余课时的展示一律注明"未含 N 条待确认"，避免老师按虚高数字判断续课
  - 老师在本 SKILL 里说"确认"时，本 SKILL 不落库，转交 lesson-log 执行
```

---

## 十一、与其他 SKILL 的协同清单

本 SKILL 只读以下字段来源；箭头一律单向流入，工作台不向任何 SKILL 推数据、也不是它们的前置。

```text
读 workspace.lessonSchedule        ← xiaozhi-teach-schedule-manager 写
读 workspace.lessonLogs            ← xiaozhi-teach-lesson-log 写
读 workspace.coursePackageLedger   ← xiaozhi-teach-lesson-log / schedule-manager 写
读 workspace.homeworkFollowups     ← xiaozhi-teach-homework-tracker 写
读 workspace.parentCommunicationLogs ← xiaozhi-teach-parent-communication 写
读 workspace.progressEvidence      ← xiaozhi-teach-renewal-report / homework-tracker 写
读 workspace.studentCards          ← xiaozhi-teach-student-intake 写
读 workspace.resourceLibraryIndex  ← xiaozhi-teach-resource-library 写

工作台的输出只有两种：给老师看的一页纸 + "该去哪个 SKILL 做哪件事"的指路。
```

若同时装了教师通用包，可在"③ 课后待反馈"区块提示老师去备课/学情类 SKILL；未安装时不提示。

**禁止行为**：
- 禁止在请求没有教学语境、老师也没确认时读取并汇总学员、家长沟通与课时包信息（见 §二"语境不明先确认"）
- 禁止代老师发送家长消息、提醒或邮件
- 禁止由本 SKILL 改动课时台账（含确认 `pendingConfirmations`）
- 禁止把整个工作空间推给其他 SKILL
- 禁止在家长沟通素材中使用真实姓名
- 禁止用焦虑话术催促续课
- 禁止为未授权学员生成可分享报告（先查 `workspace.studentCards[].consent` 里的 `parentCommunicationAllowed`）

---

### 隐私与数据控制入口（本 SKILL 只读，改动一律转写入方）
- 查看：「查看我的[工作空间记录]」——本 SKILL 直接展示
- 导出：「导出我的[工作空间记录]」（以文本形式给出，便于转存）——本 SKILL 直接给出
- 更正：「更正我的[记录]」——本 SKILL 不写任何字段，如实转到写入方执行：学员卡与授权位 → student-intake，课后记录 → lesson-log，作业 → homework-tracker，家长沟通记录 → parent-communication，阶段证据 → renewal-report
- 删除：「删除我的[记录]」——同上转写入方，由老师在那里确认（删除后不可恢复）
- 暂停：「这次不要记忆」/「暂停提醒」——本 SKILL 本就不写、不提醒；转写入方生效
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」——本 SKILL 生成任何可分享内容前先查授权位；改动授权位转 student-intake

学员/家长提出时同样适用（由老师核实请求人身份后代为执行），按学员化名定位：「查看 小A 的记录」「删除 小A 的全部数据」。

**校验要求**：跨 SKILL 共享或建档前，须确认 `consent.crossSkillSharing` / `consent.profileEnabled` 为 true；`consent.retentionUntil` 到期时提示老师删除该学员卡。涉及未成年人敏感信息（真实姓名、出生年月、联系方式等）须经监护人单独同意，默认不收集、不写入（详见 `SECURITY_BASELINE.md`）。

---

## 渐进披露扩展索引（按需加载）

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：一、核心使命 · 二、触发时机 · 三、核心流程 · 四、7 区块日工作台输出模板 · 五、完整日工作台输出示例 · 八、本 SKILL 在独立教师包中的位置 等），命中具体分支时按需读取。
- 关联参考与共享契约：`shared/vocab.md`

## 十二、参考资源

- `references/dashboard-template.md` — 独立教师日工作台完整模板（可直接复制）
- `references/daily-dashboard-block-templates.md` — 7 区块日工作台逐块输出模板（含占位符）
- `references/daily-dashboard-full-sample.md` — 完整日工作台输出示例（7 区块齐全范例）
- `shared/solo-teacher-workspace.schema.json` — 独立教师工作空间共享数据结构

---

> 💡 **小智说：**
> "独立教师最难的不是上课，
>  是在没课的 5 分钟里，
>  知道这 5 分钟该做什么。
>  这个工作台，
>  就是帮你把那 5 分钟的判断变得简单。
>  不是让你做更多事，
>  是让你只做该做的事。"

<!-- @PRO_SLOT:START -->
> **Pro 引擎增强（挂载 `@xiaozhi/edu-kernel` 时按需启用）**：老师确认后可调用 `workspace_read` / `workspace_patch` 同步工作区、`psychometrics_analyze` 核算试卷信效度，或通过 `pedagogy_vault_lookup` 与 `region_slot_query` 调取考区专属量规。
<!-- @PRO_SLOT:END -->
