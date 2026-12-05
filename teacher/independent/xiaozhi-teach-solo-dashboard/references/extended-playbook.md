---
tier: open
---
# xiaozhi-teach-solo-dashboard 渐进披露扩展作战手册

> 本文件承接本技能主文档的详细子模块流程、分场景追问话术与样板卡，在命中对应场景时按需读取。
> 示例题验算：2026-12-05（无数值结论：渐进披露扩展流程与分场景话术样板）

## 四、7 区块日工作台输出模板

7 区块依次为：① 今日课表 ② 课前准备清单 ③ 课后待反馈 ④ 作业与复习跟进 ⑤ 家长沟通提醒 ⑥ 课时包与续课节点 ⑦ 今日最重要的三件事。

> 📎 完整模板见 `references/daily-dashboard-block-templates.md`（7 区块逐块输出模板，含占位符，可直接套用）

---

---

## 五、完整日工作台输出示例

> 本包不带完整范例；输出时按第四节的 7 区块模板（`references/daily-dashboard-block-templates.md`）逐块填写。

---

---

## 八、本 SKILL 在独立教师包中的位置

本 SKILL 是**只读聚合层，不被其他 SKILL 依赖**。其他 7 个 SKILL 各自独立读写工作空间，不需要先经过工作台；工作台只是把它们已经写下的东西在早上拼成一张纸。没有本 SKILL，其他 SKILL 照常工作。

```text
             各 SKILL 各自读写工作空间（互不经由工作台）
   ┌───────────────┬───────────────┬────────────────┬───────────────┐
   │ student-      │ schedule-     │ lesson-log     │ homework-     │
   │ intake        │ manager       │                │ tracker       │
   │ →studentCards │ →lesson       │ →lessonLogs    │ →homework     │
   │               │  Schedule     │  coursePackage │  Followups    │
   └───────────────┴───────────────┴────────────────┴───────────────┘
   ┌───────────────┬───────────────┬────────────────────────────────┐
   │ parent-       │ renewal-      │ resource-                      │
   │ communication │ report        │ library                        │
   │ →parentComm   │ →progress     │ →resource                      │
   │  Logs         │  Evidence     │  LibraryIndex                  │
   └───────────────┴───────────────┴────────────────────────────────┘
                            │
                     （只读，单向）
                            ↓
                ┌────────────────────────┐
                │ solo-dashboard         │
                │ （本 SKILL）           │
                │  今日 7 区块 + 三件事  │
                │  不写任何字段          │
                └────────────────────────┘
```

**读不到就说读不到**：某个 SKILL 还没记录时，对应区块写"暂无记录"，并提示去哪个 SKILL 补，不猜、不用其他区块的数据填充。

---

---

## 六、风险学员标记逻辑

### 6.1 5 类风险信号

```text
风险① 缺课风险
  触发条件：lessonSchedule 中近 4 周（按 startTime）status 为 absence/cancelled 累计 ≥ 2 次
  严重度：
    2 次 = 🟡 中度
    3 次及以上 = 🔴 高度
  建议动作：调课 / 补课 / 主动沟通原因

风险② 课上练习跟不上风险
  触发条件：homeworkFollowups 中 dueDate 落在近 4 周的条目里，overdueDays ≥ 1 的 ≥ 2 条，
            或其中单条 overdueDays ≥ 7（阈值与 homework-tracker 第十节相同；更早的条目不计）
  说明：overdueDays 从 dueDate 算到做完那天，做完（已提交、已批改、已订正）后不再增加；
        还没做完的按今天算（工作台只读派生）；已减免的记 0
        （status 枚举中没有 overdue 这个值，逾期与否一律看 overdueDays，不看 status）；
        课上练习的 dueDate 是约定做完的那节课，学员带来的学校作业、考试错题不填 dueDate，不计入
  严重度：
    2 条 = 🟡 中度
    3 条及以上 = 🔴 高度
    近 4 周内单条 overdueDays ≥ 7 = 🔴 高度
  建议动作：课上把练习拆小 / 减量 / 先查卡在哪个知识点（不改成回家做）

风险③ 讲解重复风险
  触发条件：lessonLogs 按 date 倒序取最近 5 条，其中 masteryStatus 为
            "需要重讲"或"仍需巩固"≥ 3 条
  严重度：
    3 条 = 🟡 中度
    5 条 = 🔴 高度
  建议动作：重新备下一节的切入点 / 用 lesson-log 的 perTopicMastery 定位到具体知识点

风险④ 家长沟通间隔风险
  触发条件：parentCommunicationLogs 中近 14 天无 sentStatus=sent 记录
  严重度：
    14-21 天 = 🟡 中度
    > 21 天 = 🔴 高度
  建议动作：本周发一条轻触消息 / 课前预留 5 分钟当面同步
  前置：发任何家长内容前先查 consent.parentCommunicationAllowed

风险⑤ 课时耗尽风险
  触发条件：coursePackageLedger 中 remainingUnits ≤ 3，或 expiryDate 距今 ≤ 7 天
  严重度：
    3 课时 = 🟡 中度
    1-2 课时 = 🔴 高度
    0 课时 = ❌ 立即处理
  建议动作：提前一周与家长同步剩余课时事实，不催单
  注意：remainingUnits 不含 pendingConfirmations 中未确认的条目，
        若存在待确认条目，先提示"有 N 条课时待你确认"再谈风险等级
```

> **"最近 N 条"的口径**：一律按 `lessonLogs[].date` 倒序取，不按写入顺序、不按 lessonId 排序。缺 `date` 的记录不参与"最近 N 条"计算，并在输出中提示老师补齐日期。
> **顽固弱项阈值**不在本 SKILL 定义，按 `shared/vocab.md §5`；本 SKILL 只展示 homework-tracker 已判定的结果。
