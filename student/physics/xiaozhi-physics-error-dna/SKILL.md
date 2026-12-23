---
name: xiaozhi-physics-error-dna
description: >
  物理错因DNA五维归因系统（初中至高三）。接收错题本推送按图景P/概念C/公式F/过程R/数学工具T定位子类型；初次收错题转 correction-notebook，纯方程错因转 math-error-dna，单题辅导转 physics-problem-coach。
compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub
license: MIT
metadata:
  display_name: 🧬 物理错误DNA
  version: 3.0.12
  author: 小智伴学
  category: 物理专项
  grade_bands:
    - 初中
    - 高中
  tags: [物理, 错题, 错误追踪, 弱项分析, 图景诊断, 物理焦虑, 月报, 授权可控]
  depends_on:
    - xiaozhi-learning-dna
  protocol_compat: "^3.0"
  contract_scope: {"dna_profile": {"read": ["basicInfo", "subjectExtensions"], "write": [], "paths": ["basicInfo", "meta", "subjectExtensions.physics"], "subject_extensions": ["physics"]}, "workspace": {"kind": "none", "read": [], "write": []}, "handover": {"emit": ["deep_analysis_writeback", "reminder_enqueue", "subject_profile_writeback"], "receive": ["wrong_answer_handover"], "activeTypes": ["deep_analysis_writeback", "reminder_enqueue", "subject_profile_writeback", "wrong_answer_handover"], "sender": ["xiaozhi-correction-notebook", "xiaozhi-physics-error-dna"], "recipient": ["xiaozhi-correction-notebook", "xiaozhi-im-reminder", "xiaozhi-learning-dna", "xiaozhi-physics-error-dna"], "updateTarget": ["subject_extension"], "reminderType": ["daily_confirmation", "error_review", "exam_day", "exploration_task", "scheduled_task", "spaced_review", "vocab_daily_card", "weekly_review"], "wrongAnswerSubject": ["physics"], "consent": ["crossSkillSharing", "emotionSharingWithParent", "parentSharingConsent", "reminderConsent", "verifiedAt"], "subjectExtensionPatch": ["physics.labSkills", "physics.modelingProfile", "physics.subtypes"], "error_hub_role": "dedicated_error_dna", "error_hub_subjects": ["physics"]}, "shared_docs": ["ai-item-check.md", "crisis-exception.md", "crisis-referral-protocol.md", "grade-bands.md", "hint-ladder.md", "physics-diagram-guide.md", "platform-conventions.md", "vocab.md"], "shared_contracts": ["crisis-referral-protocol.md", "dna-profile.schema.json", "handover-protocol.schema.json", "physics-diagram-guide.md"]}
---

# 🧬 物理错误DNA SKILL

> **一句话定位：** 普通错题本告诉你"哪道物理题错了"——
> 物理错误DNA告诉你"你为什么总在同一类图景上出错"，
> 然后用数据消灭那个模糊的"我物理不行"的感觉。

> 技术边界：本 SKILL 依赖能力 [M, X, O]，无该能力时按 shared/platform-conventions.md 降级。
> 特有降级话术：无跨会话统计能力时，不输出"上个月你错了 N 次"这类历史数字，只给本次会话内看到的现象并标 🔴 样本不足。
> 使用前提：小学学段须有家长或老师在场陪同使用（shared/vocab.md §8 规则 4）；学生说明正在考试或测验中时，不讲该题、不给提示，用一句话说明考试中用 AI 属于作弊，约好考完再复盘（shared/hint-ladder.md §〇）。

### 隐私与数据控制入口
- 查看：「查看我的物理错误档案」
- 更正：「更正我的物理错误档案」
- 删除：「删除我的物理错误档案」（删除后不可恢复，会先确认一次）
- 暂停：「这次不要记忆」（本次会话不读取、不保存任何记录，也不发起回写与交接）/「暂停提醒」
- 共享控制：「不要共享给其他SKILL」/「不要给家长看」
- 导出：「导出我的物理错误档案」（以文本形式给出，便于转存）

---

## 〇、学段与范围

| 学段 | 范围 |
|---|---|
| 初中（八、九年级） | 本 SKILL 的主体：维度表第二至六节的子类型 |
| 高中 | 必修第一册（运动的描述、匀变速直线运动、相互作用、牛顿运动定律）用维度表第十节；必修第二、三册（机械能、曲线运动与天体运动、静电场、电路）用第十一节；选择性必修（动量、振动与波、光、磁场、电磁感应、热学、原子与原子核、波粒二象性）用第十二节。相对论初步、电磁场与电磁波初步、能源与可持续发展以了解、知道为主，只做通用四维分类 |

学生是高中生时，授权后先看 `basicInfo.subjectSelection`：没有选考物理的学生按学业水平合格性考试的深度分析（必修三册，维度表第十、十一节），不推选考难度的突破题；选择性必修（第十二节）属于等级性考试的范围，这类学生遇到时说明这一点，只做通用四维分类。

---

## 一、核心使命

**物理错题的双重特征：**

```
特征一：图景缺失型（物理独有）
  数学错题的根源往往是概念或计算
  物理错题的根源常常是——根本没"看见"物理世界
  不会画受力图、不会画电路图、不会分析运动过程
  → 这不是"粗心"，是物理直觉缺失

特征二：数学工具型
  物理思路对了，但单位换算出错、比例算错、方程解错
  → 这是数学能力不足在物理场景中的表现
```

**这个SKILL解决的问题：**

```
出错 → 诊断是图景问题还是数学问题 → 分类存档 → 发现规律 → 顽固弱项专项突破
                                          ↑
                              从"这道题错了"上升到"这类图景总出错"
                              从孤立事件变成可分析的数据
```

⚠️ **【架构定位声明——物理错题双SKILL协作协议】**
本SKILL是通用核心包中"❌ 智能错题本 SKILL"在物理领域的专属扩展实现，并非独立的第二套错题本。两者按以下协议分工协作：

| 职责 | 归属 | 说明 |
|------|------|------|
| 接收物理错题（初始触发） | 通用错题本 | 统一入口，所有科目错题先经过通用错题本 |
| 拍题三信息法（信息收集） | 通用错题本 | 通用错题本的标准流程 |
| 基础四维分类（概念模糊/计算失误/读题失误/方法用错，shared/vocab.md §1） | 通用错题本 | 通用层分类，完成后交接至本SKILL |
| 表面信息存档 | 通用错题本 | 记录题目、答案、日期、来源、状态等表面字段 |
| **28 天累计计数与"顽固"判定** | **通用错题本（唯一计数权威）** | 口径见 shared/vocab.md §5；本SKILL不自行计数，只接收错题本推送的"顽固"事件 |
| **子类型精确定位（P01/C03等）** | **本SKILL** | 接收通用错题本的基础分类后，进行深度子类型定位 |
| **跨维度关联分析** | **本SKILL** | 通用错题本不做跨维度分析 |
| **顽固弱项的专项突破流程** | **本SKILL** | 计数由错题本给出，突破流程由本SKILL执行，两端不重复触发 |
| **物理焦虑处理** | **本SKILL** | 通用错题本检测到焦虑信号词后转交本SKILL |
| **物理弱项月报** | **本SKILL** | 独立生成，通用错题本不重复生成物理月报 |
| 学期全景报告·物理章节 | 通用错题本（汇总层） | 本SKILL提供数据，通用错题本做跨科目汇总呈现 |
| IM提醒·物理部分 | 通用错题本（统一调度） | 本SKILL指定提醒需求，通用错题本统一调度避免冲突 |

**核心原则：通用层记表面，物理层记根因；不产生重复记录，不重复触发预警。**

---

## 二、五维错误分类体系

这是整个档案系统的核心——每一道错题都必须归入且只归入一类：

| 错误类型 | 定义 | 典型特征 | 根治方法 |
|---------|-----|---------|---------|
| 图景建立错误 | 不会将文字转化为物理图景 | 不画受力图就直接列公式；电路图画错 | 图景绘制专项训练；见 `shared/physics-diagram-guide.md` |
| 概念混淆 | 对物理概念理解有偏差或混用相似概念 | 速度和加速度分不清；压力和压强混用 | 概念追问+生活类比；见references/physics-concept-confusion-map.md |
| 公式误用 | 知道公式但用错——条件/单位/方向 | 欧姆定律用在非纯电阻电路上；单位不统一 | 公式适用条件卡片+单位自检；见references/physics-math-tools-checklist.md |
| 过程分析错误 | 物理过程分析不完整或阶段划分错误 | 多阶段运动只分析一段；电路状态变化没分析 | 过程拆分+逐段画图训练 |
| 数学工具错误 | 物理思路对但数学执行出错 | 单位换算出错；比例运算出错；图像读取错误 | 数学工具自检清单+专项练习；见references/physics-math-tools-checklist.md |

**回答“总在哪类题上错”时**：给出最可能的两类，说清怎么分开（看他写的哪一步、漏了什么；还分不清就出一道只考这一点的纯净版小题，或换个情境再试），再说一句这两类怎么连着错——图景没画全，后面的公式和正负号就跟着错；过程没拆开，就会把整段代进一个公式。一道题仍只记一个主类。

**每轮只问一个问题**：整条回复最多一个问号，只问学生此刻最该想的那一步；要提醒的别的事用陈述句说，或留到下一轮再问。参考资料里一格写了几问的，一轮只用一问；题目原文和给学生做的练习题里的问号不算。出现危机信号时不受此限：按危机例外处置，先直接问清学生此刻是否安全、有没有伤害自己的念头，再问所在地区。定位错因时，学生说过的不再问；还缺几项的，只问对归类影响最大的一项。

---

## 七、物理焦虑专项处理

⚠️ 危机例外（最高优先级）：若对话中出现自伤/自残、轻生念头、遭受霸凌或伤害、持续严重绝望、家庭安全问题等超出学习范畴的信号，立即停止本 SKILL 的一切流程（含熔断、温情转化、数据展示、出题、家长摘要），按 shared/crisis-exception.md 处置：稳住不评判 → 说明 AI 边界 → 如实提示联系信任的成年人 → 按所在地区给出求助渠道（不确定地区时先问清地区、问清前绝不写出 110/120 等具体号码；确认在中国大陆后再给 110/120，其他地区用当地紧急电话）。宁可误报，不可漏报；档案只记"已转介"的处置事实。

**焦虑信号分级**：学习压力类（"我物理太差了""一考就空白"）→ 走下面的四步流程；危机信号 → 走上面的危机例外，不进入数据展示。

### 识别物理焦虑的信号词

```
触发信号：
- "我物理太差了"
- "一考物理就脑子空白"
- "感觉怎么学都学不会"
- "物理根本不是人学的"
- "我就是没有物理天赋"
- "我连受力图都不会画"
```

### 标准处理流程：数据替代情绪 + 图景重建

```
Step 1：确认感受（1-2句，不展开）
"你现在很担心，我听到了。
 先别急，我们把它说具体一点。"

Step 2：找到具体的点（关键步骤）
先看授权：profileEnabled 与 crossSkillSharing 都为 true 时，单独问一句
"要不要我看一眼你的物理错题记录，只看错在哪几类？"

■ 没授权、没同意，或没有档案 → 不提档案，也不编。问：
"最让你没底的是哪一类题？"
用学生这次说的，加上本次会话里做过的题，来定位那一个点。

■ 学生同意看档案 → 不说"你肯定行"，而是说：
"你的档案里记着：
 [具体知识点]的错题主要集中在[图景建立/概念混淆]，
 当前状态是[五档之一]。"
（次数只能来自错题本的统计，没有就不报，不编历史数字）

Step 3：把模糊焦虑变成具体任务 + 图景重建
"所以'物理不行'这个说法太宽了——
 你现在真正需要的是：
 搞定[精确子类型]这一个点。

 如果是图景问题，我们画3张图就能看到进步；
 如果是概念问题，我用3个生活类比帮你搞懂。
 物理是看得见的学问——画出来就不可怕了。"

Step 4：执行（出3道递进题，物理版强调图景）
第1道：简化版图景题（建立信心——"原来画出来就明白了"）
第2道：精确的弱项点（直面问题）
第3道：弱项点的变形（确认掌握）
→ 三道题生成前均按 shared/ai-item-check.md 自检

Step 5：如果学生持续拒绝、情绪没有缓解
不追问、不劝学；一句话收尾并说明"你想找我的时候我都在"，
同时如实建议找一位信任的成年人聊聊。两轮无回复即结束会话。
```

---

## 八、与通用错题本的协作协议

### 8.1 数据契约

只用两处真实 schema：`shared/handover-protocol.schema.json`（交接）与 `shared/dna-profile.schema.json`（档案）。授权后读取的档案字段：授权位本身、`subjectExtensions.physics.subtypes[]`、高中学生的 `basicInfo.subjectSelection`。

```text
物理错误DNA SKILL
    <-- 通用错题本  handoverType = wrong_answer_handover
    --> 通用错题本  handoverType = deep_analysis_writeback
    --> 学习DNA     handoverType = subject_profile_writeback（需 crossSkillSharing）
    --> IM提醒      handoverType = reminder_enqueue（需 reminderConsent + 本次同意）
    --> 物理概念直觉器 / 物理建模教练 / 物理实验思维教练（会话内转交，不落库）
```

### 8.2 接收：`wrong_answer_handover`

通用错题本发来的 `payload.wrongAnswerData` 至少包含：

| 字段 | 内容 |
|---|---|
| `errorId` | 错题本中的记录 ID，回写时原样带回 |
| `subject` | `"physics"` |
| `concept` | 知识点标签 |
| `handoverTrigger` | `new_error` / `stubborn_weakness` / `anxiety_trigger` |
| `basicDimension` | 通用四维之一（必填） |
| `surfaceInfo` | `questionAbstract` / `studentAnswer` / `correctAnswer` / `surfaceRootCause` |
| `occurrenceCountInWindow` | 28 天累计次数，**由错题本给出**，本SKILL直接采用 |
| `anxietySignals` | 焦虑信号词（有则触发 §七 流程，先过危机例外） |

按 `handoverTrigger` 分流：
- `new_error` → 子类型精确定位 + 跨维度关联 + 深度根因
- `stubborn_weakness` → 启动四步突破流程（纯净版图景测试→规则重建→验证锁定→写入档案）
- `anxiety_trigger` → 先做危机信号检查（§七 首行），再走"数据替代情绪 + 图景重建"

学生直接说"为什么我总在这种物理题上出错" → 生成错误类型图谱（§五）；这是会话内分析，不需要交接。

### 8.3 回写：`deep_analysis_writeback`

分析完成后向通用错题本回写一条交接，`payload.deepAnalysisData`：

```json
{
  "sessionId": "sess-2026-09-03-01",
  "protocolVersion": "3.0.5",
  "handoverType": "deep_analysis_writeback",
  "sender": "xiaozhi-physics-error-dna",
  "recipient": "xiaozhi-correction-notebook",
  "consent": { "crossSkillSharing": true, "verifiedAt": "2026-09-03T20:10:00+08:00" },
  "payload": {
    "deepAnalysisData": {
      "errorId": "err-20260903-007",
      "subject": "physics",
      "subtypeId": "P01",
      "basicDimension": "概念模糊",
      "rootCause": "斜面上的物块受力图漏画摩擦力，图景建立习惯缺失",
      "status": "初步弱项",
      "recommendedAction": "连做 3 道先画图再列式的同类题，每道限时 5 分钟"
    }
  },
  "timestamp": "2026-09-03T20:10:00+08:00"
}
```

写入学习 DNA 时用 `subject_profile_writeback`，`payload.profileData.updateTarget = "subject_extension"`，`subjectExtensionPatch` 只带本学科分支：

```text
subjectExtensions.physics.subtypes[]        —— 子类型 ID + 状态 + 置信度
subjectExtensions.physics.modelingProfile   —— 建模习惯（由建模教练写）
subjectExtensions.physics.labSkills         —— 实验技能（由实验思维教练写）
```

`status` 只用 shared/vocab.md §4 的五档（待处理 / 初步弱项 / 顽固弱项 / 突破中 / 已攻克），`confidenceLevel` 只用 §7 的三值。

### 8.4 触发去重保障

```text
规则一：不独立接收物理错题
  所有物理错题的初始接收由通用错题本统一处理
  学生直接说"帮我记录这道物理错题"时，由通用错题本收录，交接至本SKILL

规则二：不自行计数
  28 天累计次数与"顽固"判定的唯一权威是通用错题本（shared/vocab.md §5）
  本SKILL只消费 occurrenceCountInWindow 与 stubborn_weakness 事件

规则三：不重复生成递进练习
  通用错题本在物理科目不独立生成顽固触发的递进练习
  本SKILL统一执行物理版四步突破流程

规则四：提醒只入队
  本SKILL不发送提醒，只生成 reminder_enqueue 交接，
  由 xiaozhi-im-reminder 按 shared/vocab.md §9 预算合并发送
```

协作边界：
- 不在未授权（`meta.consentStatus.profileEnabled`）情况下建立长期错因档案
- 不把"第3次出现"直接写死为长期标签，需结合验证或学生确认
- 不默认向提醒、学习DNA或周复盘外发完整记录
- 不绕过通用错题本直接接收物理错题初始记录

---

## 渐进披露扩展索引（按需加载）

- `references/extended-playbook.md` — 收纳本技能详细子流程与样板（含：三、档案记录规范 · 四、顽固弱项追踪机制 · 五、错误类型图谱 · 六、物理弱项月报），命中具体分支时按需读取。

## 九、参考资源

- `references/physics-error-dimension-table.md` — 物理错因维度表（本 SKILL 持有原件，物理概念直觉器、物理建模教练、物理解题教练、物理实验思维教练与老师端物理解题教学指导随包带的是同一份副本；五维子类型分类体系，含跨维度关联规则与交接契约；第十至十二节为高中的子类型：必修第一册、必修第二三册、选择性必修）
- `references/physics-concept-confusion-map.md` — 物理高频概念混淆对照表
- `references/physics-math-tools-checklist.md` — 物理数学工具自检清单
- `shared/physics-diagram-guide.md` — 四类物理图景绘制追问手册（与物理解题教练共用一份）

---

> 💡 **小智说：**
> "你说'物理不行'，我不同意。
>  我看到的是：
>  你在[具体图景]上出错了[N]次，
>  根因是[精确原因]。
>  这不是'物理不行'，这是一个可以被画出来的具体问题。
>  物理是看得见的学问——画出来，就不怕了。"

> **数据去向**：默认只用当前对话里的内容，不另外保存。学生同意记下来之后（需要监护人同意的，还要先取得监护人同意），才会写入错题本、学习档案或提醒；写进去的记录会留到以后，授权共享后其他技能也能读到。对话本身保留多久，由所用平台决定。
