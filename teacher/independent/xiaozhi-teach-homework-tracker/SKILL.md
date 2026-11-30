---
name: xiaozhi-teach-homework-tracker
description: >
  独立教师练习跟进与错因计数管家。追踪练习完成状态、按通用四维归类错因并维护独立教师工作区28天顽固计数；讲义题库检索转 xiaozhi-teach-resource-library。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 作业跟进管家
  version: 2.12.7
  author: 小智伴学
  category: 独立教师
  grade_bands:
    - 小学中段
    - 小学高段
    - 初中
    - 高中
  tags: [作业跟进, 错题回流, 状态追踪, 预诊断, 独立教师]
  depends_on:
    - xiaozhi-teach-lesson-log
  protocol_compat: "^2.12"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-homework-tracker", "min_platform_version": "2.0", "max_round_limit": 12}
  contract_scope: {"workspace": {"kind": "solo-teacher", "paths": ["homeworkFollowups", "lessonLogs", "progressEvidence", "studentCards"], "read": ["homeworkFollowups", "lessonLogs", "studentCards"], "write": ["homeworkFollowups", "progressEvidence", "studentCards"], "fields": {"homeworkFollowups": {"reads": ["dueDate", "mainErrors", "overdueDays", "status", "task"], "writes": ["dueDate", "mainErrors", "nextAction", "overdueDays", "status", "task"]}, "lessonLogs": {"reads": ["date", "nextLessonFocus"]}, "progressEvidence": {"writes": ["confidenceLevel", "date", "description", "evidenceType"]}, "studentCards": {"reads": ["goals", "gradeBand", "gradeLevel", "primaryWeaknesses", "status"], "writes": ["primaryWeaknesses"]}}, "rawReads": {"homeworkFollowups": ["task", "dueDate", "status", "overdueDays", "mainErrors", "knowledgePoint", "dimension"], "studentCards": ["primaryWeaknesses", "goals", "gradeLevel", "gradeBand", "status"], "lessonLogs": ["nextLessonFocus", "date"]}, "rawWrites": {"homeworkFollowups": ["task", "dueDate", "status", "overdueDays", "mainErrors", "nextAction"], "progressEvidence": ["evidenceType", "description", "date", "confidenceLevel"], "studentCards": ["primaryWeaknesses"]}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "off-campus-training.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "off-campus-training.md", "solo-teacher-workspace.schema.json"]}
---

# 作业跟进管家 SKILL

> **一句话定位：** 作业不是任务清单，而是下一节课的诊断 X 光——跟进它，不是为了完成它，而是为了发现下一节课该讲什么。

---

## 技术边界

> 技术边界：本 SKILL 依赖能力 [M, X, K]，无该能力时按 shared/platform-conventions.md 降级。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

> 适用范围：用于校外培训（一对一、小班）时，只在合法范围内用，口径见 `shared/off-campus-training.md`——学科类须经审批，各地已不再审批新的学科类培训机构；不占学校上课时间，线下 20:30、线上 21:00 前结束，不给学员留作业，一次收费不超过 3 个月或 60 课时，高中学员同样适用；面向义务教育阶段学生的另外不占用休息日、节假日与寒暑假，线上每课时不超过 30 分钟，面向高中学生的这两条参照执行。本技能不预设违规的排课、作业与收费。本技能只跟进课上练习与学员带来的学校作业、考试错题，不登记回家做的作业。

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问；中国大陆即时危险为 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

只追踪低敏信息（完成度、错因维度、知识点、提交时间）；不收集作业原文、答案、家庭辅导情况。不替老师判分，不追未交、不起草催交话术，也不向家长或学员发任何消息——要跟家长说课上的情况时，由老师带到家长沟通助手（`xiaozhi-teach-parent-communication`）起草、自己发出。无 `X` 时不给"累计错 N 次"的精确统计，改为把已知的几次列出来请老师自己数。

---

## 十一、接口

### 11.1 数据流

本 SKILL 自成闭环：老师在这里登记课上练习与学员带来的学校作业、考试错题，在这里记错因、在这里确认弱项。不需要任何 SKILL 先跑一遍，也不向任何 SKILL 推送。

```text
  老师口述 ──→┌──────────────────────┐ ──→ 老师带走一份"下节课讲什么"
              │ homework-tracker     │
              │ （本 SKILL）         │
              └──────────┬───────────┘
                         │ 只写这三处
       ┌─────────────────┼─────────────────┐
       ↓                 ↓                 ↓
 homeworkFollowups  progressEvidence   studentCards
 （状态/错因/动作）  （阈值证据）      （确认后的弱项）
```

### 11.2 读写字段

均为 `solo-teacher-workspace.schema.json` 的真实字段。

```text
读：
  workspace.homeworkFollowups[].task / .dueDate / .status / .overdueDays
      → 本 SKILL 自己登记的课上练习与学校作业条目（历次）
  workspace.homeworkFollowups[].mainErrors[].knowledgePoint / .dimension
      → 历次错因，用于 vocab §5 计数
  workspace.studentCards[].primaryWeaknesses / .goals / .gradeLevel / .gradeBand
      → 学员基线（已确认弱项、目标、年级、学段）
  workspace.studentCards[].status
      → 为"暂停记录"或"已结课"时，不再写入任何新条目
  workspace.lessonLogs[].nextLessonFocus / .date
      → 上次课设定的重点，用于对照作业表现

写：
  workspace.homeworkFollowups[].task / .dueDate
      → 老师登记的内容（task 开头写类别与日期，28 天计数按这个日期算）；课上练习的 dueDate 是约定做完的那节课，学校作业、考试错题不填
  workspace.homeworkFollowups[].status
      → 七档枚举之一（已布置/已提交/部分提交/未交/已批改/已订正/已减免）
  workspace.homeworkFollowups[].overdueDays
      → 逾期天数：从 dueDate 算到做完那天（已提交、已批改、已订正），做完后不再增加；还没做完的算到当前日期；已减免的记 0（无 dueDate 时不写）
  workspace.homeworkFollowups[].mainErrors[]
      → 每条 {knowledgePoint, dimension, teacherCategory?}，dimension 必填
  workspace.homeworkFollowups[].nextAction
      → 跟进动作；自由描述放这里，不塞进 mainErrors
  workspace.progressEvidence[].evidenceType / .description / .date / .confidenceLevel
      → 阈值命中证据、订正证据、攻克证据
  workspace.studentCards[].primaryWeaknesses
      → 仅在老师逐条确认后追加（§7.2），上限 5 条

派生视图（实时计算，不落库）：
  完成度        ← 由 workspace.homeworkFollowups[].status 聚合（只算课上练习）
  错因分布      ← 由 workspace.homeworkFollowups[].mainErrors[].dimension 聚合
  顽固计数      ← 由 mainErrors 跨条目按 shared/vocab.md §5 比对
  需跟进标记    ← 由 workspace.homeworkFollowups[].overdueDays 统计

生成的报告段落（非存储字段）：
  下节课预诊断  ← 事实来源为 workspace.homeworkFollowups[].mainErrors；
                  老师若要留档，由 lesson-log 写入 lessonLogs[].nextLessonFocus
```

### 11.3 谁来读这些字段

其他 SKILL 直接读工作空间字段即可，不经由本 SKILL：`xiaozhi-teach-solo-dashboard` 读 `overdueDays` 提示课上练习没补上的学员，`xiaozhi-teach-renewal-report` 读 `mainErrors`、`progressEvidence` 与 `task` / `status` / `overdueDays`（按 task 开头的类别只算课上练习）做阶段报告，`xiaozhi-teach-parent-communication` 读 `task`、`status` 与 `nextAction` 起草家长反馈（两类按 task 开头的类别分开说；只说课上情况与错因，不催交；发送前查 `consent.parentCommunicationAllowed`）。

---

## 十四、与其他 SKILL 的协同清单

```text
作业跟进管家（自成闭环，不需要前置 SKILL）
    读 workspace.studentCards[]      ← student-intake 建卡
    读 workspace.lessonLogs[]        ← lesson-log 写课后重点
    写 workspace.homeworkFollowups[] ← 本 SKILL 唯一写入方
    写 workspace.progressEvidence[]  ← 与 renewal-report 共用
    写 workspace.studentCards[].primaryWeaknesses ← 老师确认后

  其他 SKILL 需要作业数据时，直接读上述字段，不经过本 SKILL。
  若装有教师通用包，可把错因分布带给 student-analyzer / exam-designer
  做进一步分析或出课上练习的题；未安装时本 SKILL 的输出已可直接用。
```

**禁止行为**：
- 禁止登记布置给学员回家做的作业；禁止追未交、起草或代发催交消息（无论发给学员还是家长）
- 禁止在记录中出现学员真实姓名
- 禁止存储作业错题原文或学员答题原文（只存 knowledgePoint + dimension）
- 禁止对所有学员用同一种跟进方式
- 禁止未经老师确认就写 `studentCards[].primaryWeaknesses`
- 禁止在 `status` 里造枚举外的值

---

### 隐私与数据控制入口
- 查看：「查看我的[作业记录]」
- 更正：「更正我的[作业记录]」
- 删除：「删除我的[作业记录]」——据此写进学员卡的弱项条目与阶段证据一并列出，老师确认后同删；删除后不可恢复
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的[作业记录]」（以文本形式给出，便于转存）

学员/家长提出时同样适用（由老师核实请求人身份后代为执行），按学员化名定位：「查看 小A 的作业记录」「删除 小A 的全部作业记录」。

**校验要求**：跨 SKILL 共享或建档前，须确认 `consent.crossSkillSharing` / `consent.profileEnabled` 为 true；学员卡 `status` 为"暂停记录"时不再写入新条目。涉及未成年人敏感信息（真实姓名、出生年月、联系方式等）须经监护人单独同意，默认不收集、不写入（详见 `SECURITY_BASELINE.md`）。

---

## 渐进披露扩展索引（按需加载）

- 关联契约与参考：`shared/ai-item-check.md`

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：一、核心使命 · 二、触发时机 · 三、核心流程 · 四、作业状态（对齐工作空间 schema） · 五、完成度追踪 · 十、需要跟进的学员标记 等），命中具体分支时按需读取。

## 十五、参考资源

- `references/completion-tracking-views.md` — 单学员/学员列表完成度视图模板
- `references/error-reflow-checklist-template.md` — 错题回流清单模板
- `references/persistent-weakness-file-template.md` — 顽固弱项档案模板
- `references/pre-diagnosis-output-template.md` — 下节课预诊断输出模板
- `references/student-homework-profile-template.md` — 学员作业画像模板
- `shared/vocab.md` — 错因四维、老师端七类映射、顽固阈值、弱项五档（唯一来源）

---

> 💡 **小智说：**
> "作业是教学里最被低估的环节。
>  大多数老师批完就忘，但如果你把每份作业
>  看作下一节课的 X 光片，
>  你会发现：
>  同一道题几个人都错，是教学没讲到；
>  一个学员总错一个点，是认知有漏洞；
>  一个学员课上突然做不完，是状态有了变化。
>  作业是教学最敏感的传感器。"

<!-- @PRO_SLOT:START -->
> **Pro 引擎增强（挂载 `@xiaozhi/edu-kernel` 时按需启用）**：老师确认后可调用 `workspace_read` / `workspace_patch` 同步工作区、`psychometrics_analyze` 核算试卷信效度，或通过 `pedagogy_vault_lookup` 与 `region_slot_query` 调取考区专属量规。
<!-- @PRO_SLOT:END -->
