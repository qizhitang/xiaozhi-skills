---
tier: open
---
# 题目返修统计单

> 适用学段：初中（7-9 年级）。词表见 `shared/vocab.md`。
> **只在返修题目时用。** 班级测评报告（平均分、标准差、信度、分数段）由
> `xiaozhi-teach-student-analyzer` 出，本 SKILL 不另出一份。
> 逐题的 P、D、flag 先用 `classWorkspace.itemStats[]` 里已有的；没有的，按老师这次给的逐题分数当场算。
> 只有总分时不填逐题部分，并写明未做项目分析。
>
> ⚠️ **边界**：本单只填**题目层面的统计量**与题目怎么处理。错因归类转
> `xiaozhi-teach-math-error-analyzer`，考后统计、分层与重点关注名单转
> `xiaozhi-teach-student-analyzer`，教学调整与讲评编排转
> `xiaozhi-teach-math-lesson-planner`，家长侧输出学校班级转 `xiaozhi-teach-student-analyzer`、
> 独立教师转 `xiaozhi-teach-parent-communication`。
> 本单是**待确认草稿**：任何一段写入 `classWorkspace` 前都要老师逐条确认。

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 题目返修统计单 · [班级化名] · [测评名]
   测评类型：[诊断性/形成性/终结性]   难度比例：[6:3:1 / 7:2:1 / 8:2:0]
━━━━━━━━━━━━━━━━━━━━━━━━━━━
■ 统计来源
  · [学情分析师写好的 itemStats / 按老师这次给的逐题分数当场算 🟡]
  · 样本：[N] 人；分组方法：27%（样本 <30 人改"上下各半"并注明）

■ 要看的题（P / D）
  ┌──────┬────────┬──────┬──────┬───────────────┐
  │ 题号 │ 知识点 │ P    │ D    │ flag          │
  ├──────┼────────┼──────┼──────┼───────────────┤
  │ T[N] │ [X]    │[0.NN]│[0.NN]│ 正常/偏难/    │
  │      │        │      │      │ 偏易/区分度低 │
  │      │        │      │      │ /疑似错题     │
  └──────┴────────┴──────┴──────┴───────────────┘
  · 先复核题目本身的：[题号]（D<0 或 P 极低）

■ 返修处理
  · T[N]：[改 / 换 / 留]，理由：[题干有歧义 / 运算量过大 / 干扰项没起作用 / 题没问题]
  · 改后的题标【AI 生成，入库前请人工验算】，老师验算后才进卷

■ 相关知识点得分率（来自逐题统计）
  · [知识点]：[N]%（涉及 [题号]）

■ 本单不填，转给专门 SKILL
  · 平均分、分数段、信度、班级报告、谁需要个别跟进 → xiaozhi-teach-student-analyzer
  · 归类为哪一种错因 → xiaozhi-teach-math-error-analyzer（要看学生实际书写与步骤）
  · 重新讲什么、讲评课怎么排 → xiaozhi-teach-math-lesson-planner
  · 家长侧输出学校班级转 xiaozhi-teach-student-analyzer、独立教师转 xiaozhi-teach-parent-communication，
    由它们核对 parentSharingConsent 后决定给什么；本 SKILL 不发班级排名

■ 写回与授权提示
  · 当场算的逐题统计：该 examId 在 itemStats 里还没有条目时，老师逐条确认后才写入；
    已有条目的不另写、不替换，数字对不上就请学情分析师重算
  · 交出给下游 SKILL 前同样要老师确认
━━━━━━━━━━━━━━━━━━━━━━━━━━━
```
