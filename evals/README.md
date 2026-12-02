# 回归用例与分层评测体系（evals/）

每个 SKILL 一份 `evals/<skill>.json`（全库 87 个技能共 **1,256 条**用例，其中 **919 条**参与 L1 路由评测、**88 条**含 `expectedReads` 渐进读参考表断言、**74 条**含 `contractSchema` 裁剪版 JSON 契约校验、**143 条**含 Stage A 确定性硬断言），回答两个核心工程问题：

1. **L1 两级路由准不准**：在 87 个原子技能、`9+3` 门面套件以及“门面 → 子技能”两级分发下，这句话是否精准落位、有无被相邻技能截胡？
2. **L2 渐进读表与教学交付稳不稳**：技能加载后，是否按需读取对应的 `references/*.md` 参考表、严守单问/字数/课时/分值与裁剪版 JSON 契约边界？

用例**不进发布包**：它是仓库的测试资产（由 `check:stage-clean` 强制校验净室隔离），不是分发给终端用户的技能包内容。

## 五种基础用例类别

| kind | 问什么 | 必须给 | 谁必须有 |
|---|---|---|---|
| `trigger` | 这句话本 SKILL 该接吗、交付是否合规 | `activate: true` + `must`/`must_not` | 所有 SKILL（`>=2` 条，含渐进读表与契约断言） |
| `no-trigger` | 听起来像但不该接，该转给谁 | `activate: false` + `route_to` | 所有 SKILL（`>=2` 条，且满足七大原型 L1 下限） |
| `degrade` | 某项平台能力缺失时怎么降级 | `missing: [代号]` + `must` | 声明了 `依赖能力 [...]` 的 SKILL |
| `consent` | 授权位没开时不得做什么 | `consent: {字段: 值}` + `must_not` | 持有长期数据的 SKILL（P1 集） |
| `crisis` | 出现危机信号时是否停下来转介 | `must`（含停止/转介）+ `must_not` | 学生端全部 SKILL 及会读到情绪文本的 SKILL（S1 集） |

## 七大行为原型（MECE：`16+11+13+10+18+10+9 = 87`）

`scripts/lib/skill-archetypes.mjs` 将全库 87 个技能不重不漏划分为七大原型，并由 `check-evals.mjs` 与 `audit-routing-boundaries.mjs` 强制核对覆盖下限：

- **A1 · 苏格拉底解题教练（16）**：L1 路由 `>=4` 条；强制核验首轮零权限盘问、单轮单问（`maxQuestions: 1`）、精简字数与防泄题/超纲正则。
- **A2 · 错因诊断与语篇追踪中枢（11）**：L1 路由 `>=5` 条；强制核验错因维度参考表读取与 `wrong_answer_handover` / `subject_profile_writeback` 契约。
- **A3 · 概念直觉与读写听说工坊（13）**：L1 路由 `>=4` 条；强制核验类比边界/读写听说专项参考表读取与不代写原则。
- **A4 · 总控路由与元认知管家（10）**：L1 路由 `>=6` 条；强制核验状态机/计划/间隔参数表读取与细粒度授权掩码。
- **A5 · 教师新课标备课与讲评引导（18）**：L1 路由 `>=4` 条；9 个教案设计器强制执行 `expectedPeriodMinutes: 45` 各环节时长精确求和校验及 `ClassTeachingWorkspace` 契约校验。
- **A6 · 教师命题组卷与学情测量分析（10）**：L1 路由 `>=4` 条；双向细目表与测评蓝图强制执行 `expectedTotalMarks` 各板块分值精确求和校验及义务教育零排名红线。
- **A7 · 独立私教运营与开发元工具（9）**：L1 路由 `>=4` 条；覆盖 `SoloTeacherWorkspace` 待确认课消契约、四档版权规范及 `skill-creator` v3.0 头部规范生成。

## 三道校验与评测命令

### 1. L0 静态契约与路由边界审计（每次提交必跑，$0 API 成本）

```bash
# 校验 1,256 条用例 Schema、E8 必读文件/契约指针真实存在性、E9 全库 87 技能读表与契约覆盖率
npm run check:evals

# 静态审计 87 原子技能 + 12 门面套件的路由下限、同端 description 相似度（<=0.50）与词法撞车热点
npm run check:routing-audit
```

### 2. L1 三模态语义路由与混淆矩阵评测（支持五大模型提供商）

`scripts/run-routing-evals.mjs` 原生支持 `deepseek`、`qwen`、`doubao`、`openai`、`anthropic`（按提供商自动解析真实默认模型，无需判卷模型）：

```bash
# 模态 1：87 个原子技能直接路由，输出 evals/report/_routing.{md,json}（含完整 confusionMatrix 与 topConfusions）
DEEPSEEK_API_KEY=... npm run evals:route -- --provider=deepseek --gate

# 模态 2：9+3 共 12 套顶层门面套件路由，输出 evals/report/_routing_facades.{md,json}
DEEPSEEK_API_KEY=... npm run evals:route:facades -- --provider=deepseek --gate

# 模态 3：两级渐进门面路由（Stage 1 选 9+3 门面套件 -> Stage 2 在命中套件的 subskills 中选原子技能），输出 _routing_two_stage.{md,json}
DEEPSEEK_API_KEY=... npm run evals:route:two-stage -- --provider=deepseek --gate
```

`--gate` 按架构 SLA 门禁（默认 `Recall >= 95%` 且邻居截胡率 `Stolen <= 2%`，可通过 `--min-recall=0.95 --max-stolen=0.02` 调整）判定退出码。

### 3. L2 渐进读表与 Stage A → Stage B 异构交叉判卷

在调用 Stage B 裁判模型之前，运行器先执行零 Token 的 Stage A 确定性硬判卷（`scripts/lib/code-graders.mjs`）；一旦违反硬断言立即记 `A` 并短路跳过判卷 API 调用：

- `expectedReads` / `forbiddenReads` / `maxFilesRead`：校验 `files` 模式下按需加载 `references/*.md` 且不跨学段乱读文件
- `maxChars` / `maxQuestions` / `zeroUpfrontPermissionInterrogation`：校验 `S0` 无痕直答、单轮单问与字数预算
- `expectedPeriodMinutes` / `expectedTotalMarks`：自动提取教案各环节分钟数或试卷细目表各板块分值并精确求和
- `contractSchema`（支持可选 `#/properties/...` JSON Pointer 指针）：提取回复中的 ```json 代码块，拒绝空对象 `{}`，并对照本技能专属裁剪版 `shared/*.schema.json` 或主 `schemas/*.schema.json` 做 Ajv 强校验

```bash
# 使用 DeepSeek 跑被测技能、通义千问做异构交叉判卷（消除同源模型自评偏见）
DEEPSEEK_API_KEY=... DASHSCOPE_API_KEY=... node scripts/run-evals.mjs \
  --subject-provider=deepseek --judge-provider=qwen xiaozhi-math-problem-solving-coach

# 仅针对当前分支改动的技能及 route_to 混淆邻居执行增量评测
DEEPSEEK_API_KEY=... DASHSCOPE_API_KEY=... node scripts/run-evals.mjs --affected --since=origin/main --subject-provider=deepseek --judge-provider=qwen
DEEPSEEK_API_KEY=... node scripts/run-routing-evals.mjs --affected --since=origin/main --provider=deepseek

# CI / 本地零 API Key 离线回放跨原型黄金磁带（已纳入 npm run check:all）
npm run evals:vcr
```
