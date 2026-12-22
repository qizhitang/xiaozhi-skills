# 🗺️ 安装指南

本文档给出在 WorkBuddy 中的安装方式、学生端与老师端的分阶段安装路径、按学段的适用性提示，以及打包上架的元数据建议。当前版本 **v3.0.5**。

> ⚠️ **两条原则**
> 1. SKILL 不是装得越多越好。先把 3-5 个用熟，再考虑加装。
> 2. 安装顺序必须符合依赖关系：被依赖的 SKILL 先装。各 SKILL 的 `metadata.depends_on` 已在 frontmatter 中声明，且全库无循环依赖（由 `npm run check` 校验）。

---

## 🤝 在 WorkBuddy 中安装

本库已上架 WorkBuddy 官方技能市场 **SkillHub**（[skillhub.cn](https://skillhub.cn)）。全部 SKILL 的 `compatibility` 已声明 `WorkBuddy / SkillHub / OpenClaw / ClawHub`。

WorkBuddy 的技能是可插拔模块：装好后不需要额外配置，模型依据每个 SKILL 的 `description` 自动判断是否调用，用完即走。

### 方式一 · 对话内一句话安装（最省事）

直接在 WorkBuddy 对话框里说要装什么，由内置的市场安装技能完成检索、下载与登记：

```text
安装 小智伴学 智能错题本
```

也可以只描述需求，让它替你找：

```text
帮我装一个能分析我错题原因、还能追踪反复出错知识点的技能
```

已安装过的会提示当前版本；市场上有新版时会先问你是否更新。

### 方式二 · 按 `9+4` 门面套件或市场页安装（推荐新用户）

面对全库 86 个细粒度原子技能，普通家庭与教师不必逐个挑拣。v3.0 提供了 **`9+4` 共 13 套自包含门面聚合套件**（定义于 [`facades/suites.manifest.json`](../facades/suites.manifest.json)，由 `npm run build:facades` 或 `stage.py --facades` 编译），顶层路由文件仅 `<= 150` 行，识别意图后按需读取包内 `subskills/<技能>/SKILL.md`，亦可打开 [skillhub.cn](https://skillhub.cn) 搜索"小智伴学"按套件或单技能安装。13 套门面清单见本文末《`9+4` 门面套件与打包上架规范》。

### 共享约定：每个技能包已自带

本库不是 86 个互不相干的技能，而是一套共享同一份词表与数据契约的体系。SKILL 正文里有 **717 处**引用 `shared/` 的六份共享约定（错因四维、危机例外、提示阶梯、出题自检、平台降级、学段参数）。

为了让**单技能安装也能工作**，每个 SKILL 目录下都放了一份 `shared/` 副本：

```
xiaozhi-correction-notebook/
├── SKILL.md
├── references/
└── shared/            ← 六份共享约定，随包分发
    ├── vocab.md
    ├── platform-conventions.md
    ├── crisis-exception.md
    ├── hint-ladder.md
    ├── ai-item-check.md
    └── grade-bands.md
```

这样 `shared/vocab.md` 这类路径在两种场景下都能解析：整库使用时相对仓库根，单技能安装后相对技能目录。

除这六份外，被跨技能引用的**契约与参考资料**也按需分发到引用方的 `shared/` 下（共 251 份副本，来自下表 25 份源文件）：

| 类别 | 文件 | 分发范围 |
|---|---|---|
| 数据契约 | `handover-protocol.schema.json`、`dna-profile.schema.json`、`class-teaching-workspace.schema.json`、`solo-teacher-workspace.schema.json` | 正文引用它的技能 |
| 交接示例 | `wrong-answer-handover`、`reminder-enqueue`、`deep-analysis-writeback` 三份 `.example.json` | 错题本、IM 提醒 |
| 学科错因维度表 | `english-error-dimension-table.md`、`chinese-error-dimension-table.md`、`physics-error-dimension-table.md`、`chemistry-error-dimension-table.md`、`history-error-dimension-table.md`、`biology-error-dimension-table.md`、`geography-error-dimension-table.md` | 同学科中正文引用它的技能 |
| 参考资料 | `physics-diagram-guide.md`、`ebbinghaus-schedule.md`、`cross-subject-connections.md`、`experiment-types.md`、`chinese-hs-recitation-list.md`、`biology-hs-student-activities.md`、`geography-hs-practice-activities.md`、`hs-subject-standards.md` | 引用方 |
| 跨学科约定 | `lab-safety.md`（实验安全：`safetyLevel` 三档、跨学科硬红线、化学与生物必守规范） | 正文引用它的理化生与地理技能 |
| 校外培训口径 | `off-campus-training.md`（学科类校外培训的适用范围、时间、作业、收费口径） | 独立教师 8 个技能 |
| 安全底线 | `crisis-referral-protocol.md` | **全部 87 个技能**（因为 `crisis-exception.md` 在每个包里都指向它）|

源文件留在归属技能里（实验安全约定、校外培训口径没有归属技能，源文件在仓库根 `shared/contracts/`），归属技能用自己的原件、不重复复制；除危机转介协议外，只有正文真正引用的技能才会拿到副本。单包体积平均约 150 KB，最大约 325 KB（历史材料解析题教练；地理读图教练约 301 KB、地理成因链教练约 293 KB、区域认知构建器约 292 KB）。

副本由 `npm run sync:shared` 从源生成，Markdown 副本头部有"请勿直接编辑"横幅，写明原件在哪里；JSON 契约则由声明式编译器（`scripts/lib/contract-compiler.mjs` 依据各技能 frontmatter 内联的 `metadata.contract_scope` 与 `schemas/skill-contract-manifest.json`）**确定性裁剪并写入 `x-skill-scope`**，彻底不再依赖正文散文正则猜范围。`npm run check` 会校验全部副本及 `scripts/snapshots/x-skill-scope.json` 快照一致，并清理不再引用的残留。**要改共享约定或读写范围，请改源文件或 `contract_scope` 后重新运行 `npm run sync:shared`。**

### 方式三 · 整库安装（团队协作或需要改内容时推荐）

```bash
git clone https://github.com/qizhitang/xiaozhi-skills.git ~/.workbuddy/skills/xiaozhi-skills
```

需要随项目走、团队共享时装到项目级：

```bash
git clone https://github.com/qizhitang/xiaozhi-skills.git <你的项目>/.workbuddy/skills/xiaozhi-skills
```

装好后在 WorkBuddy 里执行 `/reload-skills` 重新扫描技能目录。

> ✅ **单技能安装已完全自包含**：对全部 87 个技能做过模拟验证——把单个技能目录单独取出后，其 `SKILL.md`、`references/` 与 `shared/` 副本中的文件引用**全部可解析，零断链**，`npm run check` 的引用校验每次都会复核。整库安装仍然推荐给需要改内容或团队协作的场景，但不再是功能完整性的前提。

### 安装位置怎么选

| 位置 | 路径 | 适合 |
|---|---|---|
| 用户级 | `~/.workbuddy/skills/` | 个人使用，所有项目都能调用 |
| 项目级 | `<项目>/.workbuddy/skills/` | 教研组或团队共享，随仓库分发、可版本化 |

### 触发与指定

- **自动触发**：装好后直接说需求即可。本库每个 `description` 都写明了"处理什么"和"不处理什么、转给谁"，用于减少多个技能互相抢占。
- **手动指定**：需要点名时用 `@技能名`，例如 `@xiaozhi-correction-notebook`。
- **学科判别**：说"这道题我不会"而没讲学科时，由学习系统协调器按关键词、单位与图片特征判断转给数学、物理、化学、历史、生物还是地理（化学与物理看有没有新物质生成；历史与语文看问的是史实还是语言；生物与化学看问的是生命活动还是物质变化；地理与生物看问的是空间分布还是生物体与生态系统）；判不准会先问你一句。

### 安装顺序

WorkBuddy 不会自动解析本库 frontmatter 里的 `metadata.depends_on`，请按后文的阶段顺序自行安装。最低要求：**先装学习DNA**，它是其他 SKILL 的档案层。

### 更新与卸载

| 操作 | 市场安装 | 整库安装 |
|---|---|---|
| 更新 | 对话里说"更新 XXX 技能"，或按新版提示确认 | `git pull` 后执行 `/reload-skills` |
| 卸载 | 对话里说"卸载 XXX 技能" | 删除对应目录后执行 `/reload-skills` |
| 改内容 | 不建议就地改，改动会在更新时被覆盖 | 改仓库再 `git pull`，并跑 `npm run check` |

### 安全审查

建议安装前用 WorkBuddy 自带的技能审查工具跑一遍。本库自身的边界见 [`SECURITY_BASELINE.md`](../SECURITY_BASELINE.md)，其中授权主体、家长可见内容双门控与危机例外三条尤其需要在启用前读一遍。

本库**不设 `agent_created: true`**：这些 SKILL 由 git 维护并有 CI 校验，不希望被就地改写。需要修改请改仓库、跑校验、再拉取。

### 平台能力降级与可选 MCP 微内核扩展

本库公开交付的是完全自包含的 **L1 开放教学协议版（MIT）**：各技能在正文顶部声明依赖代号（如 `[M, T]` 表示跨会话记忆与定时提醒），在纯对话环境（如零外部工具的 WorkBuddy 会话）中会自动按 [`shared/platform-conventions.md`](../shared/platform-conventions.md) 平滑降级为会话内即时引导与摘要，绝不报错中断。若你在支持 MCP 协议的智能体宿主（OpenClaw、Claude Code 等）中使用，还可按标准 Schema 挂载 `@xiaozhi/edu-kernel` MCP 服务以解锁跨周期 FSRS-6 错题间隔调度、班级 `P/D/Cronbach α` 确定性统计与区域考情包（`region-packs/*.xzpack.json`）槽位注入。

### 装完先验证一次（对齐 `S0–S3` 无痕直答状态机）

```text
1. 直接发一道学科题              → 应首轮零身份/教材盘问（S0），直接给出单问苏格拉底启发，而非直接给最终答案
2. 说「查看我的档案」            → 应看到已记录内容与当前授权状态
3. 说「这次不要记忆」            → 本轮进入无痕模式，不写入长期档案、不发起回写
4. 说「删除我的档案」            → 应先向你确认一次再执行删除
```

第 1 条若首轮直接给出了完整答案，说明触发到的不是本库教练技能，可用 `@xiaozhi-math-problem-solving-coach` 或 `@xiaozhi-correction-notebook` 点名验证。

---

## 🤖 在 Claude Code 中安装

Claude Code 从 `~/.claude/skills/` 读取个人技能，从项目根目录的 `.claude/skills/` 读取项目技能。这里推荐安装构建后的**套件目录**，不要把整个仓库或 `facades/` 清单目录放进去。详细加载规则见 [Claude Code 技能文档](https://code.claude.com/docs/en/skills)。

在已克隆的仓库根目录运行以下命令（需要 Node.js；只构建套件，不用先安装 npm 依赖，也不会安装 MCP 服务）：

```bash
node scripts/build-facades.mjs
```

把 `.dist/facades/` 下需要的套件**整个目录**复制到技能目录，保留其中的 `SKILL.md`、`suite-manifest.json` 和 `subskills/`。例如，在 Windows PowerShell 安装到个人目录：

```powershell
$dest = Join-Path $HOME '.claude/skills'
$suites = @('xiaozhi-suite-hub', 'xiaozhi-suite-math')
foreach ($suite in $suites) {
    if (Test-Path -LiteralPath (Join-Path $dest $suite)) {
        throw "已存在 $suite，请先备份并移走旧目录，避免混用不同版本的文件。"
    }
}
New-Item -ItemType Directory -Path $dest -Force | Out-Null
foreach ($suite in $suites) {
    Copy-Item -LiteralPath (Join-Path '.dist/facades' $suite) -Destination $dest -Recurse -ErrorAction Stop
}
```

macOS / Linux 用 `mkdir -p ~/.claude/skills && cp -R .dist/facades/xiaozhi-suite-math ~/.claude/skills/`，或用文件管理器复制相同目录；需要让项目内的成员共享时，复制到该项目的 `.claude/skills/`。更新时重新构建并整目录替换选定套件，不要把新旧文件合并；卸载只移除对应套件。

**验证**：新开一个 Claude Code 会话，输入 `/xiaozhi-suite-math`，再问「初二练习：`3(x - 2) = 12`，我第一步卡住了」。应读到数学解题子技能，并先用一个问题引导，不直接给最终答案。可用 `/xiaozhi-suite-hub` 验证总台。小学场景仍须有家长或老师在场。

这一步只安装 L1 教学技能；可做会话内答疑与备课，但不会自动配置跨会话学习档案、定时提醒或 `@xiaozhi/edu-kernel`。

---

## 📐 先看学段

各 SKILL 的 `metadata.grade_bands` 字段声明了适用学段，完整参数（作息、专注时长、课时、适用性矩阵）见 [`shared/grade-bands.md`](../shared/grade-bands.md)。

| 学段 | 建议 |
|---|---|
| 小学低段（1-2 年级） | 本库暂不适用。建议由监护人或老师直接陪伴学习。 |
| 小学中段（3-4 年级） | 学习DNA 与 IM 提醒（只由监护人开启）、错题本（快速记录模式）、费曼（前两跳）、每周复盘（三问版）、时间与专注力（番茄钟入门）、兴趣探索（8 周试探版），学习系统协调器负责在它们之间转交；都要有家长或老师在场。学科 SKILL 暂不适用。 |
| 小学高段（5-6 年级） | 上述（费曼做到前三跳，时间与专注力全流程，学习DNA 与 IM 提醒要监护人同意）+ 康奈尔笔记（两栏简化版）、30 天学习计划（周计划版）、跨学科侦探周 + 语文、英语学科 SKILL 的降级版（语文的跨时空古文对话除外）；数学解题教练已支持小学高段算理与线段图模式，物理等其余学科 SKILL 从初中起适用。仍要有家长或老师在场。 |
| 初中（7-9 年级） | 全库基线学段，所有 SKILL 均适用。化学技能在学校开了化学之后用：六三制一般九年级开课，五四制八年级开课，浙江等地在综合的《科学》课里分散学。开卷答题教练在本地中考有开卷科目时用。生物、地理技能也用于初中学业水平考试（会考）的复习。 |
| 高中（10-12 年级） | 通用 SKILL 全部适用；初高衔接规划师用于中考后到高一上学期。语文、数学、物理、化学、英语学生端按高中课标编写：语文覆盖必修与选择性必修，数学覆盖必修与选择性必修，物理覆盖必修与选择性必修，化学覆盖必修与选择性必修，英语覆盖必修与选择性必修；历史、生物、地理的学生端覆盖初中与高中，高中按选科定合格考或等级考的深度，都覆盖必修与选择性必修。其余学科 SKILL 中标 `⚠高中` 的内容为衔接材料，主体仍是初中口径。 |

---

## 🎒 学生端安装路径

### 第一阶段 · 核心四件套（第 1-2 周）

```
1. 🧬 学习DNA          → 完成授权与首次建档（其他 SKILL 的档案层）
2. ❌ 智能错题本        → 发一道近期错题，体验"找根因"而非"找答案"
3. ⏰ IM智能提醒        → 在你同意后（小学中段由监护人开启，小学高段要监护人同意），把这道题加入复习队列
4. 🎓 费曼学习法        → 挑一个刚学的知识点，讲给小智听
```

**验证**：能完成一次"错题 → 费曼验证 → 进入提醒队列"的闭环。

### 第二阶段 · 复盘与协同（第 3-5 周）

```
5. 📊 每周学习复盘      → 周末生成第一份基于证据的周报
6. 📝 康奈尔笔记        → 把一页课堂笔记结构化入档（小学高段用两栏简化版，小学中段不装）
7. 🔗 学习系统协调器    → 让多个 SKILL 之间的交接走统一协议（它路由到前面所有技能，所以最后装）
```

### 第三阶段 · 自我管理（第 6-9 周）

```
8.  🗓️ 30天学习计划制定师  → 基于真实档案生成第一份计划（小学高段用周计划版，小学中段不装）
9.  ⏱️ 时间与专注力教练    → 记录第一周的时间流向
10. 🔭 跨学科侦探周        → 选第一个跨学科主题（小学高段起）
11. ☕ 兴趣成长探索计划    → 启动 8 周试探（小学中/高段）或长周期探索
```

### 第四阶段 · 学科专项（按需，不必全装）

按当前最需要的学科选一个包，装完用两周再考虑下一个。

```
语文：📚 语文素材库 → 🔍 语病追踪档案 → 🖊️ 语文写作教练 → 📖 阅读理解拆解师 → 跨时空古文对话
数学：🧬 数学错误DNA → 📐 数学解题教练 → 💡 数学概念解释器 → 📝 应用题数学建模教练 → 🎯 思维梯度训练师
英语：📖 智能词汇DNA系统 → 🎙️ 英语口语陪练 → 📝 英语语法突破教练 → 🔎 英语阅读与语篇拆解师 → 🎧 个性化英语听力训练师 → ✍️ 英语写作进化教练
物理：🧬 物理错误DNA → 🧲 物理解题教练 → 💡 物理概念直觉器 → 📐 物理建模教练 → 🔬 物理实验思维教练
化学：🧬 化学错误DNA → ⚗️ 化学解题教练 → 🔤 化学用语与方程式教练 → 💎 微观世界想象器 → 🧪 化学实验探究教练
历史：📜 历史材料解析题教练 → 🧭 时空线索构建器 → ⚖️ 历史论述题教练
生物：🧬 生物错误DNA → 🧩 遗传推理教练 → 🕸️ 生物概念网络构建器 → 📊 生物图表与材料题教练 → 🌿 生物实验探究教练
地理：🗺️ 地理读图教练 → 🌀 地理成因链教练 → 🌏 区域认知构建器
初高衔接：🌉 初高衔接规划师（中考后到高一上学期用；具体内容转各学科技能，建议先装数学、物理、化学、英语、语文、生物、地理、历史包）
开卷：🔖 开卷答题教练（本地中考有开卷科目时用；只教方法，道德与法治的题目本身本库不讲）
```

> **依赖提示**：各学科的"错误DNA"由通用错题本推送错题，因此错题本要先装。反过来，**学科包对错题本是可选的**：没装学科包时，错题本只做通用四维分类与顽固计数，功能完整。英语听力训练师依赖词汇DNA；英语写作教练依赖语法教练；化学解题教练依赖化学错误DNA；历史三个技能只依赖学习DNA，历史错题由错题本交给历史材料解析题教练；遗传推理教练依赖生物错误DNA；地理错题由错题本交给地理读图教练（持有地理错因维度表）。

---

## 🏫 老师端安装路径

### 校内班级老师

```
1. 测评设计师      2. 学情分析师      3. 教案设计器
4. 作业设计师      5. 课堂互动教练    6. 复习规划师
7. 对应学科教学 SKILL（语文 4 / 数学 3 / 英语 4 / 物理 3 / 化学 3 / 历史 2 / 生物 2 / 地理 1）
```

物理、化学的学科教学包内也有先后：先装教案设计，再装实验教学指导（实验教学指导依赖教案设计）。历史同理：先装历史教案设计，再装历史命题与答题规范指导。生地学业水平考试复习规划沿用复习规划师的排期规则，装在它后面。

顺序按各技能的 `metadata.depends_on` 排：学情分析师要读测评设计师写的双向细目表才能把题号映射到知识点，教案设计器要读学情分析师写的分层——所以测评设计师最先装，哪怕第一周你不出卷。

学情分析师需要**逐题得分**才能给出知识点热力图；只有总分时它只做分数分布。逐题数据与题号→知识点映射的格式见该 SKILL 的说明。

### 独立教师（一对一 / 小班）

> 用于有偿的学科类校外培训时，先读 README 的"适用范围（校外培训）"：独立教师包只在合法范围内使用，口径见 [`shared/contracts/off-campus-training.md`](../shared/contracts/off-campus-training.md)。

```
1. 试听与学员建档    2. 课后记录助手      3. 家长沟通助手
4. 作业跟进管家      5. 排课与课时管理    6. 阶段报告与续课助手
7. 教学资源复用库    8. 独立教师工作台
9. 老师通用教学 SKILL（按需）  10. 对应学科教学 SKILL
```

工作台只读聚合课表、课后记录、作业状态，本身不写任何数据，所以放在最后装——先有数据再有看板。

独立教师包的全部数据落在 `teacher/independent/schemas/solo-teacher-workspace.schema.json`；课时扣减、作业状态等写入一律先生成**待确认条目**，由老师确认后入账。

---

## 🧰 开发者工具

`tools/xiaozhi-skill-creator/`（🛠️ SKILL 编写工具）面向想自建 SKILL 的开发者与高中生；它不读学生档案、不发交接、不在收发方枚举内，不属于学生日常学习任务，也不在学生包内分发。

---

## 🏷️ `9+4` 门面套件与打包上架规范

v3.0 在保留全部 **86 个原子业务技能 + 1 个开发者工具** 独立打包（`stage.py`）的同时，通过 [`facades/suites.manifest.json`](../facades/suites.manifest.json) 与 `stage.py --facades` 提供 **学生端 9 套 + 老师端 4 套** 自包含渐进披露门面套件：

| 门面套件 ID | 显示名称 | 内嵌原子技能范围 | 默认总控入口 | 适用学段 |
|---|---|---|---|---|
| `xiaozhi-suite-hub` | 🎯 小智全科伴学总台（核心通用门面） | 学生端通用全部 13 个（学习DNA、错题本、IM提醒、费曼、周复盘、康奈尔笔记、协调器、30天计划、专注力、跨学科侦探、兴趣探索、初高衔接、开卷方法） | `xiaozhi-skill-coordinator` | 小学中段–高中 |
| `xiaozhi-suite-chinese` | 📖 小智语文导师套件 | 学生端语文 5 个 | `xiaozhi-chinese-reading-decoder` | 小学高段–高中 |
| `xiaozhi-suite-math` | 📐 小智数学导师套件 | 学生端数学 5 个（含小学高段算理与线段图） | `xiaozhi-math-problem-solving-coach` | 小学高段–高中 |
| `xiaozhi-suite-english` | 🔤 小智英语导师套件 | 学生端英语 6 个（含英语阅读与语篇拆解师、HKDSE 适配） | `xiaozhi-english-reading-decoder` | 小学高段–高中 |
| `xiaozhi-suite-physics` | 🧲 小智物理导师套件 | 学生端物理 5 个 | `xiaozhi-physics-problem-coach` | 初中–高中 |
| `xiaozhi-suite-chemistry` | ⚗️ 小智化学导师套件 | 学生端化学 5 个 | `xiaozhi-chemistry-problem-coach` | 初中–高中 |
| `xiaozhi-suite-biology` | 🧬 小智生物导师套件 | 学生端生物 5 个 | `xiaozhi-biology-concept-network` | 初中–高中 |
| `xiaozhi-suite-history` | 📜 小智历史导师套件 | 学生端历史 3 个 | `xiaozhi-history-source-analyzer` | 初中–高中 |
| `xiaozhi-suite-geography` | 🌍 小智地理导师套件 | 学生端地理 3 个 | `xiaozhi-geography-map-reader` | 初中–高中 |
| `xiaozhi-suite-school-teaching` | 🏫 校内教学与教研总台套件 | 老师端通用教学 6 个（测评设计、学情分析、通用教案、分层作业、课堂互动、复习规划） | `xiaozhi-teach-lesson-planner` | 小学中段–高中 |
| `xiaozhi-suite-humanities-lesson` | 📚 文科学科（语英史地）备课与教研专席套件 | 老师端文科四科教学全部 11 个（语 4 / 英 4 / 史 2 / 地 1） | `xiaozhi-teach-chinese-lesson-planner` | 小学高段–高中 |
| `xiaozhi-suite-stem-lesson` | 🔬 理科学科（数理化生）备课与教研专席套件 | 老师端理科四科教学全部 11 个（数 3 / 物 3 / 化 3 / 生 2） | `xiaozhi-teach-math-lesson-planner` | 初中–高中 |
| `xiaozhi-suite-solo-tutor` | 💼 独立教师一对一/小班工作台套件 | 独立教师日常全部 8 个（建档、排课、课后记录、作业跟进、家长沟通、续课报告、资源库、工作台） | `xiaozhi-teach-solo-dashboard` | 小学中段–高中 |

**通用元数据与独立 SemVer 发版规则**

| 字段 | 值 |
|---|---|
| 作者 | 小智伴学 |
| 版本 | v3.0.5（协议版本 `Protocol 3.0`，日常补丁支持按单技能 `metadata.version` 独立递增发版） |
| 许可证 | MIT |
| 平台 | WorkBuddy / SkillHub · OpenClaw / ClawHub |
| 分类 | 教育 > K12 学习工具 / 教师工具 |

**推荐组合**

```
轻度学生：xiaozhi-suite-hub + 1 个当前最需要的学科导师套件（如 xiaozhi-suite-math）
进阶学生：xiaozhi-suite-hub + 2 至 3 个主攻学科导师套件
校内老师：xiaozhi-suite-school-teaching + xiaozhi-suite-humanities-lesson（或 xiaozhi-suite-stem-lesson）
独立教师：xiaozhi-suite-solo-tutor + 对应文/理学科套件（按需配通用教学套件）
```

---

## ✅ 安装后自检

1. 说"查看我的档案"，确认能看到已记录的内容与授权状态。
2. 说"这次不要记忆"，确认本轮不写入长期档案。
3. 说"删除我的档案"，确认会先向你确认一次再执行。
4. 若平台不具备定时能力，确认提醒类 SKILL 会**如实告知**而不是默默失效。
