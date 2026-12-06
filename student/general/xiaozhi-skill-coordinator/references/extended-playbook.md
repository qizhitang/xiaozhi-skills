---
tier: open
---
# xiaozhi-skill-coordinator 渐进披露扩展作战手册

> 本文件承接本技能主文档的详细子模块流程、分场景追问话术与样板卡，在命中对应场景时按需读取。
> 示例题验算：2026-12-05（无数值结论：渐进披露扩展流程与分场景话术样板）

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
  "protocolVersion": "3.0.5",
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
  "protocolVersion": "3.0.5",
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
