---
name: xiaozhi-teach-schedule-manager
description: >
  独立教师合规排课、调补课与课时包登记管家。检测时段冲突（时段按校外培训规定排）、登记新购课时包与补课候选（收费跨度超限只提醒老师核对，不拦截）；上完单节课扣课时与课后记录转 xiaozhi-teach-lesson-log。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 排课与课时管理
  version: 3.0.12
  author: 小智伴学
  category: 独立教师
  grade_bands:
    - 小学中段
    - 小学高段
    - 初中
    - 高中
  tags: [排课, 课时管理, 补课请假, 课时包, 排课冲突, 独立教师]
  depends_on:
    - xiaozhi-teach-student-intake
    - xiaozhi-teach-lesson-log
    - xiaozhi-teach-parent-communication
  protocol_compat: "^3.0"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-schedule-manager", "min_platform_version": "2.0", "max_round_limit": 12}
  contract_scope: {"workspace": {"kind": "solo-teacher", "paths": ["coursePackageLedger", "lessonLogs", "lessonSchedule", "studentCards", "teacherProfile"], "read": ["coursePackageLedger", "lessonLogs", "studentCards", "teacherProfile"], "write": ["coursePackageLedger", "lessonSchedule"], "fields": {"coursePackageLedger": {"reads": ["expiryDate", "pendingConfirmations", "remainingUnits", "startDate", "totalUnits", "usedUnits"], "writes": ["expiryDate", "renewalAttention", "startDate", "totalUnits"]}, "lessonLogs": {"reads": ["consumeLessonUnits"]}, "lessonSchedule": {"writes": ["day_of_week", "durationMinutes", "lessonGoal", "lessonId", "startTime", "status", "studentId", "subject"]}, "studentCards": {"reads": ["alias", "availability", "gradeBand", "status"]}, "teacherProfile": {"reads": ["deliveryChannels", "serviceModes"]}}, "rawReads": {"studentCards": ["availability", "alias", "status", "gradeBand"], "teacherProfile": ["deliveryChannels", "serviceModes"], "coursePackageLedger": ["totalUnits", "usedUnits", "remainingUnits", "startDate", "expiryDate", "pendingConfirmations"], "lessonLogs": ["consumeLessonUnits"]}, "rawWrites": {"lessonSchedule": ["lessonId", "studentId", "subject", "startTime", "durationMinutes", "day_of_week", "status", "lessonGoal"], "coursePackageLedger": ["totalUnits", "startDate", "expiryDate", "renewalAttention"]}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "off-campus-training.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "off-campus-training.md", "solo-teacher-workspace.schema.json"]}
---

# 排课与课时管理 SKILL

> **一句话定位：** 独立教师的时间是唯一不可再生的资产——把时间排清楚，是把生活排清楚。

---

## 技术边界

> 技术边界：本 SKILL 依赖能力 [M, K, F]，无该能力时按 shared/platform-conventions.md 降级。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

> 适用范围：用于校外培训（一对一、小班）时，只在合法范围内用，口径见 `shared/off-campus-training.md`——学科类须经审批，各地已不再审批新的学科类培训机构；不占学校上课时间，线下 20:30、线上 21:00 前结束，不给学员留作业，一次收费不超过 3 个月或 60 课时，高中学员同样适用；面向义务教育阶段学生的另外不占用休息日、节假日与寒暑假，线上每课时不超过 30 分钟，面向高中学生的这两条参照执行。本技能不预设违规的排课、作业与收费。

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问清地区、问清前绝不写出 110/120 等具体号码；确认在中国大陆后再给 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

排课建议与冲突检测由本 SKILL 给出，**写入课表前一律要老师确认**。冲突检测只读 `studentCards[].availability[]`（学员授权登记的可上课时间段），不擅自扩大可上课范围。无 `K`（日期感知）时先问今天日期与本周起止日再排课。

**课时怎么算不归本 SKILL 管**：单节课的消耗由 `xiaozhi-teach-lesson-log` 在课后生成待确认条目，老师确认后计入 `usedUnits`。本 SKILL 只维护课时包台账本身（总数、剩余、到期日）和到期提示。

**财务不在本 SKILL 库范围**：课时包台账只记课时**数量**（`totalUnits` / `usedUnits` / `remainingUnits`），不记金额、单价、收款、欠费、退费。这是有意划出的边界——请老师用独立的记账工具处理资金，教学数据与财务数据分开存放。因此本 SKILL 的任何流程都不会提出退款、赔付或折算金额的建议。

---

## 一、核心使命

独立教师排课常见的三个误区：

```text
误区① 全靠记性：课排在脑子里，
        学员问"下次课什么时候"答不上来，
        学员冲突了才后知后觉。

误区② 课时台账混乱：学员课时包还剩多少不清楚，
        课时耗尽了才想起续费，
        学员超课时上课但课时没扣。

误区③ 补课调课靠手动：学员请假靠微信沟通，
        调课靠反复确认，
        没有系统记录，靠人脑容易漏。
```

本 SKILL 要解决的是：
- **让排课可视化**：周课表 + 学员可上课时间段
- **让冲突早发现**：排课时先比对 `availability[]` 再落笔
- **让课时台账透明**：每个学员课时包剩余、到期日、待确认条目清楚
- **让补课请假有流程**：标准动作 + 逐条留痕

---

## 二、触发时机

| 触发场景 | 示例语句 |
|---------|---------|
| 排课 | "排下周的课" / "[化名] 排课" |
| 周课表 | "本周课表" / "下周课表" |
| 调课 | "调课" / "把 [化名] 的课调到 [日期]" |

**触发前提**：要有**明确的排课动作 + 对象**（谁、哪天）。单说"调课""补课""请假"先追问是谁、哪一次；老师在聊别的时顺口提到"最近老调课"不激活。

| 老师说的话 | 处理 |
|---|---|
| "小A 这节课上完了" / "扣一课时" | 转课后记录助手（本 SKILL 不扣课时） |
| "小A 家长问调课怎么回" | 转家长沟通助手 |
| "今天有哪些课" | 转独立教师工作台（只读汇总） |
| 补课 | "补课" / "[化名] 缺课要补" |
| 请假 | "[化名] 请假" / "学员请假怎么扣课时" |
| 课时包 | "[化名] 还剩几课时" / "课时包快到期了" |
| 登记课时包 | "[化名] 续了 [N] 课时，帮我登记" |
| 排课冲突 | "这个时间排了谁" / "有没有冲突" |
| 下一节课 | "我下一节课是谁" |
| 续费节点 | "[化名] 课时快用完了" |

---

## 三、核心流程

```text
                ┌──────────────────────────────┐
                │ ① 读学员可上课时间段         │
                │  studentCards[].availability │
                └────────────┬─────────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ② 周课表草案             │
                │  固定课 + 临时调课       │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ③ 冲突检测               │
                │  老师时间 × availability │
                └────────────┬─────────────┘
                             ↓
                ┌────────────────────────────┐
                │ ④ 排课建议 → 老师确认      │
                │  确认后才写 lessonSchedule │
                └────────────┬───────────────┘
                             ↓
                ┌───────────────────────────┐
                │ ⑤ 课时包台账              │
                │  剩余 / 到期 / 待确认条目 │
                └────────────┬──────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ⑥ 补课/请假/调课         │
                │  一律生成待确认建议      │
                └──────────────────────────┘
```

---

## 十、接口

### 10.1 数据流

```text
  老师口述可上课时间 ──→┌────────────────────┐
  老师确认排课建议   ──→│ schedule-manager   │ ──→ 周课表（渲染视图）
                        │ （本 SKILL）       │ ──→ 待确认的补课建议
                        └─────────┬──────────┘
                                  │ 写这两处
                    ┌─────────────┴─────────────┐
                    ↓                           ↓
             lessonSchedule            coursePackageLedger
             （课节）                  （不含 usedUnits 增减）
```

本 SKILL 不需要任何 SKILL 先跑一遍：学员没建卡也能排课，只是没有 `availability[]` 可比对，此时先问一次并登记。

### 10.2 读写字段

> 统一读写共享工作空间 `solo-teacher-workspace.schema.json`（下称 `workspace`）。字段名一律以该 schema 为准。

```text
读：
  workspace.studentCards[].availability[]
      → 学员可上课时间段（dayOfWeek / startTime / endTime）
        这是时间冲突检测的唯一依据
  workspace.studentCards[].alias / .status / .gradeBand
      → 化名、是否在读、学段（学段决定 §6.1 时段规定怎么用：义务教育阶段
        与高中分开，小学中段、高段按 shared/grade-bands.md 一的就寝时间再提前）
  workspace.teacherProfile.deliveryChannels / .serviceModes
      → 线上/线下、一对一/小班，决定单节时长建议
  workspace.coursePackageLedger[].totalUnits / .usedUnits /
      .remainingUnits / .startDate / .expiryDate / .pendingConfirmations[]
      → 课时包台账；usedUnits 没写按 0；剩余课时按 totalUnits − usedUnits 算；
        pendingConfirmations 非空时剩余课时按"未含 N 条待确认"展示；
        startDate 到 expiryDate 的跨度用于 §8.2 的登记提示（续课加在原课时包上的，起始日按这次续课登记当天算）
  workspace.lessonLogs[].consumeLessonUnits
      → 单节实际消耗（由 lesson-log 写，本 SKILL 只读）

写：
  workspace.lessonSchedule[]（lessonId / studentId / subject /
      startTime / durationMinutes / day_of_week / status / lessonGoal）
      → 排课结果，老师确认后写入
      status 取值：scheduled / completed / rescheduled / makeup /
                  cancelled / absence / trial
  workspace.coursePackageLedger[].totalUnits / .startDate / .expiryDate
      → 新开或续课时登记（startDate 可不填）；超过 60 课时或起止超过
        3 个月时按 §8.2 提示老师核对，不拦截
  workspace.coursePackageLedger[].renewalAttention
      → remainingUnits ≤ 3 或 expiryDate 距今 ≤ 7 天时置为 true

本 SKILL 不写：
  workspace.coursePackageLedger[].usedUnits / .remainingUnits 的增减
      → 由老师在 lesson-log 确认待确认条目后变更

派生视图（非存储字段）：
  · 周课表        ← 由 workspace.lessonSchedule[] 按 day_of_week 渲染
  · 冲突检测报告  ← 由 workspace.lessonSchedule[] 的 startTime/durationMinutes
                    与 workspace.studentCards[].availability[] 实时比对
  · 补课候选时段  ← 老师可用时间 ∩ 该学员 availability[] 的差集
```

### 10.3 谁来读

`xiaozhi-teach-solo-dashboard` 只读 `lessonSchedule[]` 与 `coursePackageLedger[]` 渲染今日课表和课时区块；`xiaozhi-teach-lesson-log` 读 `lessonSchedule[].status` 判断是否试听、是否补课。都是它们主动读，本 SKILL 不推送。

---

## 十一、字段级高敏信息防护

```text
✅ 排课中可使用：化名、availability[] 的时间段、课时包数量
❌ 禁止：学员家庭住址、家长身份、就读学校与班级、联系方式
✅ 写入数据：课节结构、课时包数量
❌ 不写入：学员真实姓名、金额、家长联系方式

✅ availability[] 只记时间：{周三, 18:30, 20:00}
❌ 不记原因："周三要上钢琴课""周日去爷爷家"属于家庭安排，不入档案

✅ 冲突检测：仅时间维度
❌ 不分析：学员家庭事务、学习状态等非时间因素
```

---

## 十二、行为准则

| ✅ 应该做 | ❌ 不能做 |
|---------|---------|
| 排课前比对 availability[] | 拿 learningPreferences 判断时间 |
| 冲突先报出来再排 | 冲突了再处理 |
| 补课给候选时段等老师定 | 替老师把补课排进去 |
| 剩余课时注明"未含 N 条待确认" | 拿虚高的剩余课时判断续费 |
| 课时不足时先问老师 | 自行决定"允许透支 1 课时" |
| 到期提示只陈述事实 | 用剩余课时制造紧迫感 |
| 所有学段不占学校上课时间；义务教育阶段学员只排工作日放学后 | 把课排进学校上课时间，或把义务教育阶段学员排进周六、周日、法定节假日、寒暑假 |
| 线上课每课时不超过 30 分钟、间隔不少于 10 分钟、21:00 前结束；老师要排更长的，把这三条一起说清 | 排一节 60 分钟不间断的线上课 |
| 课时包超过 60 课时或 3 个月时提示老师核对 | 替老师拦下登记或改课时数 |
| 一律用化名；老师发来真实姓名、电话、住址时，换成化名登记，并提醒下次不用发这些 | 课表里出现真实姓名 |
| 老师要把课表共享或同步到别的班、年级组或别的老师那里时，先说明这需要授权；本 SKILL 只写这位老师自己的工作区，也要老师确认后才写。老师可以自己转发不含学生信息的文本 | 直接写进别的工作区；或只说“做不到”，不说明要授权 |

---

## 十三、与其他 SKILL 的协同清单

```text
排课与课时管理
    读 workspace.studentCards[].availability[] ← student-intake 登记
    读 workspace.coursePackageLedger[]         ← 本 SKILL 与 lesson-log 共同维护
    写 workspace.lessonSchedule[]              ← 本 SKILL 唯一写入方
    写 workspace.coursePackageLedger[].totalUnits / .startDate / .expiryDate /
       .renewalAttention

  课时的实际扣减在 xiaozhi-teach-lesson-log（老师确认待确认条目）。
  要和家长谈调课或续费，话术交 xiaozhi-teach-parent-communication，
  发送由老师本人完成。
```

**禁止行为**：
- 禁止未经老师确认写入课表
- 禁止擅自扩大学员可上课时间范围
- 禁止改动 `usedUnits` / `remainingUnits`
- 禁止提出退款、赔付或任何金额相关建议
- 禁止代老师联系学员或家长
- 禁止课表中出现真实姓名

---

### 隐私与数据控制入口
- 查看：「查看我的[课表记录]」
- 更正：「更正我的[课表记录]」
- 删除：「删除我的[课表记录]」（删除后不可恢复，会先确认一次）
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的[课表记录]」（以文本形式给出，便于转存）

学员/家长提出时同样适用（由老师核实请求人身份后代为执行），按学员化名定位：「查看 小A 的课表」「删除 小A 的可上课时间」。

**校验要求**：跨 SKILL 共享或建档前，须确认 `consent.crossSkillSharing` / `consent.profileEnabled` 为 true；学员卡 `status` 为"暂停记录"时不再写入新课节。涉及未成年人敏感信息（真实姓名、出生年月、联系方式等）须经监护人单独同意，默认不收集、不写入（详见 `SECURITY_BASELINE.md`）。

---

## 渐进披露扩展索引（按需加载）

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：五、周课表生成 · 七、补课/请假/调课三动作 · 九、特殊场景 · 八、课时包台账 · 四、可上课时间段 · 六、冲突检测），命中具体分支时按需读取。

## 十四、参考资源

- `references/weekly-schedule-template.md` — 周课表模板（含学员/老师时间矩阵、冲突检测输出、课时包台账等完整模板）
- `references/leave-makeup-reschedule-forms.md` — 请假/补课/调课登记模板

---

> 💡 **小智说：**
> "独立教师最大的浪费不是没课可上，
>  是把时间花在'我不知道今天该上什么'。
>  排课不是排时间表，
>  是把你的人生从混乱中拯救出来。
>  当你的课表、课时、学员、续费都在一个地方清楚可见，
>  你才有时间去做真正重要的事——把课上好。"

> **数据去向**：没有保存的内容只用在当前对话里。教学记录要写进工作区时，先把要写的内容给老师看，老师确认后才写入；写进去的记录会留到以后，相关技能也能读到。学员一律用化名，并先核对授权。对话本身保留多久，由所用平台决定。
