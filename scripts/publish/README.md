# 发布脚本（scripts/publish/）

把仓库里的 **87 个原子技能包** 与 **13 个 `9+4` 门面聚合套件** 打包并发布到两个市场（SkillHub / ClawHub），再核对线上实际版本与安全扫描结果。

**原则：脚本进仓库，凭据留在仓库外。** 本目录下任何文件都不含 token；两个市场的 CLI 各自维护凭据文件，`_common.py` 会拒绝加载位于仓库内的凭据文件。

## 文件清单

| 文件 | 作用 |
|---|---|
| `stage.py` | 将仓库形态投影并净室打包为市场形态：`metadata.*` 提升回顶层、折叠 `description` 展平、补 `slug / displayName / summary`、优先取各包自身 `metadata.version`（单技能独立 SemVer），过滤开发脚本/测试样本并执行 `assert_clean_stage` 断言；门面包里多个子技能共用且内容相同的 `shared/` 文件只在门面根 `shared/` 存一份，每个包断言不超过 SkillHub 单包 200 个文件上限；支持 `--facades`（仅打包 13 个门面套件）与 `--include-facades`（87 原子 + 13 门面共 100 个包） |
| `publish_skillhub.py` | 按各包自身目标版本号多轮发布到 SkillHub（每 24h 约 100 次配额，限流后休 30 分钟续跑；发之前先按 `publish.log` 打印本窗口已用、剩余与重置时间，全库 100 个包正好占满一个窗口）；自动比对本机记录与线上版本，**未升版的包直接跳过、零配额消耗**；发布前强制跑 `check-review-risk.mjs --strict`；支持 `--facades`、`--include-facades`、`--since <ref>`、`--only a,b`、`--dry-run` |
| `publish_clawhub.py` | 按各包自身目标版本号一轮发布到 ClawHub，断点续跑；历史大版本号条目通过 `_common.CLAWHUB_LEGACY_EPOCH_SKILLS` 显式映射并输出双版本对照日志；同样支持 `--facades`、`--include-facades`、`--since <ref>`、`--dry-run` |
| `verify_publish.py` | 查询 SkillHub 线上版本并逐一对照各包自己的 `metadata.version`（支持 `--facades` / `--include-facades`），区分已通过、审核中与 `rejected`（附具体 `contentAuditRejectLabel`），生成 `verify-report.md`；`--only` 只核对指定的包，`--wait 90` 等到都有审核结论再出报告 |
| `bisect_review.py` | 当某个包被 SkillHub 审核拒绝且只给笼统标签（如“内容含涉政内容”）时，自动复刻到你指定的测试 slug 上按“整包 → 目录组 → 中性头部 → 文件对半 → 行号对半 → 单行确认”二分定位触发句；支持断点续跑与离线 `--self-test` |
| `changed.py` | 计算自某个 Git 引用（标签或提交）以来随包内容发生实质变化的技能（忽略纯版本号行差异），`--names` 可直接拼入 `--only` |
| `bump_version.py` | 支持两种模式：① `bump_version.py --affected --since <ref> [--level patch\|minor]` **仅递增随包内容变了的技能版本**（v3.0 推荐常规迭代方式）；② `bump_version.py <旧版本> <新版本>` 全库基线同步升版 |
| `fetch_scans.py` / `compare_scans.py` | 按各包自身目标版本拉取 ClawHub（ClawScan + SkillSpector）扫描报告并对比两版翻转情况。同时拉 3 份（`--jobs`）；刚发布完用 `--wait 50` 等报告出全；仓库已经又升版时用 `--published` 按发布记录的版本拉。报告按包版本记，包升版后不会拿旧报告顶替 |
| `withdraw_clawhub.py` | 撤回指定版本区间的旧制品（默认预演，加 `--yes` 执行） |
| `python.mjs` | 跨平台 Node → Python 包装器（自动通过 `scripts/lib/python.mjs` 绕开 Windows Store 空壳 `python3`） |
| `workbuddy_market_meta.json` | 技能市场 v3 分学段·分教师角色 ASO 展示名与详情页【试试这样用】双语案例映射表（由 `stage.py` 自动投影） |

> **多平台商业分发说明**：WorkBuddy 开放平台专属的技能批次、单体专家、专家团、Buddy 应用、连接器、批量评测与活动申报构建源码及文档，已统一迁移并维护在闭源商业仓 `xiaozhi-skills-pro` 的 `platforms/workbuddy/` 与 `docs/platforms/workbuddy/`，本开源仓仅保留 L1 技能源码、SkillHub/ClawHub 通用发布脚本（`stage.py`）以及 `README.md` 著作权主体声明，避免双仓重复维护。

中间产物（打包目录、进度、日志、报告）默认写到 `~/.xiaozhi-publish/work/`（可用 `XIAOZHI_PUBLISH_WORK` 覆盖），严禁写回仓库目录。

## v3.0 版本双轨制与日常增量发版流程

v3.0 已将 **跨技能协议版本（`PROTOCOL_VERSION`，如 `3.0`）** 与 **单技能版本（`SKILL.md` 的 `metadata.version`）** 解耦：主 Schema 的 `schemaVersion` / `protocolVersion` 采用正则兼容同主版本序列，因此**修改 1–5 个技能的正文或参考资料时，只需给受影响的技能递增补丁号，无需重发全库 87 个包**：

```bash
# 1. 查看自上次发布标签（例如 v3.0.0）以来哪些技能随包内容真的变了
python scripts/publish/changed.py --since v3.0.0 --files

# 2. 仅对受影响的技能独立递增补丁版本号（例如 3.0.0 -> 3.0.1），其余未改动技能保持 3.0.0
python scripts/publish/bump_version.py --affected --since v3.0.0 --level patch

# 3. 同步共享副本、契约汇总表（里面记着各技能版本号）、技能索引并跑通全量门禁（含审核风险自检与 87+13 包净室校验）
npm run sync:shared && node scripts/bootstrap-contract-scope.mjs && npm run docs:gen && npm run check:all

# 4. 预演待发清单（无需市场凭据，验证仅列出升到 3.0.1 的包）
python scripts/publish/publish_skillhub.py --since v3.0.0 --dry-run
python scripts/publish/publish_clawhub.py --since v3.0.0 --dry-run

# 5. 正式增量发布与线上核验（两个市场均自动跳过仍为 3.0.0 且线上已就位的技能）
python scripts/publish/publish_clawhub.py --since v3.0.0
python scripts/publish/publish_skillhub.py --since v3.0.0
python scripts/publish/verify_publish.py
```

## 发布 `9+4` 门面聚合套件（`xiaozhi-suite-*`）

套件版本取三者最大：仓库基线版本、内嵌子技能的最高版本、`facades/suites.manifest.json` 里的显式 `version`（可省）。子技能升了版但没超过套件已发的版本时，套件版本不会自己动，新内容就发不出去；`bump_version.py --affected` 会给这种套件写显式 `version`，发布时带 `--since` 也会拦下漏升的套件。

面向终端用户一键安装的 13 个自包含门面套件（9 个学生端 + 4 个教师端，定义于 `facades/suites.manifest.json`）可通过 `--facades` 独立打包与上架：

```bash
python scripts/publish/publish_clawhub.py --facades --dry-run
python scripts/publish/publish_clawhub.py --facades
python scripts/publish/publish_skillhub.py --facades
python scripts/publish/verify_publish.py --facades
```

## 审核风险自检与被拒二分定位

- 发布前，`publish_skillhub.py` 与 `publish_clawhub.py` 会自动调用 `node scripts/check-review-risk.mjs --strict`：
  - 若命中 `scripts/review-risk.json` 中已查实的拒审触发句，立即报错阻断；
  - 若出现 `scripts/snapshots/review-risk-baseline.json` 已过审基线之外的新观察词行，提示人工复核；确认合规后执行 `npm run review:accept` 更新基线。
- 若线上仍遇到平台笼统拒审，可用测试 slug 自动二分定位具体触发行（先跑离线自测验证环境）：

```bash
python scripts/publish/bisect_review.py --self-test
python scripts/publish/bisect_review.py <被拒技能名> --slug <测试专用slug>
```
