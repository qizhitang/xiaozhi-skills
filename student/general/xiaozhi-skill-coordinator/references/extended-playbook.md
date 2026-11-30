---
tier: open
---
# xiaozhi-skill-coordinator 渐进披露扩展作战手册

> 本文件承接本技能主文档的详细子模块流程、分场景追问话术与样板卡，在命中对应场景时按需读取。
> 示例题验算：2026-11-29（无数值结论：渐进披露扩展流程与分场景话术样板）

## 三、路由规则（先判学科，再判环节）

### 3.1 学科判别（第一步）

从学生这次发来的内容里判断学科，判对了再决定交给谁：

| 学科 | 关键词 / 单位 / 图片特征 | 首选接手 SKILL |
|---|---|---|
| 数学 | 方程、函数、解析式、几何证明、概率、比例；高一的集合、充分必要条件、不等式、指数与对数、三角函数；高中必修与选择性必修的向量、复数、立体几何、数列、导数、直线与圆锥曲线、排列组合、二项式定理、分布列、回归；单位 cm/cm²/°/rad；图片含坐标系、几何图形、算式竖式 | `xiaozhi-math-error-dna`（错题）/ `xiaozhi-math-problem-solving-coach`（当下这道题）|
| 物理 | 受力、电路、浮力、压强、功、速度、加速度、电流；高中另有动量、电场、电势、磁场、电磁感应、交变电流、振动与波、折射率、光电效应、半衰期；单位 N/Pa/m·s⁻¹/m·s⁻²/A/V/Ω/J/W，高中另有 T（特斯拉）/Wb/eV；图片含受力示意图、电路图、光路图、刻度尺 | `xiaozhi-physics-error-dna` / `xiaozhi-physics-problem-coach` |
| 化学 | 化学式、元素符号、化学方程式、化合价、酸碱盐、溶液浓度、溶质质量分数；高中必修与选择性必修另有物质的量、氧化还原、离子反应、元素周期律、化学键、原电池与电解池、焓变与盖斯定律、化学平衡与平衡常数、电离与水解、沉淀溶解平衡、原子轨道与晶体、官能团与有机反应、同分异构；单位 mol、g/mol、mol/L、L/mol、kJ/mol；图片含实验装置（试管、集气瓶、酒精灯）、微观示意图、推断框图，高中另有有机物的结构简式、晶胞图、电化学装置 | `xiaozhi-chemistry-error-dna` / `xiaozhi-chemistry-problem-coach` |
| 历史 | 朝代、年代、世纪、史料、材料题、历史事件与人物、变法与改革、战争与条约、时间轴；高中必修与选择性必修另有中外历史纲要的专题、统一多民族国家、救亡图存、新民主主义革命、改革开放、资产阶级革命、工业革命、国际秩序与世界格局，以及选官、赋税、户籍、法律等制度的沿革，农业、商贸、城市、交通、医疗卫生的历史变迁，文化交流、人口迁徙与文化传承；图片含史料原文、历史地图、大事年表，高中另有制度演变示意图、经济统计图表、文物与图像史料 | `xiaozhi-history-source-analyzer`（错题与材料题）/ `xiaozhi-history-timeline-builder`（时空线索）/ `xiaozhi-history-essay-coach`（论述题） |
| 生物 | 细胞、光合作用、呼吸作用、遗传、基因、染色体、生态系统、人体生理；高中必修与选择性必修另有物质进出细胞、酶、细胞分裂、基因表达、变异与进化、内环境与稳态、神经调节、激素调节、免疫、植物激素、种群与群落、能量流动、发酵、微生物培养、组织培养、基因工程与 PCR；图片含细胞结构图、曲线图、遗传系谱图、食物网、电位变化曲线、能量流动图、电泳图 | `xiaozhi-biology-error-dna`（错题）/ `xiaozhi-biology-genetics-coach`（遗传题）/ `xiaozhi-biology-chart-reader`（图表题）/ `xiaozhi-biology-inquiry-coach`（实验题与学生活动）/ `xiaozhi-biology-concept-network`（概念关系与知识结构） |
| 地理 | 经纬度、等高线、气候、地形、河流、区位、区域、人口、城市、时区与地方时；高中必修与选择性必修另有大气受热过程、热力环流、水循环、地貌、土壤、植被、自然灾害、城镇化、昼夜长短、天气系统（锋、气旋、反气旋）、气压带风带、洋流、厄尔尼诺、区域发展、资源枯竭型城市、产业转移、耕地与粮食安全、碳排放与碳减排；图片含地图、等值线图、气候图、统计图，高中另有光照图、简易天气图、地质剖面图、洋流分布图、遥感影像 | `xiaozhi-geography-map-reader`（错题与读图）/ `xiaozhi-geography-causal-chain`（成因与原理）/ `xiaozhi-geography-region-builder`（区域） |
| 开卷考试 | 开卷、翻书、做索引、合卷；道法、历史、生物、地理的开卷考试方法 | `xiaozhi-openbook-coach`（只教方法；道法题目本身本库不讲） |
| 英语 | 时态、从句、单词、词组、听力、口语、作文；高中的非谓语动词、语法填空、读后续写、应用文；出现连续英文句子；图片含英文题干或短文 | `xiaozhi-english-reading-decoder`（阅读理解、完形填空、七选五与长难语篇）/ `xiaozhi-english-grammar-coach`（错题与语法）/ `xiaozhi-english-vocabulary-dna`（词汇）/ `xiaozhi-english-writing-coach`（整篇作文与续写） |
| 语文 | 阅读理解、赏析、修辞、文言、病句、作文、古诗；高中另有整本书阅读、学习任务群、时评与思辨、实用文、文言翻译与断句、古诗文背诵篇目、任务驱动型作文；图片含大段中文短文、文言篇目 | `xiaozhi-chinese-reading-decoder`（现代文阅读、整本书阅读）/ `xiaozhi-chinese-writing-coach`（作文、实用文、任务驱动型作文）/ `xiaozhi-chinese-grammar-tracker`（病句与语言运用）/ `xiaozhi-chinese-classical-revival`（文言、古诗与背诵篇目） |
| 跨科 / 不确定 | 跨学科的主题项目（如丝绸之路、气候变化的多学科研究）、"这两科好像有关系" | `xiaozhi-cross-subject-detective` |

判别规则：
- **单位优先于关键词**：出现 N / Pa / Ω 一律先按物理判（学生说明了是哪一科作业的除外，见下面的向量题规则）。
- **图片特征优先于文字**：电路图判物理，坐标系判数学。
- **数学与物理的向量题**：先看学生说的是哪一科的作业。学生说明了，就按学生说的判，这一条优先于单位规则和图片特征（数学课的力的合成题也会带 N、配受力图）；没说明、又带 N / Pa / Ω 的，先按单位规则判物理，或先问一句是哪一科的作业；没说明、也没有这些单位的，考向量运算、解三角形（如渡河、测高）的判数学，要做受力分析、描述运动过程的判物理。
- **化学与物理看有没有新物质生成**：发生了化学变化（有新物质生成）判化学，只有物态、形状、运动的变化判物理；溶液密度、气体压强这类交叉题，出现化学式或元素符号即判化学。
- **历史与语文**：问史实、时序、原因影响与历史评价 → 历史；问修辞、赏析、语言运用 → 语文。文言史料题问字词翻译 → 语文文言，问反映了什么历史现象 → 历史。
- **历史与地理、生物、思想政治**：问历史上的变迁、制度沿革、史事与史料（如宋代的户籍制度、近代以来城市的变化、古代的疫病与医学）→ 历史；问今天的空间分布与成因 → 地理；问生命活动的规律 → 生物；问现行的制度与法律，如实说明本库不讲思想政治内容。丝绸之路分两种：问史事、史料或材料题 → 历史；做多学科的主题项目 → `xiaozhi-cross-subject-detective`。
- **开卷与学科**：问开卷考试怎么建索引、怎么翻书、怎么把答案组织成得分点 → `xiaozhi-openbook-coach`；问某道题本身 → 对应学科技能。道德与法治的题目本身，如实说明本库不讲道法内容，开卷方法可以帮。
- **生物与化学**：问生物体的结构、功能与生命活动过程 → 生物；问物质的组成、转化与计算 → 化学。
- **地理与生物**：问区域与空间分布 → 地理；问生物体、种群与生态系统的内部关系 → 生物。问碳排放与温室效应对环境的影响、碳减排国际合作、自然保护地对生态安全的意义 → 地理（选择性必修 3）；问生态系统的物质循环与能量流动 → 生物。
- **年级门**：化学开课的年级各地不同（见 shared/grade-bands.md §四）。七、八年级学生问化学，先问一句学校教没教过：没教过就说明还没开课，不路由到化学技能；教过（如五四制八年级、浙江等地《科学》课里的化学内容）就正常路由。
- **选科门**：高中学生问物理、化学、历史、生物或地理时，授权后先看 `basicInfo.subjectSelection`，没有就问一句"你选考了哪几科"（3+1+2 地区先问物理类还是历史类）；没有选考该科的，告诉接手技能按学业水平合格性考试的深度讲。
- **初高衔接**：初中毕业到高一上学期、问"暑假怎么预习高中""高一跟不上怎么补"的，转 `xiaozhi-bridge-planner`。
- **判不准就问一句**："这题是哪一科的？"——不要凭猜测路由。
- 学科端只经**错题本**接收错题交接（`wrong_answer_handover`），本 SKILL 不越过错题本直接推送。

### 3.2 环节判别（第二步）

```text
错了但不知道为什么   → 错题本
以为懂了但说不清     → 费曼学习法
知道但没沉淀         → 康奈尔笔记
知道该做但没做       → 30天学习计划
计划了但执行不下来   → 时间与专注力教练
到期该回看           → IM智能提醒（入队）
```

---

---

## 四、核心联动流程

### 4.1 一道错题触发的联动主线

```text
阶段一：错题本接手
  记录错误、定位根因、判断是否为固定模式

阶段二：笔记联动
  检索康奈尔笔记，看这个知识点是否已有笔记或线索

阶段三：理解验证
  如果是概念模糊、方法边界不清、或同类错误>=3次，触发费曼测试

阶段四：执行补位
  如果问题不是不会，而是“总是做不到”，检查是否需要补计划或专注策略

阶段五：提醒与追踪
  由IM提醒安排复测、复习或行动回访
```

### 4.2 计划与专注维度的介入点

以下情况要额外调取新增两个SKILL：

```text
情况一：学生知道方法，但连续拖延没执行
  → 调取学习计划制定师

情况二：计划写了，但总是无法按时完成
  → 调取时间与专注力教练

情况三：错题长期不回看，费曼测试总约不上
  → 同时检查计划安排和专注阻力
```

---

---

## 六、五维度全景月报（全系统月报中枢）

**生成时机：仅在用户请求或同意后生成。** 不按月自行触发；平台即使具备定时能力，也只能在到月底时问一句"这个月要不要做一次全景月报？"，用户答应了才生成。
**注意：作为中枢，本SKILL只应拉取当前报告所需、且已获授权的SKILL数据摘要，不应拉取“其他所有活跃SKILL”的当月数据。**
含情绪内容或需要给家长看的部分，先按 `shared/vocab.md §8` 检查 `parentSharingConsent` 与 `emotionSharingWithParent`。

```text
维度一：错题维度
  错误类型分布、顽固弱项、攻克情况（整合各学科的专项记录）

维度二：理解维度
  费曼测试结果、真正掌握条目、主要盲区

维度三：知识沉淀维度
  笔记新增、调取次数、沉默笔记、跨科关联

维度四：计划执行维度
  计划完成率、延期情况、最常中断点

维度五：时间专注维度
  专注稳定性、分心高发时段、黄金学习时段
```

### 6.1 建议输出结构

```text
📊 全景月度报告（五维度）

① 错题维度
[数据 + 结论]

② 理解维度
[数据 + 结论]

③ 知识沉淀维度
[数据 + 结论]

④ 计划执行维度
[数据 + 结论]

⑤ 时间专注维度
[数据 + 结论]

综合判断：
[本月学习系统最强的一环]
[本月最需要补的一环]

下月优先动作：
[只选1件最关键的事]
```

---

---

## 十、交接协议与校验

所有跨 SKILL 的数据交接与回写都强制校验 `schemas/handover-protocol.schema.json`（v2.1）。本 SKILL 不新增字段、不新增枚举。

### 10.1 协作拓扑

```text
                      🔗 学习系统协调器
                   （路由 · 去重 · 按需汇总）
                              │
      ┌───────────────────────┼───────────────────────┐
      ▼                       ▼                       ▼
 ❌ 错题本 ──wrong_answer_handover──▶ 各学科错误 DNA
      ▲                                     │
      └────────deep_analysis_writeback──────┘

 🧬 学习DNA ◀── profile_writeback（通用层）
            ◀── subject_profile_writeback（subjectExtensions / extensions）
            ◀── teacher_writeback（老师端，需 teacherWritebackConsent）

 ⏰ IM智能提醒 ◀── reminder_enqueue ──── 各 SKILL
               ──── reminder_sync ────▶ 发送方
```

### 10.2 本系统实际使用的 handoverType 清单

| handoverType | 谁发 | 谁收 | 必填 payload | 必检 consent 位 |
|---|---|---|---|---|
| `wrong_answer_handover` | `xiaozhi-correction-notebook` | 各学科错误 DNA | `wrongAnswerData` | `crossSkillSharing` |
| `deep_analysis_writeback` | 各学科错误 DNA | `xiaozhi-correction-notebook` | `deepAnalysisData` | `crossSkillSharing` |
| `profile_writeback` | 通用端 SKILL | `xiaozhi-learning-dna` | `profileData` | `crossSkillSharing`；`updateTarget=emotion_dimension` 时另需 `emotionTrackingConsent=true` |
| `subject_profile_writeback` | 学科端与通用扩展 SKILL | `xiaozhi-learning-dna` | `profileData`（`subjectExtensionPatch` / `extensionPatch`） | `crossSkillSharing` |
| `reminder_enqueue` | 任意 SKILL | `xiaozhi-im-reminder` | `reminderData` | `reminderConsent` |
| `reminder_sync` | `xiaozhi-im-reminder` | 原发送方 | `reminderData` | `reminderConsent` |
| `teacher_writeback` | 老师端 SKILL | `xiaozhi-learning-dna` | `teacherWritebackData` | `teacherWritebackConsent=true` |

**七种类型全部要校验**：`sessionId` / `protocolVersion` / `handoverType` / `sender` / `recipient` / `consent` / `payload` / `timestamp` 均为必填；`sender` 与 `recipient` 必须取自 schema 的 SKILL 枚举；`consent.crossSkillSharing` 必填。

### 10.3 校验示例

错题交接（完整示例见 `schemas/examples/wrong-answer-handover.example.json`）：

```json
{
  "sessionId": "sess-demo-001",
  "protocolVersion": "2.12.7",
  "handoverType": "wrong_answer_handover",
  "sender": "xiaozhi-correction-notebook",
  "recipient": "xiaozhi-math-error-dna",
  "consent": { "crossSkillSharing": true, "verifiedAt": "2026-05-11T20:00:00+08:00" },
  "payload": {
    "wrongAnswerData": {
      "errorId": "err-20260511-003",
      "subject": "math",
      "concept": "一次函数解析式推导",
      "handoverTrigger": "stubborn_weakness",
      "basicDimension": "概念模糊",
      "occurrenceCountInWindow": 3,
      "surfaceInfo": {
        "questionAbstract": "已知直线过(1,3)和(2,5)，求解析式",
        "studentAnswer": "y=2x+3",
        "correctAnswer": "y=2x+1",
        "surfaceRootCause": "代入一个点后直接把 b 写成 3"
      }
    }
  },
  "timestamp": "2026-05-11T20:01:00+08:00"
}
```

扩展档案回写（完整示例见 `schemas/examples/subject-profile-writeback.example.json`）：

```json
{
  "sessionId": "sess-demo-005",
  "protocolVersion": "2.12.7",
  "handoverType": "subject_profile_writeback",
  "sender": "xiaozhi-time-focus-coach",
  "recipient": "xiaozhi-learning-dna",
  "consent": { "crossSkillSharing": true, "verifiedAt": "2026-05-12T21:00:00+08:00" },
  "payload": {
    "profileData": {
      "updateTarget": "extension",
      "extensionPatch": {
        "focus": {
          "goldenSlots": ["晚饭后 1 小时"],
          "avgFocusMinutes": 22,
          "confidenceLevel": "preliminary_trend",
          "lastUpdated": "2026-05-12"
        }
      }
    }
  },
  "timestamp": "2026-05-12T21:01:00+08:00"
}
```

其余五类的示例见 `schemas/examples/` 目录。

### 10.4 校验失败时的处理

1. **阻断写入**：格式不合规的数据一律不写入长期档案。
2. **降级不中断**：本次对话降级为"单会话纯文本诊断"，继续为学生服务，并如实说明"这条记录我没能存进去"。
3. **不重试超过一次**：同一条交接最多重投一次，仍失败就放弃并记入本次会话说明。

---
