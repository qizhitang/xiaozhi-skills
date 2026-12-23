---
tier: open
---
# 正式学员档案模板

> 适用学段：小学中段 / 小学高段 / 初中 / 高中
> 配合 `xiaozhi-teach-student-intake` §十使用。字段对应 `solo-teacher-workspace.schema.json` 的 `studentCard` 与 `coursePackage`。
> 试听转为正式学员后填写；不收集的字段见 `student-basic-info-form.md`。

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━
📁 正式学员档案 · [化名]
建档日期：[YYYY-MM-DD]
━━━━━━━━━━━━━━━━━━━━━━━━━━━
■ 基本信息
  alias：[小A]        ← 不写真实姓名，也不写姓氏首字
  gradeLevel：[   ]   gradeBand：[   ]
  subjects[]：[   ]
  status：□在读 □暂停记录 □已结课 □待删除
  guardianCommunicationPreference：
    □微信文字 □微信语音 □电话 □线下面谈 □邮件 □不主动联系
    → 只记“偏好的渠道类型”，不记账号、号码、邮箱；由家长沟通助手起草时参考

■ 可上课时间（availability[]）
  → 本 SKILL 建档时代收，只记时间不记原因；写入后由排课与课时管理读取。本 SKILL 不据此排课
  ① [周   ] [  :  ]-[  :  ]
  ② [周   ] [  :  ]-[  :  ]
  单次课时长：[N] 分钟（参考 shared/grade-bands.md 三：
    线下一对一/小班常见 60 或 90 分钟；线上每课时不超过 30 分钟、课程间隔不少于 10 分钟）
  不排在学校上课时间；面向义务教育阶段学生的学科类培训：问工作日放学后的时段，周六、周日不排

■ 来源与试听
  试听日期：[YYYY-MM-DD]
  试听观察结论（2-3 句，只写事实）：[   ]
  置信度：🔴 样本不足（单次试听一律标这一档，见 shared/vocab.md §7）

■ 需求画像（goals[]）
  近期目标：[   ]
  中期目标：[   ]
  learningPreferences[]（学习方式偏好，不放时间）：[   ]

■ 学情基线（写入 progressEvidence[]，带 🔴 标签，只留作起点，不当结论）
  起点诊断：[   ]
  已掌握：[   ]
  待补强：[   ]
  primaryWeaknesses[]：先留空。弱项由作业跟进按 shared/vocab.md §5
    累计到阈值、并经老师确认后才写入，上限 5 条。

■ 课时包（coursePackageLedger[]）
  totalUnits：[N]     startDate：[YYYY-MM-DD]（可不填）     expiryDate：[YYYY-MM-DD]
  → 这一次收的课时折成标准课时超过 60（90 分钟一节算 2 课时、短于标准时长的按 1 课时；折算只用于这一步，totalUnits 照老师给的数写），或起止超过 3 个月
    （没填起始日按登记当天算）：说出折合约多少个标准课时，提示老师核对收费方式（一次收费的时间跨度不超过 3 个月，
    也不超过 60 课时，教监管函〔2021〕2 号），只提示、不拦截
  → 建档只登记总数与起止日期，不填已用、剩余课时；续费节点不在本模板——由阶段报告与续课助手按其自身规则读取台账，本 SKILL 不谈续费

■ 授权（consent）
  profileEnabled：□是 □否
  crossSkillSharing：□是 □否
  parentCommunicationAllowed：□是 □否
  emotionSharingWithParent：□是 □否
  grantedBy：□学生本人 □监护人 □学生与监护人
    （未满 14 周岁必须含监护人；14 岁以上的未成年人也要确认
      监护人知情同意后再建卡，见 shared/vocab.md §8）
  grantedAt：[YYYY-MM-DD]
  retentionUntil：[YYYY-MM-DD]
    已报名：默认结课后 6 个月
    试听未报名：试听日 + 90 天（删除窗口，见 SKILL.md §12.3）
━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

## 这张卡里没有的东西

- **风险标记**：不是字段。工作台按 `homeworkFollowups[].overdueDays`、`lessonLogs[].masteryStatus`、`coursePackageLedger[].remainingUnits` 实时算出来，算完就用，不落库。建档时不预先给学员贴风险标签。
- **联系方式与紧急联系人**：老师自己保管。
- **真实姓名、出生年月、住址、学校班级**：不收集。

## 结课与删除

每一步都要老师点头，本 SKILL 不替老师改状态、也不替老师删卡。

```text
结课时     → 先问一句「把 小A 的卡标成"已结课"吗？」，
             确认后才改 status，之后不再写入新记录
到 retentionUntil → 提示老师："小A 的档案今天到保留期，要删除吗？"
老师确认   → status 改为"待删除"，再次确认后整卡删除
老师没回应 → 保持提示，下次再问；不替老师删，也不悄悄续期
学员/家长要求提前删除 → 老师确认后随时执行，不需要理由

试听未报名的档案走同一套流程，只是期限更短：试听日 + 90 天。
```

结课、暂停、删除都是**档案动作**，只在本 SKILL 里做。`xiaozhi-teach-parent-communication` 与 `xiaozhi-teach-renewal-report` 遇到这类要求时只会转达给老师，不代改。
