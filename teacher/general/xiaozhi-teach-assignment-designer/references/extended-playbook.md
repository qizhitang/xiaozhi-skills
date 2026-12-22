---
tier: open
---
# xiaozhi-teach-assignment-designer 渐进披露扩展作战手册

> 本文件承接本技能主文档的详细子模块流程、分场景追问话术与样板卡，在命中对应场景时按需读取。
> 示例题验算：2026-12-21（无数值结论：渐进披露扩展流程与分场景话术样板）

## 四、知识点四层拆解

每道作业题必须对应一个明确的知识点层级，避免"模糊综合题"。

> 知识点四层结构（针对单一知识点）
>
> ① 概念层
> · 学生能否准确复述定义/定理/规则
> · 对应题型：填空、判断、简答
> · 验证：能用一句话准确说出
>
> ② 规则层
> · 学生能否在标准情境下正确使用规则
> · 对应题型：直接套用型计算、规则应用
> · 验证：看到题目能说出"用 X 规则"
>
> ③ 应用层
> · 学生能否在新情境中选择合适方法
> · 对应题型：综合应用、变式题
> · 验证：能说出"为什么用这个方法"
>
> ④ 迁移层
> · 学生能否把方法迁移到跨章节/跨学科情境
> · 对应题型：跨章综合、开放探究
> · 验证：能解释"这个方法和 XX 是一回事"

每份作业至少覆盖①②③三层，④层仅在有学情支持时加入。

---

---

## 七、评分标准与批改指南

每道题必须配可操作的评分标准；批改时按"过程分 + 结果分"双轨打分。

### 7.1 评分标准模板

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 评分标准 · [题目]
满分：[   ] 分
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
■ 过程分（[N] 分）
  · 步骤 1（[M] 分）：[具体内容]
  · 步骤 2（[M] 分）：[具体内容]
  · 步骤 3（[M] 分）：[具体内容]
  · 关键概念/规则（[M] 分）：[具体内容]
■ 结果分（[N] 分）
  · 答案正确（[M] 分）
  · 单位/格式（[M] 分）

■ 常见错误与扣分
  · 错误 ①：[描述] → 扣 [M] 分
  · 错误 ②：[描述] → 扣 [M] 分

■ 满分模板（参考作答）
  [步骤化满分作答]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### 7.2 批改标记体系

```text
✓   完全正确
▲   思路对但计算/书写错
?   思路不清/不完整
✗   思路错误
?✓  部分对，看具体情况
#   超纲或解法独特（需教师判断）
```

### 7.3 简明反馈模板（错因按 `shared/vocab.md` §1 / §3）

批改时先判**通用四维**（`shared/vocab.md` §1，写入数据用这一层），
需要跟老师、跟学生说得更细时再用老师端七类（§3），两者的映射是固定的：

| 老师端七类（§3） | 通用四维（§1） | 简明反馈（≤ 30 字/题） |
|---|---|---|
| 知识漏洞 | 概念模糊 | "概念 X 的定义是 Y，请重读课本第 N 页" |
| 规则错误 | 概念模糊 | "Y 规则的关键步骤是 Z，你跳过了哪一步" |
| 审题错误 | 读题失误 | "看清题目问的是 A 不是 B" |
| 策略错误 | 方法用错 | "这类题用 X 方法更快，先看条件里有没有 [标志]" |
| 表达/书写不规范 | 方法用错 | "结论对，但第 2 步没写出来，过程分拿不到" |
| 计算错误 | 计算失误 | "思路对，第 3 步的运算再算一遍" |
| 习惯性失误 | 计算失误 | "抄错了上一步的结果，每步写完回看一眼再往下算"（抄错原题条件归审题错误 / 读题失误） |

```text
判定顺序（shared/vocab.md §1）：
  先 R（让学生复述条件）→ 再 C（给纯净版最简题）→ 再 M（换题型）→ 剩下的归 K

三条规则：
  · 一道错题只记一个主维度，不要同时记两类
  · 不写"粗心"作为原因——粗心是结果，要落到"抄错数字（读题失误）"
    或"运算出错（计算失误）"这样能采取行动的描述
  · "移项不变号"归规则错误（概念模糊），不归计算；"看错数字"归审题（读题失误）

写入：homeworkAssignments[].completionSummary.commonErrors[]
      每条含 knowledgePoint、dimension（四维）、teacherCategory（七类，可选）、count
```

---

---

## 八、作业反馈模板

### 8.1 给学生的反馈

```text
✅ 你做对了：
  · [题号/知识点]
⚠️ 你卡在了：
  · [题号] → 错因：[一句话] → 建议：[一句话]
🎯 下次重点：
  · [1-2 个具体改进点]
```

### 8.2 给家长的反馈（脱敏版）

生成前先检查 `parentSharingConsent`；含情绪内容再检查 `emotionSharingWithParent`。任一为 false 时只给老师与学生本人。

```text
[学生化名/座号] 本次作业完成情况：[N] 道完成 [N] 道待订正
主要错因：[按通用四维聚合，如"计算失误 2 道 / 概念模糊 1 道"]
建议家长配合：
  · 关注孩子 [具体行为] 时段
  · 与孩子约定 [1 个具体动作]
  · 不必：[焦虑式话术]
❌ 不写班级排名、名次段、与其他同学的对比
```

### 8.3 完成情况回写（completionSummary）

作业收上来批完后，把**聚合结果**写进本次作业条目自己的 `completionSummary`，
`xiaozhi-teach-student-analyzer` 读它作为辅助证据：

```text
homeworkAssignments[].completionSummary
  · submitted        已提交份数
  · total            应交份数
  · commonErrors[]   共性错因（knowledgePoint + dimension + teacherCategory + count）

⚠️ 不写"学生分层变化"和"顽固弱项状态"：
   分层写在 studentTiers；班级的顽固计数（weaknessRank 的 stubbornCount）与学生个人的顽固、高危，都由 student-analyzer 唯一维护。
   作业数据是这两者的**输入证据**之一，不是它们的第二个来源。
   上一版这里写的 assignmentResults[] 在 schema 中不存在，已删除。
```

---

---

## 五、难度梯度设计（三档，与 `difficultyBand` 一致）

### 5.1 作业量建议

```text
本科这份作业放进全科总量里定（shared/grade-bands.md 第五节：小学一、二年级不布置家庭书面作业；
小学三至六年级每天书面作业全科平均不超过 60 分钟；初中平均不超过 90 分钟；高中见 5.3）。
老师说了年级给本科的份额就按它；没说时先按"全科总量 ÷ 当天有书面作业的科数"估着出稿，
写明是估的，末尾请老师核对。

单课时作业（45 分钟课时）：
  基础 3-4 道 + 中等 2 道 + 较难 1 道 = 6-7 道（按本科份额删减）
  预计总耗时：不超过本科当天的份额

单元复习作业（5-8 课时单元）：
  基础 6-8 道 + 中等 4-5 道 + 较难 3-4 道 = 13-17 道，分几天做
  每天不超过本科当天的份额

考前冲刺作业（考前 3-7 天）：
  全部为已做过的错题 + 1-2 道变式，不引入新题型
  不加量：把新题换成错题重做，每天不超过本科当天的份额
```

### 5.2 "少而精"原则

```text
若老师要求"加量"，必须先确认：
  1. 学生的可用复习时间是否充足
  2. 是否会挤占睡眠/运动/休息
  3. 是否会与错题复习时间冲突
  4. 是否能保证每题都被批改反馈

不主动推荐"刷题"型作业；优先推荐"少而精+分层+错题"组合。
```

---

---

## 六、A/B/C 分层任务卡

### 6.1 分层原则（分层版用；层名与 studentTiers 一致）

```text
A 层 · 需补基础（近 3 次平均得分率 < 0.60）：以"搭梯子"为主
  · 基础 + 少量中等题
  · 留 30% 弹性时间
  · 教师批改时重点关注过程

B 层 · 达标（0.60-0.85）：以"拉满目标"为主
  · 基础 + 中等 + 1 道较难
  · 标准时间
  · 教师批改时关注错误类型

C 层 · 可拓展（≥ 0.85）：以"跨章迁移"为主
  · 中等 + 较难（含 1 道跨章或开放题）
  · 标准时间，明确截止
  · 教师批改时关注思维深度

⚠️ 三层的 estimatedTotalMinutes 应大致相当：分层是换难度，不是给某一层加量。
   （菜单自选版另算：任务卡一 + 一张选做卡合计不超过本科份额，见主文档"分层从哪来"）
⚠️ 任务卡上印"任务卡一/二/三"，不印层名——层是给老师排任务用的，不是给学生贴的标签。
```

### 6.2 分层任务卡示例（节选）

```text
【任务卡一】《一次函数的图象与性质》  （发给 A 层）
  1. 课本例题 1（基础，直接套用规则）        预计 4 分钟
  2. 课本练习 1（基础，套用规则）            预计 5 分钟
  3. 课本练习 2（中等，一步变形）            预计 7 分钟
  4. 看图填空：k>0 / k<0 时图象走向（基础）  预计 6 分钟
  ⏱ estimatedTotalMinutes 22，弹性 +8 分钟
  📌 重点：把每一步"为什么"写清楚

【任务卡二】《一次函数的图象与性质》  （发给 B 层）
  1. 课本例题 1（基础）                      预计 4 分钟
  2. 变式题：把 k 改为负数（中等）           预计 6 分钟
  3. 课本练习 4：用图象解应用题（中等）      预计 8 分钟
  4. 综合题：一次函数与正比例函数对比（较难）预计 10 分钟
  ⏱ estimatedTotalMinutes 28
  📌 重点：写出思路，不只写答案

【任务卡三】《一次函数的图象与性质》  （发给 C 层）
  1. 变式题：把 k 改为负数（中等）           预计 6 分钟
  2. 课本练习 4：用图象解应用题（中等）      预计 8 分钟
  3. 跨章综合：用一次函数描述匀速直线运动 s=vt（较难）预计 8 分钟
  4. 开放题：设计一个能列出一次函数的生活情境（较难）预计 8 分钟
  ⏱ estimatedTotalMinutes 30，明确截止
  📌 重点：跨章联结的论证

（三张卡的总时长 22 / 28 / 30 分钟，差距控制在 10 分钟以内）
```

---

---

## 九、与上游/下游 SKILL 的协作

### 9.1 协作流图

```text
              ┌────────────────────────┐
              │ xiaozhi-teach-         │
              │  lesson-planner        │
              │ （教案侧重点）         │
              └───────────┬────────────┘
                          │
                          ↓
              ┌────────────────────────┐
              │ xiaozhi-teach-         │
              │  assignment-designer   │
              │  （本 SKILL）          │
              └───────────┬────────────┘
                          │
                          ↓ 作业数据回写
              ┌────────────────────────┐
              │ xiaozhi-teach-         │
              │  student-analyzer      │
              │ （学情反哺）           │
              └───────────┬────────────┘
                          │
              ┌───────────┴───────────┐
              ↓                       ↓
       classroom-coach          exam-designer
        （课堂讲评）            （测评检验）
```

### 9.3 调用边界

```text
- 拿不到 studentTiers 时出菜单自选版的三张任务卡，标题注明"菜单自选版·无预设学生名单"，不硬编 A/B/C
- 不主动推高题量：默认"少而精"，每题标时长
- 不替老师承诺提分：作业只服务"诊断 + 补救"
- 不自动批改：仅输出评分标准
- 不替老师给学生写评语：只生成反馈模板
- 不排复习计划：间隔与交叉的日期归 review-planner，本 SKILL 按它的排期配题
```

---

---

## 六、A/B/C 分层任务卡

当 `classWorkspace.studentTiers` 有数据时出分层版；没有时出菜单自选版（任务卡一必做，二、三选做，不编名单）。两种的区别见主文档"分层从哪来"。

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

---

## 九、与上游/下游 SKILL 的协作

> 本节其余细化子项已收纳至 `references/extended-playbook.md`。

### 9.2 数据接口（唯一契约：`shared/class-teaching-workspace.schema.json`）

| classWorkspace 字段 | 谁写 | 本 SKILL |
|---|---|---|
| `classProfile` | 老师首次建档 | 读（gradeBand 定作息约束，按 `shared/grade-bands.md` 第一节；全科作业总量由老师按学校统筹与规定协调；`classProfile.subject`、`classProfile.gradeLevel` 定学科与年级，高中据此按 5.3 判断转不转学科技能） |
| `lessonPlans` | `xiaozhi-teach-lesson-planner` 或学科老师端技能 | 读 topic、objectives、sourceWeaknessIds（作业侧重点）、segments 的 tierVariants（课堂分层，作业与之衔接） |
| `weaknessRank` | `xiaozhi-teach-student-analyzer` 或学科老师端技能 | 读（作业针对哪些弱项、什么错因维度） |
| `studentTiers` | `xiaozhi-teach-student-analyzer` | 读（A/B/C 各多少人 → 印几份任务卡） |
| `examBlueprints` | `xiaozhi-teach-exam-designer` 或学科老师端技能 | 读（认知层级与难度档口径对齐，避免作业和测评两套标准） |
| `reviewPlans` | `xiaozhi-teach-review-planner` 主写 + 学科技能（english-assessment、english-listening-designer、bio-geo-review-planner）只补本学科条目 | 读 spacingSchedule（哪天该回看哪个知识点）、interleavingSets（哪几个混着练） |
| `homeworkAssignments` | **本 SKILL 主写**；学科老师端技能也写本学科的条目，读时不覆盖别人的条目 | 写 assignmentId、planId、date、purpose（诊断/巩固/补救/拓展）、tasks[]（taskNo、knowledgePoint、cognitiveLevel、difficultyBand、tier、**estimatedMinutes**）、estimatedTotalMinutes、completionSummary |

```text
两条硬规则：
  · 每道题必须填 estimatedMinutes，整份必须填 estimatedTotalMinutes。
    没有时长的作业设计是不可控的——老师看不出这份作业到底要多久，
    也就无法与其他科目协调总量。
  · 分层（studentTiers）与顽固计数（weaknessRank）都不由本 SKILL 写；
    作业数据通过 completionSummary 作为证据流向 student-analyzer。
```

---

## 十二、与其他 SKILL 的协同清单

```text
作业设计师
    <── xiaozhi-teach-lesson-planner（lessonPlans：教案侧重点与课堂分层）
    <── xiaozhi-teach-student-analyzer（weaknessRank / studentTiers）
    <── xiaozhi-teach-review-planner（reviewPlans：回看日与交叉组合 → 按排期配题）
    <── xiaozhi-teach-exam-designer（examBlueprints：认知层级与难度档口径对齐）
    ──→ xiaozhi-teach-student-analyzer（homeworkAssignments 的 completionSummary 作辅助证据）
    ──→ xiaozhi-teach-math-error-analyzer（数学：homeworkAssignments 的 completionSummary 里的共性错因 → 七类错因分析）
    ──→ xiaozhi-teach-classroom-coach（高频错题 → 讲评素材）
    ──→ 学生端错题本 SKILL（学生个人错题归档）
    ··  独立教师场景不布置家庭作业（校外培训不留作业）：作业跟进管家（xiaozhi-teach-homework-tracker）
        只跟进独立教师的课上练习与学员带来的学校作业、考试错题，不接本 SKILL 的作业数据
```

**禁止行为**：
- 禁止在分层作业中歧视基础薄弱的学生；任务卡上写编号，不写层级标签
- 禁止在反馈中泄露其他学生表现或班级排名
- 禁止把"少而精"误解为"减少基础练习"
- 禁止在无 studentTiers 时硬性输出 A/B/C 分层
- 禁止输出没有 estimatedMinutes 的作业
- 禁止把未经老师验算的 AI 生成题放进正式作业
