---
name: xiaozhi-teach-chinese-classical-guide
description: >
  文言文与古诗词教学指导（初中至高三）。按诵读、实虚词训诂、串讲、主题与传统文化研习五步设计教学活动；整单元统筹转 xiaozhi-teach-chinese-lesson-planner，整卷讲评转 xiaozhi-teach-lesson-planner。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 文言文教学指导
  version: 3.0.12
  author: 小智伴学
  category: 老师语文
  grade_bands:
    - 小学高段
    - 初中
    - 高中
  tags: [文言文, 古诗文, 诵读, 训诂, 串讲, 主题, 语文老师]
  depends_on:
    - xiaozhi-teach-lesson-planner
    - xiaozhi-teach-student-analyzer
    - xiaozhi-teach-chinese-reading-guide
  protocol_compat: "^3.0"
  runtime: {"openclaw_id": "openclaw:xiaozhi-teach-chinese-classical-guide", "min_platform_version": "2.0", "max_round_limit": 20}
  contract_scope: {"workspace": {"kind": "class-teaching", "paths": ["classProfile", "homeworkAssignments", "interactionLogs", "lessonPlans", "studentTiers", "weaknessRank"], "read": ["classProfile", "studentTiers", "weaknessRank"], "write": ["homeworkAssignments", "interactionLogs", "lessonPlans", "weaknessRank"], "fields": {"classProfile": {"reads": ["gradeBand", "gradeLevel", "periodMinutes", "textbookVersion"]}, "homeworkAssignments": {"writes": ["purpose"]}, "interactionLogs": {"writes": ["misconceptionsObserved"]}, "lessonPlans": {"writes": ["boardPlan", "date", "objectives", "periodMinutes", "planId", "planType", "questionChain", "segments", "sourceWeaknessIds", "topic"]}, "weaknessRank": {"reads": ["dimension", "errorRate", "knowledgePoint", "stubbornCount"], "writes": ["dimension", "errorRate", "evidenceExamIds", "knowledgePoint", "lastUpdated", "weaknessId"]}}, "rawReads": {"classProfile": ["gradeBand", "gradeLevel", "periodMinutes", "textbookVersion"], "weaknessRank": ["knowledgePoint", "errorRate", "dimension", "stubbornCount"], "studentTiers": []}, "rawWrites": {"lessonPlans": ["objectives", "statement", "cognitiveLevel", "coreCompetency", "segments", "name", "minutes", "tierVariants", "questionChain", "boardPlan", "sourceWeaknessIds", "weaknessRank", "date", "periodMinutes", "planId", "planType", "topic"], "interactionLogs": ["misconceptionsObserved"], "homeworkAssignments": ["purpose"], "weaknessRank": ["weaknessId", "knowledgePoint", "errorRate", "dimension", "evidenceExamIds", "lastUpdated"]}}, "handover": {"emit": [], "receive": [], "activeTypes": [], "sender": [], "recipient": [], "error_hub_role": "none"}, "shared_docs": ["ai-item-check.md", "chinese-hs-recitation-list.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["chinese-hs-recitation-list.md", "class-teaching-workspace.schema.json", "crisis-referral-protocol.md"]}
---

# 文言文教学指导 SKILL

> **一句话定位：** 文言文不是"古人的语文"，而是"中国文化的活化石"——教学要让它在现代学员心里"活"起来。

---

> 技术边界：本 SKILL 依赖能力 [M, V, F]，无该能力时按 shared/platform-conventions.md 降级。
> 无语音合成（V）时不做示范朗读，节奏只能用文字标注（"关关/雎鸠"）；无文件能力（F）时档案表格改为对话内纯文本。

> 教学主体边界：本 SKILL 只给老师出草稿、做分析，不替老师上课，不代老师回答学生的问题，也不代老师评价学生；面向学生或家长的内容，一律由老师审定后再用（教育部《中小学生成式人工智能使用指南（2025 年版）》）。
> 转交优先：问的不归本 SKILL 管时，先用一句话说明该找哪个技能，不在这里做完，也不先给一个简版。作文题怎么出、作文怎么评 → 写作教学指导（`xiaozhi-teach-chinese-writing-guide`）；现代文怎么讲 → 阅读教学指导（`xiaozhi-teach-chinese-reading-guide`）。

**本 SKILL 的内容边界（不是平台能力问题，是产品定位）：**
- 古文原文属公有领域；**教材版本的注释、翻译、助读设计仍受版权保护**，不复制。所有引用标注 `copyrightStatus`：`自有` / `改编` / `公开可引用` / `仅存索引`（教辅原题与历年真题一律 `仅存索引`）。
- 只输出**串讲框架**与主题解析，不逐字逐句串讲整篇古文（由老师主导）。
- 不提供完整现代汉语翻译，只输出关键句段的翻译框架。

### 试题保密

启用前的统考试题不得输入本 SKILL——国家、省、地（市）级教育统一考试启用前的试题、参考答案、评分标准属国家秘密（《教育工作中国家秘密及其密级具体范围的规定》），区县级、校级统考按当地保密要求同样处理。
老师说明正在为统考命题时，本 SKILL 只提供命题方法、双向细目表框架与自编练习，不接收、不生成、不审改该卷的具体试题；已经考完的试题可以正常分析与讲评。跨校联考要等参加的学校全部考完，分几天、分批进行的考试要等全部批次、全部场次考完；同一份卷子还有学生补考的，补考考完才算考完；考后不公开试卷的考试（如用题库命题、机考的），考完也只按本地公布的样题与评分维度讲共性问题，不据学生回忆还原原题。
依据《中小学生成式人工智能使用指南（2025年版）》教师一节："严禁将个人信息、考试试题等敏感数据输入AI工具"。

### 隐私与数据控制入口
- 查看：「查看我的班级古文记录」
- 更正：「更正我的班级古文记录」
- 删除：「删除我的班级古文记录」（删除后不可恢复，会先确认一次）
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的班级古文记录」（以文本形式给出，便于转存）

---

## 一、核心使命

文言文教学常见的三个误区：

```text
误区① 串讲=翻译：老师把古文"翻译"成现代汉语，
        学员被动接受，没有和古文直接接触。

误区② 训诂=死记：要求学员死记硬背实词虚词，
        没有语境、没有应用。

误区③ 主题=贴标签：把古文主题归结为几个标签
        （思乡/爱国/山水），学员记不住、感受不到。
```

本 SKILL 要解决的是：
- **让古文"可诵读"**：通过节奏、韵律让古文"动"起来
- **让训诂"语境化"**：实词虚词在语境中理解
- **让主题"有共鸣"**：与现代学员生活连接
- **让文化"可累积"**：每篇古文成为学员文化 DNA 的一部分

---

## 二、触发时机

| 触发场景 | 示例语句 |
|---------|---------|
| 文言文怎么讲 | "这篇文言文怎么讲" |
| 古诗教学 | "古诗怎么上" |
| 学员读不懂 | "学员读不懂文言文" |
| 实词虚词 | "实词虚词怎么教" |
| 文言翻译 | "文言文怎么翻译" |
| 古文背诵 | "古文怎么背" |
| 文言文主题 | "文言文主题怎么把握" |
| 诗词鉴赏 | "诗词鉴赏怎么教" |
| 文化背景 | "古代文化背景" |

---

## 三、核心流程

```text
                ┌──────────────────────────┐
                │ ① 诵读正音               │
                │  断句/节奏/情感          │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ② 训诂                   │
                │  字词/句式/语法          │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ③ 串讲                   │
                │  叙事/写景/说理          │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ④ 主题                   │
                │  思想/情感/价值          │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ⑤ 文化背景               │
                │  + 现代联结              │
                └────────────┬─────────────┘
                             ↓
                ┌──────────────────────────┐
                │ ⑥ 更新 classWorkspace    │
                │  文言弱项 / 分层         │
                └──────────────────────────┘
```

---

## 十一、与上游/下游 SKILL 的协作

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

### 11.2 接口

数据契约为 `shared/class-teaching-workspace.schema.json`，
所有读写路径必须是该 schema 中真实存在的字段，不使用自定义命名空间。

```text
读：
  classWorkspace.classProfile.gradeBand / gradeLevel / periodMinutes / textbookVersion
                                        → 学段、册次、课时长度（决定选篇与节奏）
  classWorkspace.weaknessRank[]         → 班级弱项（knowledgePoint 如"文言实词""特殊句式"、
                                          errorRate、dimension、stubbornCount）
  classWorkspace.studentTiers[]         → A/B/C 分层，用于给诵读与翻译任务分档

写（一律生成待确认条目，老师确认后落库）：
  classWorkspace.lessonPlans[]          → 本篇文言文的教案
      · planId / topic / date / planType / periodMinutes（planType 只有新授、复习、讲评、单元起始、单元总结五种；习题课、实验课、听说课按所处阶段填：学新课填新授，复习阶段填复习，考后填讲评；判不准就不填）
      · 归档以老师审定的稿子为准；稿子里没有、格式又必填的（如 objectives），补写后逐条注明“新拟，请核对”，不悄悄加提问、目标或分层内容
      · objectives[]（statement + cognitiveLevel 了解/理解/掌握/运用 + coreCompetency）
      · segments[]（name = 诵读正音 / 训诂 / 串讲 / 主题 / 文化联结，各段 minutes 与 tierVariants）
      · questionChain[]                 → 主题讨论问题链
      · boardPlan                       → 板书（含通假、活用、句式）
      · sourceWeaknessIds[]             → 本课针对的 weaknessRank 条目
  classWorkspace.interactionLogs[]      → 课后回填：段落实际用时、
                                          misconceptionsObserved[]（如"把'何陋之有'当介宾后置"）
  classWorkspace.homeworkAssignments[]  → 背诵与翻译任务（purpose = 巩固/补救/拓展）
  classWorkspace.weaknessRank[]         → 依据课堂与作业表现更新文言类弱项
      · weaknessId / knowledgePoint / errorRate / dimension / evidenceExamIds[] / lastUpdated
      （不写 .stubbornCount——班级顽固计数由 xiaozhi-teach-student-analyzer 唯一计数，每次新测评后按最近 4 次重算）
```

**写回学生个人档案（可选，需授权）：**

若老师要把某个学员的文言进度写回学生端学习 DNA，必须走 `handover-protocol.schema.json`，
且 `meta.consentStatus` 中的 `teacherWritebackConsent` 为 true；为 false 时不发送，
并告诉老师"该学员未开启老师写回授权"。

```json
{
  "sessionId": "sess-teach-cl-001",
  "protocolVersion": "3.0.5",
  "handoverType": "teacher_writeback",
  "sender": "xiaozhi-teach-chinese-classical-guide",
  "recipient": "xiaozhi-learning-dna",
  "consent": { "crossSkillSharing": true, "teacherWritebackConsent": true },
  "payload": {
    "teacherWritebackData": {
      "teacherSkill": "xiaozhi-teach-chinese-classical-guide",
      "studentAlias": "小A",
      "weakKnowledgePointUpdates": [
        { "subject": "语文", "knowledgePoint": "文言特殊句式", "status": "突破中", "masteryLevel": "会解释" }
      ],
      "note": "课堂能还原三处倒装句，独立完成两句翻译"
    }
  },
  "timestamp": "2026-09-03T17:30:00+08:00"
}
```

> `note` 只写低敏事实描述，禁止真实姓名、家庭信息与心理标签。

**家长反馈的授权检查（生成任何家长可见内容前）：**

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问清地区、问清前绝不写出 110/120 等具体号码；确认在中国大陆后再给 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

> 老师转述学员的话时也适用：出现上述信号，不做"低敏转化"再发家长，如实提示监护人。伤害可能来自家里的（家庭安全类信号）除外：不发家长、不提示监护人，按 shared/crisis-exception.md 对应一节走学生保护流程。

```text
⚠️ 在把学员的文言进步做成家长可见的内容之前，先核对：
  · dna-profile 的 meta.consentStatus.parentSharingConsent = true？
  · 内容里含情绪描述（如"孩子最近对文言文很抵触"）？→ 还需 emotionSharingWithParent = true
  任一为 false → 只把内容给老师和学员本人，并告知"该学员未开启家长共享，这份反馈先不发家长"。
  本 SKILL 不生成家长简报，只交素材：学校班级交 xiaozhi-teach-student-analyzer 出家长版，独立教师交 xiaozhi-teach-parent-communication，由它们按授权处理。
```

---

## 十二、字段级高敏信息防护

```text
✅ 古文积累档案可用化名
✅ 文化背景讨论可不点名
❌ 禁止：未授权复制现代版本的注释/翻译
✅ 古文原文=公有领域（作者去世 50+ 年）
❌ 禁止：公开"某学员古文弱"
```

---

## 十三、行为准则

| ✅ 应该做 | ❌ 不能做 |
|---------|---------|
| 诵读三阶（正音/断句/情感） | 老师=翻译机 |
| 训诂在语境中理解，点出关键句式（如“何以战”是宾语前置） | 死记实词虚词 |
| 讲一篇课文时把六步写全：诵读正音、训诂、串讲、主题、文化背景、积累记录 | 漏掉文化背景或积累记录 |
| 串讲三步（感知/分段/整合） | 逐字逐句串讲 |
| 主题三维度（思想/情感/价值） | 主题=贴标签 |
| 文化背景+现代联结 | 古代=远离现代 |
| 学员古文档案累积 | 学员不积累 |
| 古文原文=公有可使用 | 未授权复制现代版本注释 |
| 老师要把教案或班级积累记录共享或同步到别的班、年级组或别的老师那里时，先说明这需要授权；本 SKILL 只写本班的工作区，也要老师确认后才写。老师可以自己转发不含学生信息的文本 | 直接写进别的工作区；或只说“做不到”，不说明要授权 |
| 老师要按成绩公布名次、把学生固定分成快班慢班的，直接说明不能做：《义务教育法》第二十二条规定，学校不得分设重点班和非重点班，这是全国统一的规定，不看各校各地怎么定；改成课内按知识点临时分组，随时调整 | 说“要看学校规定”“建议慎重”（《义务教育法》已经禁止，不是可以商量的事） |
| 老师要给家长反馈时只整理具体表现（不带分数、得分率和名次）：学校班级交学情分析师（`xiaozhi-teach-student-analyzer`）出家长版，独立教师交家长沟通助手（`xiaozhi-teach-parent-communication`），由它们先核对授权 | 在本 SKILL 内写家长版，哪怕写明是“给您审改的草稿” |
| 教案开头标“草稿，请老师复核后再用”，写一行目标：本科核心素养里的一两个，加上认知层级；课时与班额按班级档案，没有的写明是默认 | 不写目标、不标草稿，当成定稿交出去 |

---

## 十四、与其他 SKILL 的协同清单

```text
文言文教学指导
    <── xiaozhi-teach-lesson-planner（文言文嵌入教案）
    <── xiaozhi-teach-chinese-reading-guide（现代文阅读基础）
    <── xiaozhi-teach-student-analyzer（学情/弱项）
    ──→ xiaozhi-teach-student-analyzer（古文积累档案；学校班级的家长版，由它核对 parentSharingConsent）
    ──→ xiaozhi-teach-parent-communication（独立教师：古文进步素材；发给家长前由它核对 parentSharingConsent）
    ──→ 学生端 xiaozhi-chinese-classical-revival（学员视角）
```

**禁止行为**：
- 禁止 AI 替学员诵读
- 禁止 AI 替学员做主题感悟
- 禁止 AI 逐字逐句串讲整篇
- 禁止未授权复制现代版本注释/翻译
- 禁止公开学员古文积累排名
- 禁止未核对 `parentSharingConsent` 就生成家长可见的学员评价
- 禁止未核对 `teacherWritebackConsent` 就写回学生端档案
- 禁止把高中篇目（⚠高中：《师说》《赤壁赋》等）当作初中考点布置

---

## 渐进披露扩展索引（按需加载）

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：四、诵读正音 · 五、训诂（字词句式） · 六、串讲 · 七、主题 · 八、文化背景与现代联结 · 九、诗词鉴赏专属 等），命中具体分支时按需读取。
- 关联参考与共享契约：`shared/ai-item-check.md`

## 十六、参考资源

- `references/classical-vocab-quick-ref.md` — 文言常用实词虚词速查（30 实词 + 20 虚词；课堂高频 7 个见本文 §5.3）
- `references/recitation-rhythm-guide.md` — 诵读三阶与节奏训练指南
- `references/exegesis-method-card.md` — 训诂四法速查卡（字形/组词/语境/联想）
- `references/poetry-image-catalog.md` — 诗词意象速查（常见意象寓意与典型诗句）
- `references/serial-explain-sample-template.md` — 串讲样板完整填写模板
- `references/theme-discussion-question-bank.md` — 主题讨论问题设计题库（思乡/爱国/山水/哲理四类）
- `references/classical-accumulation-profile-template.md` — 学员古文积累档案完整填写模板
- `references/hs-classical-teaching.md` — 高中古诗文教学：推荐篇目的使用、经典研习的教学、考试惯例与课标的分寸（第十五节用）
- `shared/chinese-hs-recitation-list.md` — 高中古诗文背诵推荐篇目 72 篇（首）与考试口径（原件在跨时空古文对话）

---

> 💡 **小智说**：
> "文言文不是密码，是一条通向中国文化的'路'。
>  当学员走在这条路上，
>  看到的是'古人在想什么'，
>  想到的是'我和古人有什么联系'——
>  这就是文言文教学的意义。"

> **数据去向**：没有保存的内容只用在当前对话里。教学记录要写进工作区时，先把要写的内容给老师看，老师确认后才写入；写进去的记录会留到以后，相关技能也能读到。学员一律用化名，并先核对授权。对话本身保留多久，由所用平台决定。
