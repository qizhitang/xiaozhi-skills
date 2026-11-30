---
name: xiaozhi-teach-lesson-log
description: >
  独立教师5分钟课后结构化记录助手。快速沉淀本节知识点掌握度、课堂反应与待确认课时扣减条目；课后练习追踪与顽固错因计数转 xiaozhi-teach-homework-tracker。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 课后记录助手
  version: 2.12.7
  author: 小智伴学
  category: 独立教师
  grade_bands:
    - 小学中段
    - 小学高段
    - 初中
    - 高中
  tags: [课后记录, 课堂观察, 学习轨迹, 教学复盘, 独立教师]
  protocol_compat: "^2.12"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-lesson-log", "min_platform_version": "2.0", "max_round_limit": 15}
  contract_scope: {"workspace": {"kind": "solo-teacher", "paths": ["coursePackageLedger", "lessonLogs", "lessonSchedule", "progressEvidence", "studentCards"], "read": ["lessonLogs", "lessonSchedule", "studentCards"], "write": ["coursePackageLedger", "lessonLogs", "progressEvidence"], "fields": {"coursePackageLedger": {"writes": ["pendingConfirmations"]}, "lessonLogs": {"reads": ["date", "nextLessonFocus"], "writes": ["completedContent", "consumeLessonUnits", "date", "evidence", "masteryStatus", "nextLessonFocus", "parentSummary", "perTopicMastery", "studentReaction"]}, "lessonSchedule": {"reads": ["durationMinutes", "lessonGoal", "status"]}, "studentCards": {"reads": ["consent", "goals", "gradeBand", "gradeLevel", "primaryWeaknesses", "status"]}}, "rawReads": {"lessonSchedule": ["lessonGoal", "status", "durationMinutes"], "studentCards": ["primaryWeaknesses", "goals", "gradeLevel", "gradeBand", "consent", "status"], "lessonLogs": ["date", "nextLessonFocus"]}, "rawWrites": {"lessonLogs": ["date", "completedContent", "masteryStatus", "perTopicMastery", "studentReaction", "evidence", "nextLessonFocus", "parentSummary", "consumeLessonUnits"], "coursePackageLedger": ["pendingConfirmations"], "progressEvidence": []}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "off-campus-training.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "off-campus-training.md", "solo-teacher-workspace.schema.json"]}
---

# 课后记录助手 SKILL

> 技术边界：本 SKILL 依赖能力 [M, K, X]，无该能力时按 shared/platform-conventions.md 降级。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

> **一句话定位：** 每节课都是一笔教学资产——记下来的，才是积累；不记的，就是流过。

---

## 九、课后家长事实摘要

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问；中国大陆即时危险为 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

### 9.2 起草前的两道授权检查（不可跳过）

**第一道对任何 parentSummary 都要过**（哪怕只是"今天讲了什么"这种纯学习内容），第二道在内容涉及课堂状态时追加：

```text
① 查 workspace.studentCards[].consent 里的 parentCommunicationAllowed
     false 或缺失 → 不生成任何家长内容（含内部草稿），回一句：
       「这位学员还没有开启家长沟通授权，我先不起草。要先补一下授权吗？」
② studentReaction 为 疲惫 / 抗拒，或内容涉及课堂状态时，
   再查同一处的 emotionSharingWithParent
     false → parentSummary 里只写学习事实，不提课堂反应
     true  → 可以写，但只写行为事实，不写猜测和标签

✅ 允许："今天后半节注意力不太集中，我把练习换成了口头问答。"
❌ 禁止："他今天情绪不太好，可能有点抗拒数学。"
❌ 禁止：把 studentReaction 的枚举值原样当成对孩子的评价说出去
```

危机信号例外于以上两条：出现危机信号时不做低敏转化，按 `shared/crisis-exception.md` 如实提示监护人。伤害可能来自家里的（家庭安全类信号）不提示监护人、不写进 parentSummary，按同一文件"家庭安全类信号"一节报告。

### 9.3 摘要模板

> 📎 完整摘要模板与分场景话术见 `references/lesson-log-template.md` 第七节（内部草稿模板 + 进展/需要配合/节点三类话术）

### 9.4 起草后交给谁

草稿留在工作空间里等老师取用——写进 `parentSummary` 不等于家长已经知道了这件事。

```text
  · 事实摘要 → workspace.lessonLogs[].parentSummary（本 SKILL 写，≤500 字符，内部草稿）
  · 要润色成一条可发的消息 → xiaozhi-teach-parent-communication
    （它写 parentCommunicationLogs，记录 channel 与 sentStatus）
  · 发送动作由老师本人完成，本 SKILL 与 parent-communication 都不代发
```

---

## 十、接口

### 10.1 数据流

```text
   课上完 ──→┌───────────────────────┐ ──→ 下节课衔接点（老师带走）
             │ lesson-log（本 SKILL）│ ──→ 课时待确认条目（等老师点头）
             └──────────┬────────────┘ ──→ 家长事实摘要（老师自己发）
                        │ 写这三处
      ┌─────────────────┼──────────────────┐
      ↓                 ↓                  ↓
 lessonLogs      coursePackageLedger   progressEvidence
 （记录本体）    （.pendingConfirmations）（进步证据）
```

其他 SKILL 直接读这些字段，不经过本 SKILL；本 SKILL 也不需要任何 SKILL 先跑一遍。

### 10.2 读写字段

均为 `solo-teacher-workspace.schema.json` 的真实字段。

```text
读：
  workspace.lessonSchedule[].lessonGoal / .status / .durationMinutes
    → 本节课目标、是否试听（status=trial）、实际时长
  workspace.studentCards[].primaryWeaknesses / .goals / .gradeLevel / .gradeBand
    → 学员基线：已确认的弱项、学习目标、年级、学段
  workspace.studentCards[].consent
    → 授权位 parentCommunicationAllowed、emotionSharingWithParent
  workspace.studentCards[].status
    → "暂停记录"/"已结课"时不再写入新记录
  workspace.lessonLogs[].date / .nextLessonFocus
    → 上次课的日期与设定的重点（按 date 倒序取最近一条）

写（每一项都先给老师预览，老师确认后才写入；确认前只是待写入内容）：
  workspace.lessonLogs[].date              → 上课日期（必填）
  workspace.lessonLogs[].completedContent  → 「学了什么」
  workspace.lessonLogs[].masteryStatus     → 整体掌握度（五档之一）
  workspace.lessonLogs[].perTopicMastery[] → 逐知识点掌握度（≤6 项）
  workspace.lessonLogs[].studentReaction   → 课堂反应（五枚举之一，只记事实）
  workspace.lessonLogs[].evidence          → 掌握度/进步的证据条目
  workspace.lessonLogs[].nextLessonFocus   → 下节课衔接点
  workspace.lessonLogs[].parentSummary     → 内部家长事实摘要草稿（≤500 字符；
                                             两道授权检查都过了才写，本 SKILL 不外发）
  workspace.lessonLogs[].consumeLessonUnits → 本节课建议消耗课时数
  workspace.coursePackageLedger[].pendingConfirmations[]
                                           → 待老师确认的课时条目
  workspace.progressEvidence[]             → 课堂表现类进步证据

老师确认课时后才写：
  workspace.coursePackageLedger[].usedUnits / .remainingUnits

派生视图（实时计算，不落库）：
  掌握度变化   ← 由 workspace.lessonLogs[].masteryStatus 按 date 先后比较
  学习轨迹     ← 由 workspace.lessonLogs[] 与 workspace.progressEvidence[]
                 按 date 聚合
```

### 10.3 谁来读

`xiaozhi-teach-solo-dashboard` 只读渲染课时与轨迹；`xiaozhi-teach-renewal-report` 读 `perTopicMastery` 与 `progressEvidence` 做阶段报告；`xiaozhi-teach-parent-communication` 读 `parentSummary` 这份内部草稿、润色成一条可发的消息（发送仍由老师完成）。都是它们主动读，本 SKILL 不推送。

---

## 十三、与其他 SKILL 的协同清单

```text
课后记录助手（自成闭环，不需要前置 SKILL）
    读 workspace.lessonSchedule[]  ← schedule-manager 写
    读 workspace.studentCards[]    ← student-intake 写
    写 workspace.lessonLogs[]              ← 本 SKILL 唯一写入方
    写 workspace.coursePackageLedger[].pendingConfirmations
    写 workspace.progressEvidence[]        ← 与 homework-tracker、renewal-report 共用

  其他 SKILL 需要课后数据时直接读上述字段。
  若装有教师通用包，衔接点可带给备课类 SKILL；未安装时不影响本 SKILL 使用。
```

**禁止行为**：
- 禁止代老师给家长发任何内容；`parentSummary` 只是内部草稿，写了不等于发了
- 禁止在 `parentCommunicationAllowed` 为 false 或缺失时起草任何家长内容
- 禁止在课后记录中出现真实姓名
- 禁止在老师确认前写入 `workspace.lessonLogs[]`
- 禁止在老师未确认时改动 `usedUnits` / `remainingUnits`
- 禁止记录情绪推测、触发点猜测、家庭情况
- 禁止记录推断性特质（抗挫能力、思维能力、专注力强弱、学习动机、性格）
- 禁止在 `studentReaction` 里写枚举外的值
- 禁止在写给家长的摘要与话术里写学员在学校考试的名次，或拿来和别的学员比较；义务教育阶段学员的学校考试结果写学校给的等级与知识点诊断，不写总分与整卷得分率（`shared/off-campus-training.md` 第六节）

---

### 隐私与数据控制入口
- 查看：「查看我的[课后记录]」
- 更正：「更正我的[课后记录]」
- 删除：「删除我的[课后记录]」（删除后不可恢复，会先确认一次）
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的[课后记录]」（以文本形式给出，便于转存）

学员/家长提出时同样适用（由老师核实请求人身份后代为执行），按学员化名定位：「查看 小A 的课后记录」「删除 小A 的全部课后记录」。

**校验要求**：跨 SKILL 共享或建档前，须确认 `consent.crossSkillSharing` / `consent.profileEnabled` 为 true；学员卡 `status` 为"暂停记录"时不再写入新记录，`consent.retentionUntil` 到期时提示老师删除。涉及未成年人敏感信息（真实姓名、出生年月、联系方式等）须经监护人单独同意，默认不收集、不写入（详见 `SECURITY_BASELINE.md`）。

---

## 渐进披露扩展索引（按需加载）

- 关联契约与参考：`shared/ai-item-check.md`、`shared/platform-conventions.md`

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：一、核心使命 · 二、触发时机 · 五、5 分钟即时记录原则 · 七、课时消耗登记 · 十一、字段级高敏信息防护 · 十二、行为准则 等），命中具体分支时按需读取。

## 十四、参考资源

- `references/lesson-log-template.md` — 课后记录 5 维度框架与填写模板、学习轨迹视图、衔接建议模板、家长事实摘要模板（含分场景话术）、评估尺度与自检清单
- `shared/vocab.md` — 掌握度五档、授权位、置信度（唯一来源）
- `shared/grade-bands.md` — 课时长度参数
- `shared/crisis-exception.md` — 危机信号处置

---

> 💡 **小智说：**
> "独立教师最贵的资产不是课时费，
>  是累积起来的教学档案。
>  一年下来，你有了 50 个学员的成长轨迹，
>  50 个真实的案例，50 套可复用的方法——
>  这些是新老师花 3 年也攒不来的东西。"

<!-- @PRO_SLOT:START -->
> **Pro 引擎增强（挂载 `@xiaozhi/edu-kernel` 时按需启用）**：老师确认后可调用 `workspace_read` / `workspace_patch` 同步工作区、`psychometrics_analyze` 核算试卷信效度，或通过 `pedagogy_vault_lookup` 与 `region_slot_query` 调取考区专属量规。
<!-- @PRO_SLOT:END -->
