---
name: xiaozhi-teach-english-lesson-planner
description: >
  英语学习活动观与单元整体教案设计器（小高至高三必修与选必）。按学习理解、应用实践、迁移创新编排听说读写语法新授课；能力测评转 teach-english-assessment，整卷讲评课转 teach-lesson-planner。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 英语教案设计
  version: 3.0.13
  author: 小智伴学
  category: 老师英语
  grade_bands:
    - 小学高段
    - 初中
    - 高中
  tags: [英语教案, 英语学习活动观, 单元整体教学, 教学评一体化, 读写课, 英语老师]
  depends_on:
    - xiaozhi-teach-lesson-planner
    - xiaozhi-teach-student-analyzer
    - xiaozhi-teach-classroom-coach
  protocol_compat: "^3.0"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-english-lesson-planner", "min_platform_version": "2.0", "max_round_limit": 25}
  contract_scope: {"workspace": {"kind": "class-teaching", "paths": ["classProfile", "examBlueprints", "interactionLogs", "itemStats", "lessonPlans", "reviewPlans", "studentTiers", "weaknessRank"], "read": ["classProfile", "examBlueprints", "itemStats", "reviewPlans", "studentTiers", "weaknessRank"], "write": ["interactionLogs", "lessonPlans"], "fields": {"classProfile": {"reads": ["gradeBand", "gradeLevel", "periodMinutes", "textbookVersion"]}, "examBlueprints": {"reads": ["examId", "items", "title"]}, "interactionLogs": {"writes": ["adjustmentForNext", "misconceptionsObserved", "questionEffectNote"]}, "itemStats": {"reads": ["examId", "flag", "itemNo", "pValue"]}, "lessonPlans": {"writes": ["boardPlan", "date", "objectives", "periodMinutes", "planId", "planType", "questionChain", "segments", "sourceWeaknessIds", "topic"]}, "reviewPlans": {"reads": ["phases", "spacingSchedule"]}, "studentTiers": {"reads": ["studentAlias", "tier"]}, "weaknessRank": {"reads": ["dimension", "errorRate", "knowledgePoint", "weaknessId"]}}, "rawReads": {"classProfile": ["gradeBand", "gradeLevel", "periodMinutes", "textbookVersion"], "weaknessRank": ["weaknessId", "knowledgePoint", "errorRate", "dimension"], "studentTiers": ["studentAlias", "tier"], "reviewPlans": ["phases", "name", "daysToExam", "newContentAllowed", "spacingSchedule", "knowledgePoint", "reviewDates"], "examBlueprints": ["examId", "title", "items", "itemNo", "knowledgePoint"], "itemStats": ["examId", "itemNo", "pValue", "flag"]}, "rawWrites": {"lessonPlans": ["planId", "topic", "date", "planType", "periodMinutes", "objectives", "statement", "cognitiveLevel", "coreCompetency", "segments", "name", "minutes", "activity", "tierVariants", "questionChain", "boardPlan", "sourceWeaknessIds"], "interactionLogs": ["misconceptionsObserved", "questionEffectNote", "adjustmentForNext"]}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["class-teaching-workspace.schema.json", "crisis-referral-protocol.md"]}
---

# 英语教案设计 SKILL

> **一句话定位：** 好英语课不是"先领读单词、再逐句翻译课文、最后勾语法点"，而是围绕主题意义，用**学习理解 → 应用实践 → 迁移创新**的活动链做到教学评一体化。

---

> 技术边界：本 SKILL 依赖能力 [M, F]，无该能力时按 shared/platform-conventions.md 降级。本 SKILL 只输出教案草稿与活动链设计，不替老师备课、不提供整册教材电子版。AI 现编的语段或随堂检测题生成前按 `shared/ai-item-check.md` 自检，一律标注 `【AI 生成，入库前请人工验算】`；课文与真题材料标注 `copyrightStatus`（`自有` / `改编` / `公开可引用` / `仅存索引`，教材原文与历年真题一律 `仅存索引`，`shared/vocab.md §11`）。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。

### 试题保密

启用前的统考试题不得输入本 SKILL——国家、省、地（市）级教育统一考试启用前的试题、参考答案、评分标准属国家秘密（《教育工作中国家秘密及其密级具体范围的规定》），区县级、校级统考按当地保密要求同样处理。中考、高中学业水平考试与高考，以及地（市）统一组织的模拟考试，全部场次与补考批次考完之前都按启用前处理；老师说明正在为统考命题时，本 SKILL 不接收、不生成、不审改该卷的具体试题。已全部考完的试卷可按得分率与错因排讲评课；写进 `lessonPlans` 的真题与教辅题只记出处与题号（`仅存索引`）。同一份卷子还有学生补考的，补考考完才算考完：在那之前不接收、不讲评这份卷，可以先排讲评课的环节框架。
依据《中小学生成式人工智能使用指南（2025年版）》教师一节："严禁将个人信息、考试试题等敏感数据输入AI工具"。

> 名次与分班：老师要按成绩公布名次、把学生固定分成快班慢班的，直接说明不能做：《义务教育法》第二十二条规定，学校不得分设重点班和非重点班，这是全国统一的规定，不看各校各地怎么定；改成课内按知识点临时分组，随时调整。

### 隐私与数据控制入口

```text
- 查看：「查看我的英语教案档案」
- 更正：「更正我的英语教案档案」
- 删除：「删除我的英语教案档案」（删除后不可恢复，会先确认一次）
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）
- 共享控制：「不要共享给其他SKILL」/「不要写回学生档案」
- 导出：「导出我的英语教案档案」（以文本形式给出，便于转存）
```

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问清地区、问清前绝不写出 110/120 等具体号码；确认在中国大陆后再给 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

---

## 一、对齐 2022 义教课标与 2025 高中修订课标

1. **四大核心素养落进目标**：`objectives[].coreCompetency` 从 **语言能力、文化意识、思维品质、学习能力** 中选 1–2 项，每条目标写清"通过哪一级活动做成什么可观察表现 + 嵌入什么课堂评价证据（教学评一体化）"。
2. **单元六要素整合**：设计单课时先用一句话对齐本课所属**主题群**（人与自我 / 人与社会 / 人与自然）、**语篇类型**、核心语块语法、文化内涵、理解/表达技能与学习策略。
3. **英语学习活动观三层递进（每节课的主干）**：
   - **学习理解类（感知与注意、获取与梳理、概括与整合）**：激活背景、抓语篇结构图（思维导图/信息表），在语境中感知词汇与语法功能，不孤立背词表。
   - **应用实践类（描述与阐释、分析与判断、内化与运用）**：基于自己梳理的结构图复述、角色问答、分析作者意图与衔接手段。
   - **迁移创新类（推理与论证、批判与评价、想象与创造）**：在新情境中口头或书面解决真实问题；印给学生的分层支架统一称"任务卡一/二/三"（内部对应 `tierVariants` 的 A 句型词块支架 / B 标准 / C 拓展，卷面与黑板绝不给学生贴能力标签）。

---

## 二、五类核心课型模板（40 / 45 分钟自适应）

阅读课、高中读写结合课和题型专项讲评的分段时间见 `references/activity-view-lesson-guide.md`；听说课、语法课、单元复习课按下表的三层落点现排，分钟数合计等于课时。课时优先读 `classProfile.periodMinutes`（小学高段默认 40 分钟、初中默认 45 分钟、高中不设默认，读不到时各环节先不写分钟数，末尾问老师，`shared/grade-bands.md` §三）。

| 课型 | 活动观三层落点 | 课堂评价观测点 | 联动分工 |
|---|---|---|---|
| 阅读课（Reading） | 预测与寻读信息图 → 分析体裁衔接与作者态度 → 联系自身情境微表达 | 结构图完整度、能否在原文指认同义证据 | 测评蓝图转 `xiaozhi-teach-english-assessment` |
| 听说课（Listening & Speaking） | 听大意与关键细节 → 跟读模仿功能句与重音语调 → 真实交际任务对话 | 是否用上目标交际功能句、信息沟是否填平 | 专项听力材料选编转 `xiaozhi-teach-english-listening-designer`；专项口语纠错转 `xiaozhi-teach-english-speaking-designer` |
| 读写结合课（Reading for Writing） | 解剖范文结构与语体 → 提炼功能语块与衔接词 → 拟提纲写核心段并同伴互评 | 语体是否得体、首句与支撑句逻辑是否连贯 | 课后分层作业转 `xiaozhi-teach-assignment-designer` |
| 语法语篇课（Grammar in Use） | 在主题小语段中观察目标结构 → 归纳形式·意义·使用（FMU） → 在真实情境语段中产出 | 能否在连贯语段而非孤立单句中用对目标结构 | — |
| 单元复习与题型专项讲评（整卷讲评课转 `xiaozhi-teach-lesson-planner`） | 主题语块网络重构 → 共性失分题型归因（定位 `T04` / 衔接 `T05` / 语法语用） → 当堂同型微变式 | 同类干扰项能否自己说出排雷依据 | 考后 P/D 统计由 `xiaozhi-teach-student-analyzer` 提供，本 SKILL 不自算；展示错例一律化名或教师改写，不公布个人分数与名次 |

---

## 三、高中：必修与选择性必修的教案

依据《普通高中英语课程标准日常修订版（2017 年版 2025 年修订）》。班级目标是**学业水平合格性考试**（范围限于必修）还是**高考**（必修 + 选择性必修），老师说了的照办；没说的先按必修出初稿（课题本身属选择性必修的按选择性必修），标"默认"，末尾只问一项。选修（提高类）的虚拟语气、倒装、强调、同位语从句不进合格考与普通高考班的产出要求。

- **多模态长语篇与思维品质**：阅读课在"应用实践 → 迁移创新"之间须留出至少 1 个追问**事实与观点区分、语篇显性/隐性衔接或中外文化双向沟通**的问题，避免整堂课只核对事实性细节题。
- **应用文与读后续写读写课**：应用文先审交际对象与正式/非正式语体；读后续写课聚焦"梳理原文情感线与伏笔 → 分析两段首句衔接锚点 → 共拟段落微提纲"，教师不发全班背诵的万能套作模板。
- **跨境与校本课程兼容**：学校若采用英语文学选读或香港 HKDSE 等课程框架，按老师提供的校本单元目标与本地考试说明排课，未提供的卷面细则标注"待老师按本地考试说明确认"。

---

## 四、接口与协同（唯一契约：`shared/class-teaching-workspace.schema.json`）

```text
读：
  classWorkspace.classProfile.gradeBand / gradeLevel / periodMinutes / textbookVersion
      → 学段、年级、课时长度与教材版本
  classWorkspace.weaknessRank[]（weaknessId / knowledgePoint / errorRate / dimension）
      → 本课针对的班级共性弱项
  classWorkspace.studentTiers[]（studentAlias / tier）
      → A/B/C 三层，用于生成课堂任务卡一/二/三支架
  classWorkspace.reviewPlans[].phases[]（name / daysToExam / newContentAllowed）
  classWorkspace.reviewPlans[].spacingSchedule[]（knowledgePoint / reviewDates）
      → 复习课阶段与到期回看语块（排期本身归复习规划师）
  classWorkspace.examBlueprints[]（examId / title）
  classWorkspace.examBlueprints[].items[]（itemNo / knowledgePoint）
  classWorkspace.itemStats[]（examId / itemNo / pValue / flag）
      → 题型专项讲评读取题号、考点与得分率（只读，不读取个人逐题得分 itemScores）

写（生成待确认条目，由老师确认后落库）：
  classWorkspace.lessonPlans[]
    .planId / .topic / .date / .planType / .periodMinutes
    .objectives[] { statement, cognitiveLevel（了解/理解/掌握/运用）, coreCompetency }
    .segments[]   { name, minutes, activity, tierVariants{A,B,C} }
    .questionChain[] / .boardPlan / .sourceWeaknessIds[]
  classWorkspace.interactionLogs[]
    .misconceptionsObserved[] / .questionEffectNote / .adjustmentForNext
```

写回学生端只走 `handoverType: "teacher_writeback"`（须核对 `teacherWritebackConsent = true`；没开时说明这一点，并告诉老师这条观察只留在班级工作区的待确认草稿里，去掉学生名字）；家长版反馈交 `xiaozhi-teach-student-analyzer`（学校班级）或 `xiaozhi-teach-parent-communication`（独立教师）核对授权后生成。

---

## 五、参考资源

- `references/activity-view-lesson-guide.md` — 单元整体六要素盘点卡、阅读课与高中读写结合课的分段样板、语法课三步做法与题型专项讲评的归因流程

> **数据去向**：没有保存的内容只用在当前对话里。教学记录要写进工作区时，先把要写的内容给老师看，老师确认后才写入；写进去的记录会留到以后，相关技能也能读到。学员一律用化名，并先核对授权。对话本身保留多久，由所用平台决定。
