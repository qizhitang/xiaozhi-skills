#!/usr/bin/env node
// 全库内容级校验（比 check-references.mjs 更进一步）。
// 用法：node scripts/check-skills.mjs [--warn-only]
// 检查项：
//  F1 frontmatter：顶层只含官方字段 + 平台字段；name==目录名；license；metadata.{display_name,version,author,category,grade_bands,tags,depends_on} 齐全合法、version==package.json
//  F2 depends_on 无环
//  F3 description 无硬命令词/营销句；正文无"自动触发/自动写入/自动推送/自动预扣/自动确认"
//  S1_MAX_SKILL_LINES 业务 SKILL.md 不超过 500 行（--strict-v3）
//  S2_CORE_IN_BODY 定位、主流程、安全与行为规则的章节不得出现在 references/extended-playbook.md（--strict-v3；口径见 scripts/lib/core-sections.mjs）
//  R1 references 非占位（≥15 行且不含"待补充"）
//  R2 references 跨文件近似重复（归一化后完全相同）
//  R3 references 里同一父级下不得有同名章节（多为一节被拆成两半）；playbook 不得写“其余内容见本文件”
//  R4 不得引用用户打不开的“商业版扩展参考”（R3/R4 见 scripts/lib/section-dups.mjs）
//  V1 废弃词表（shared/vocab.md 列出的旧枚举）
//  V2 协调器旧名称
//  P1 依赖持久记忆/提醒/档案的 SKILL 必须有技术边界引用 + 控制入口
//  P2 每个业务 SKILL 正文要有一条与实际读写相符的“数据去向”（原文见 shared/platform-conventions.md §四）；
//     不得写“无痕完成”，也不得把“没回复”当成同意归档（scripts/lib/data-flow.mjs）
//  Q1 学生端 SKILL 正文要有“每轮只问一个问题”，并在同一条里写明危机时不受此限（scripts/lib/one-question.mjs）
//  S1 每个 SKILL 的正文都要原样带着危机例外那一条（shared/crisis-exception.md“在 SKILL.md 中的写法”）；
//     只看正文，frontmatter 里 contract_scope 列的文件名不算（scripts/lib/crisis-clause.mjs）
//     （危机片段本身含“出题/熔断/家长摘要/档案”等词，做 A1/P1 词表判定时先剔除危机片段那一行）
//  G1 高中术语出现在 student/ 与 teacher/ 的 references/SKILL 中且同行无 ⚠高中/初高衔接 标注
//     豁免（shared/vocab.md §10）：标题含"初高衔接"的整节；grade_bands 含 高中 的技能，标题含 高中/高一/高二/高三、且不同时写"初中"的整节
//  G2 学生端 SKILL 必须有"使用前提"行（小学需成人在场 vocab §8 规则 4；考试进行中不帮 hint-ladder §〇）
//  T1 会出题、组卷或存放试卷的老师端 SKILL 必须有"试题保密"段落（SECURITY_BASELINE.md 4.2）
//  T2 老师端 SKILL 必须有“教学主体边界”行（SECURITY_BASELINE.md 4.3）
//  B1 历史、生物、地理技能、开卷答题教练与老师通用技能必须有“内容边界”行（SECURITY_BASELINE.md 4.4）
//  I1 老师端接口路径根字段必须存在于 schema
//  D1 docs 版本号与 package.json 一致；docs 中 SKILL 名称与目录一致
//  A1 含"示例题"的 references 必须有"示例题验算：YYYY-MM-DD"声明（警告；写给模型的指令按原句豁免，见 A1_INSTRUCTION_ONLY）
//  Z1 正文与契约不得含零宽/方向控制/BOM 等不可见字符（组合 emoji 请换单码位）——扫描器把它们当作元数据投毒信号
//  A2 验算日期不得早于文件最后一次实质提交（git；纯升版提交、对该文件只改了版本号的提交与未提交的纯版本号改动不算，
//     只动了空白与框线字符的排版改动也不算）；
//     浅克隆里核对不了提交历史，报一条错误请先 git fetch --unshallow（不逐份误报）
//  C1 合规用语：SKILL.md、references 与 schemas/ 目录下的 JSON（教师包与学生端的数据契约及示例）里不出现分班（重点班/基础班/提升班/快慢班/尖子班/火箭班/拆班）、拍照发群、周末集中排课、寒暑假专属课时包、学期包、推荐新学员、月考（SECURITY_BASELINE.md 4.2；shared/contracts/off-campus-training.md）；只拦第二十批删掉的原词复发，不是完整的合规检查；"拍照发群"的常见否定写法与写了"义务教育法""分设重点班"的行不算
//  M1 Markdown 代码围栏必须闭合；块内不得出现不短于外层、带语言标记的围栏行（新块插进了未闭合的块）
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isCoreTitle, splitByHeading } from "./lib/core-sections.mjs";
import { canonicalCrisisClause, hasCrisisClause } from "./lib/crisis-clause.mjs";
import { canonicalDataFlow, dataFlowProblems, misleadingStorageClaim } from "./lib/data-flow.mjs";
import { oneQuestionProblems } from "./lib/one-question.mjs";
import { deadEditionRef, duplicateSections, selfPointer } from "./lib/section-dups.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// A1 的已知误报：文件里的“例题”只是写给模型的指令、并没有示例题。按文件与原句豁免——只去掉这几句，
// 文件里再出现别的“示例题/例题/样板题”（比如后来加了真的示例题），A1 照常要求验算声明。
const A1_INSTRUCTION_ONLY = {
  // 提示阶梯 L5：运行时让模型现编同型不同数的例题示范，模板库里没有示例题
  "tools/xiaozhi-skill-creator/references/skill-templates-library.md": ["用同型不同数的例题示范"],
};

// ---------- git helpers（A2 用；git 不可用时降级为跳过） ----------
import { execFileSync } from "node:child_process";
let gitOk = true;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function gitDirty(file) {
  try {
    const out = execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "status", "--porcelain", "--", file], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return out.trim().length > 0;
  } catch { return false; }
}
// 一段 -U0 的 diff 是否只改了 bump_version 改的版本号（"protocolVersion"/"schemaVersion" 与 metadata 的 version）
function versionOnlyDiff(out) {
  const lines = out.split(String.fromCharCode(10));
  const h = lines.findIndex((l) => l.startsWith("@@"));   // 第一个 @@ 之前是文件头（--- a/…、+++ b/…）
  if (h < 0) return false;                                 // 没有 diff（如未跟踪的新文件）：不算纯版本号改动
  const ver = /("(?:protocolVersion|schemaVersion)":\s*"|^\s*version:\s*|schemaVersion:\s*")\d+\.\d+\.\d+/g;
  const norm = (l) => l.slice(1).replace(/\r$/, "").replace(ver, (m, p) => p + "X");
  const body = lines.slice(h);
  const minus = body.filter((l) => l[0] === "-").map(norm), plus = body.filter((l) => l[0] === "+").map(norm);
  return minus.length > 0 && minus.length === plus.length && minus.every((l, i) => l === plus[i]);
}
// 未提交的改动是否只改了版本号：是就和已提交的升版提交一样，不算实质改动（发版时先跑 check 再提交升版，带验算声明的示例 JSON 也不会报 A2）
function gitVersionOnly(file) {
  try {
    const out = execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "diff", "-U0", "HEAD", "--", file], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return versionOnlyDiff(out);
  } catch { return false; }
}
// 某次提交对这个文件是否只改了版本号：升版与别的改动合在一个提交里、标题又没写"升版"时（如 v2.11.1），按内容判断，不算实质改动
function gitCommitVersionOnly(hash, file) {
  try {
    const out = execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "show", "-U0", "--format=", hash, "--", file], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return versionOnlyDiff(out);
  } catch { return false; }
}
function gitLog(file) {
  try {
    const out = execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "log", "--format=%H|%ad|%s", "--date=short", "--", file], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return out.trim().split(String.fromCharCode(10)).filter(Boolean).map((l) => { const i = l.indexOf("|"), j = l.indexOf("|", i + 1); return { hash: l.slice(0, i), date: l.slice(i + 1, j), subject: l.slice(j + 1) }; });
  } catch { gitOk = false; return []; }
}
// 排版改动：去掉空白与框线字符后前后一样（框线表按显示宽度规整、只增减空格与横线），示例题不可能因此变错，不算实质改动
const BOX_OR_SPACE = /[\s─━═│┃║┌┐└┘├┤┬┴┼┏┓┗┛┣┫┳┻╋╔╗╚╝╠╣╦╩╬]/g;
const STRIP_TIER_FM = /^---\r?\ntier:\s*(?:open|pro|region_pack)\r?\n---\r?\n/;
const sameText = (a, b) => a !== null && b !== null && a.replace(STRIP_TIER_FM, "").replace(BOX_OR_SPACE, "") === b.replace(STRIP_TIER_FM, "").replace(BOX_OR_SPACE, "");
function gitShowFile(rev, file) {
  try {
    return execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "show", `${rev}:${relative(root, file).replaceAll(String.fromCharCode(92), "/")}`], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch { return null; }
}
const gitCosmeticOnly = (file) => sameText(gitShowFile("HEAD", file), readFileSync(file, "utf-8"));
const gitCommitCosmeticOnly = (hash, file) => sameText(gitShowFile(hash + "^", file), gitShowFile(hash, file));
// 浅克隆（git clone --depth N）里，最早那个提交没有父提交，git log 把它算成“新增了全部文件”，
// A2 会把这个日期当成每份文件的实质改动、成批误报。浅克隆时不看提交历史，只核对未提交改动，另报一条错误请先补全历史
const gitShallow = (() => {
  try {
    return execFileSync("git", ["-c", "safe.directory=" + root.replaceAll(String.fromCharCode(92), "/"), "rev-parse", "--is-shallow-repository"], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "true";
  } catch { return false; }
})();
const a2Unchecked = [];   // 浅克隆下没法核对提交历史的文件

const warnOnly = process.argv.includes("--warn-only");
const strictV3 = process.argv.includes("--strict-v3");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
const REPO_VERSION = pkg.version;
const errors = [], warnings = [];
const err = (code, file, msg) => errors.push(`[${code}] ${file}: ${msg}`);
const warn = (code, file, msg) => warnings.push(`[${code}] ${file}: ${msg}`);
const rel = (p) => relative(root, p).replace(/\\/g, "/");

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if ([".git", "node_modules", ".claude", ".stage", ".dist", ".open-export", "packages"].includes(name)) continue;
    const p = join(dir, name);
    if (rel(p) === "evals/report") continue;
    if (statSync(p).isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}
const allFiles = walk(root);
const skillFiles = allFiles.filter((f) => basename(f) === "SKILL.md");
const refFiles = allFiles.filter((f) => /[\\/]references[\\/]/.test(f) && f.endsWith(".md"));
// ---------- Z1 不可见字符 ----------
const INVISIBLE = /[\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u180E\u034F]/g;
for (const f of allFiles.filter((f) => /\.(md|json|ya?ml|txt)$/.test(f))) {
  const hits = [...readFileSync(f, "utf-8").matchAll(INVISIBLE)];
  if (!hits.length) continue;
  const cps = [...new Set(hits.map((m) => "U+" + m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0")))];
  err("Z1", rel(f), `含不可见字符 ${cps.join(" ")}（${hits.length} 处）——组合 emoji 换成单码位，正文不得有零宽字符`);
}
// ---------- M1 代码围栏闭合 ----------
// 围栏没闭合，后面的标题会落进代码块、页面整段错位；verify-examples 按正则取 ```verify 块、不看外层，CI 一直查不出来
// （2026-09-26 查出 8 份：其中 3 份（4 处）是 959c4df 把 ```verify 块插进了未闭合的代码块，另 5 份是 v2.1.0 改写时丢了闭合围栏）。
// 按 CommonMark：与起始同字符、不短于起始、且不带语言标记的围栏行才算闭合；块内出现不短于外层、带语言标记的
// ```lang 行，几乎总是新块插进了未闭合的块（想在块里展示围栏的，外层用更长的围栏，如 ````）。
// 技能目录里的 shared/ 副本由 sync-shared 从源文件生成，只查源文件。
function fenceIssues(text) {
  const issues = [];
  let open = null;
  text.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!m) return;
    const ch = m[1][0], len = m[1].length, info = m[2].trim();
    if (!open) {
      if (ch === "`" && info.includes("`")) return;   // 行内代码，不是围栏
      open = { ch, len, line: i + 1 };
      return;
    }
    if (ch === open.ch && len >= open.len && info === "") { open = null; return; }
    if (ch === open.ch && len >= open.len && info) issues.push(`第 ${i + 1} 行的 ${m[1]}${info} 开在第 ${open.line} 行未闭合的代码块里`);
  });
  if (open) issues.push(`第 ${open.line} 行开的代码块到文末都没有闭合`);
  return issues;
}
// 点目录（.github 等）与任何深度的 node_modules 不查：主工作区有 git 忽略的 schemas/node_modules，干净克隆里没有
for (const f of allFiles.filter((f) => f.endsWith(".md") && !/^(student|teacher|tools)\/.*\/shared\//.test(rel(f))
  && !/(^|\/)(\.[^/]+|node_modules)\//.test(rel(f)))) {
  for (const msg of fenceIssues(readFileSync(f, "utf-8"))) err("M1", rel(f), msg);
}


// ---------- minimal YAML frontmatter parser ----------
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0].trim() !== "---") return null;
  const fm = {}; let i = 1;
  while (i < lines.length && lines[i].trim() !== "---") {
    const m = lines[i].match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!m) { i++; continue; }
    const [, key, raw] = m; let val = raw.trim();
    if (val === ">" || val === "|" || val === ">-" || val === "|-") {
      const buf = []; i++;
      while (i < lines.length && (lines[i].startsWith("  ") || lines[i].trim() === "") && lines[i].trim() !== "---") { buf.push(lines[i].trim()); i++; }
      fm[key] = buf.join(val.startsWith(">") ? "" : "\n"); continue;
    }
    if (val === "" && key === "metadata") { // nested map（Agent Skills 官方的自定义字段容器）
      const md = {}; i++;
      while (i < lines.length && /^  \S/.test(lines[i])) {
        const mm = lines[i].match(/^  ([A-Za-z_][\w-]*):\s*(.*)$/);
        if (!mm) { i++; continue; }
        const k2 = mm[1]; const v2 = mm[2].trim();
        if (v2 === "") { const l2 = []; i++; while (i < lines.length && /^    -\s+/.test(lines[i])) { l2.push(lines[i].replace(/^\s+-\s+/, "").trim()); i++; } md[k2] = l2; continue; }
        if (v2.startsWith("{") && v2.endsWith("}")) { try { md[k2] = JSON.parse(v2); } catch { md[k2] = v2; } }
        else if (v2.startsWith("[") && v2.endsWith("]")) md[k2] = v2.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
        else md[k2] = v2.replace(/^["']|["']$/g, "");
        i++;
      }
      fm.metadata = md; continue;
    }
    if (val === "") { // block list
      const list = []; i++;
      while (i < lines.length && /^\s+-\s+/.test(lines[i])) { list.push(lines[i].replace(/^\s+-\s+/, "").trim()); i++; }
      fm[key] = list; continue;
    }
    if (val.startsWith("[") && val.endsWith("]")) fm[key] = val.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    else fm[key] = val.replace(/^["']|["']$/g, "");
    i++;
  }
  const body = lines.slice(i + 1).join("\n");
  return { fm, body };
}

const GRADE_BANDS = ["小学低段", "小学中段", "小学高段", "初中", "高中"];
const TOP_KEYS = new Set(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]);
const HARD_WORDS = /务必调用|必须激活|必须调用|凡是涉及|总是激活|始终激活/;
const MARKETING = /覆盖.{0,6}\d{2}%.{0,4}场景|十倍|100%|基于艾宾浩斯|普通AI对话基于/;
const AUTO_WORDS = /自动触发|自动写入|自动推送|自动预扣|自动确认|自动存入|静默检查|自动唤醒|自动检索|后台自动/;
const DEPRECATED_VOCAB = [
  "概念理解错误", "审题习惯问题", "策略选择错误", "计算/操作失误",
  "已攻克（待验证）", "已攻克（待巩固）", "粗心大意",
];
const OLD_COORD = /三SKILL联动协调器|五SKILL联动协调器|五SKILL协调器|三SKILL协调器|SKILL联动协调器/;
const MEMORY_WORDS = /跨会话|长期档案|长期记忆|持久记忆|档案|DNA|履历|定时提醒|主动推送|月报|周报/;
// 危机片段必须原文照抄（shared/crisis-exception.md），而原文里有“出题/熔断/家长摘要/档案”，词表判定前先剔除这一行
const stripCrisis = (s) => s.split(/\r?\n/).filter((l) => !l.includes("危机例外（最高优先级）")).join("\n");
const HS_TERMS = [
  "动量守恒", "动能定理", "正交分解", "玻意耳", "内阻", "闭合电路欧姆", "洛伦兹", "电场强度", "万有引力", "简谐", "单摆",
  "平抛", "向心力", "等比数列", "等差数列", "条件概率", "射影定理", "切割线定理", "三角函数的图像", "函数零点",
  "AWL", "学术词表", "定语从句的非限制", "虚拟语气", "倒装句（部分倒装）", "《赤壁赋》", "《将进酒》", "《登高》", "《念奴娇》", "《归园田居》", "《阿房宫赋》", "《兰亭集序》",
  "物质的量", "摩尔质量", "气体摩尔体积", "阿伏加德罗", "氧化还原反应", "离子方程式", "化学平衡", "原电池", "电解池", "盖斯定律",
  "减数分裂", "有丝分裂", "自由组合定律", "伴性遗传", "基因频率", "内环境", "表观遗传", "热力环流", "三圈环流", "地转偏向力", "锋面", "等压线",
];
// T1：会出题、组卷或存放试卷的老师端技能（SECURITY_BASELINE.md 4.2；新增同类技能时加进来）
const EXAM_SKILLS = new Set(["xiaozhi-teach-exam-designer", "xiaozhi-teach-math-exam-designer", "xiaozhi-teach-english-assessment", "xiaozhi-teach-english-listening-designer", "xiaozhi-teach-assignment-designer", "xiaozhi-teach-resource-library", "xiaozhi-teach-chemistry-notation-drill", "xiaozhi-teach-history-assessment-guide", "xiaozhi-teach-bio-geo-review-planner", "xiaozhi-teach-chinese-classical-guide", "xiaozhi-teach-chinese-reading-guide", "xiaozhi-teach-chinese-writing-guide", "xiaozhi-teach-review-planner", "xiaozhi-teach-lesson-planner", "xiaozhi-teach-student-analyzer", "xiaozhi-teach-math-lesson-planner", "xiaozhi-teach-biology-lesson-planner", "xiaozhi-teach-geography-lesson-planner", "xiaozhi-teach-chinese-lesson-planner", "xiaozhi-teach-english-lesson-planner", "xiaozhi-teach-physics-lesson-planner", "xiaozhi-teach-chemistry-lesson-planner", "xiaozhi-teach-history-lesson-planner", "xiaozhi-teach-physics-problem-guide", "xiaozhi-teach-physics-experiment-coach", "xiaozhi-teach-chemistry-lab-guide", "xiaozhi-teach-english-speaking-designer", "xiaozhi-teach-math-error-analyzer"]);
// C1 合规用语（第二十批）：技能正文、references 与 schemas/ 目录下的 JSON 里不出现（只拦本批删掉的原词复发，不是完整的合规检查）。
// 前后文排除："提升班级""加快班上""很快班里"不算分班；"也不拍照发到群里""不要求家长拍照发群""别把作业拍照发群"这类常见否定写法不算（"不会的题拍照发群"照报）；"下个月考试""下月考试""岁月考验""本月考勤"不算月考（"这次月考"照报；"9 月考入"这类数字后带空格的月份不算）。
const C1_TERMS = [/(?<![加放很赶变太较偏越])(?:快|慢)班(?![级会主长委])|(?:重点|基础|提升|尖子|火箭|快慢)班(?![级会主长委上风])|拆班/, /(?<!(?:不|别|勿|禁止|严禁|无需)(?:要求[^，。；、]{0,3}|把[^，。；、]{0,3}|需要|要|得|再|用|必|会)?)拍(?:照片?|下来|好照)(?:后|并)?(?:发|上传|传)到?(?:家长|班级|微信|QQ)?群/, /周末集中排课/, /寒暑假专属课时包/, /学期包/, /推荐新学员/, /(?<![个岁上下本当几数多\d０-９一二三四五六七八九十]|\d )月考(?![勤核察验])/];
const C1_EXEMPT = /义务教育法|分设重点班/;   // 引用或转述法条的行（"学校不得分设重点班和非重点班""不分设重点班和非重点班"）
// G1 章节豁免：标题命中即整节免标，直到出现同级或更高级标题
const HS_SECTION_ANY = /初高衔接/;               // 任何技能
const HS_SECTION_NATIVE = /高中|高一|高二|高三/;   // 仅 grade_bands 含 高中 的技能，且标题不能同时写初中标记（如“初中与高中”“九年级与高中”是混合章节）
const JUNIOR_MARK = /初中|[七八九]年级/;
const HS_OK = /⚠高中|⚠️高中|初高衔接|高中拓展|高中内容|【高中】|高中必修|高中选修|（高中）|\(高中\)|非课标|已删|不在课标/;

// S1：业务 SKILL.md 的行数上限。v3.0 起初定的是 260 行，结果是按行数把定位、主流程、行为准则也切进了 playbook；
// 现在由 S2 管“什么必须留在正文”，行数只留一个宽上限（Agent Skills 的建议值）。
const MAX_SKILL_LINES = 500;
// ---------- F1/F2/F3 frontmatter & body ----------
const skills = new Map();
for (const f of skillFiles) {
  const dir = basename(dirname(f));
  const text = readFileSync(f, "utf-8");
  const parsed = parseFrontmatter(text);
  if (!parsed) { err("F1", rel(f), "无 frontmatter"); continue; }
  const { fm, body } = parsed;
  skills.set(dir, { fm, body, file: f, text });
  if (fm.name !== dir) err("F1", rel(f), `name(${fm.name}) ≠ 目录名(${dir})`);
  // 顶层只允许 Agent Skills 官方字段 + 平台加载字段（shared/platform-conventions.md §六）；本库自有字段一律放 metadata
  for (const k of Object.keys(fm)) if (!TOP_KEYS.has(k)) err("F1", rel(f), `非官方顶层字段 ${k}，应放入 metadata`);
  const md = fm.metadata || {};
  if (!fm.metadata) err("F1", rel(f), "缺 metadata 块");
  if (!fm.license) err("F1", rel(f), "缺 license");
  for (const k of ["display_name", "version", "author", "category", "grade_bands", "tags"]) if (md[k] === undefined) err("F1", rel(f), `metadata 缺 ${k}`);
  const protoBase = existsSync(join(root, "PROTOCOL_VERSION")) ? readFileSync(join(root, "PROTOCOL_VERSION"), "utf-8").trim() : REPO_VERSION.split(".").slice(0, 2).join(".");
  if (!/^\d+\.\d+\.\d+$/.test(String(md.version || ""))) err("F1", rel(f), `metadata.version=${md.version} 不是合法 SemVer`);
  else if (!md.protocol_compat && !String(md.version).startsWith(protoBase.split(".")[0] + ".")) err("F1", rel(f), `metadata.version=${md.version} 与主协议线 ${protoBase} 不兼容`);
  if (md.depends_on !== undefined && !Array.isArray(md.depends_on)) err("F1", rel(f), "metadata.depends_on 必须是 YAML 列表");
  if (!md.grade_bands) err("F1", rel(f), "缺 metadata.grade_bands");
  else if (!Array.isArray(md.grade_bands) || md.grade_bands.some((g) => !GRADE_BANDS.includes(g))) err("F1", rel(f), `grade_bands 非法：${JSON.stringify(md.grade_bands)}`);
  const desc = fm.description || "";
  if (HARD_WORDS.test(desc)) err("F3", rel(f), "description 含硬命令词（务必调用/必须激活/凡是涉及…）");
  if (MARKETING.test(desc)) err("F3", rel(f), "description 含营销/伪精确表述");
  if (desc.length > 400) warn("F3", rel(f), `description 过长（${desc.length} 字）`);
  if (strictV3 && desc.length > 140) err("D2_COMPACT_DESC", rel(f), `v3.0 路由瘦身门禁要求 description <= 140 字，当前 ${desc.length} 字`);
  const totalSkillLines = text.split(/\r?\n/).length;
  if (strictV3 && (!md.contract_scope || typeof md.contract_scope !== "object")) err("M2_INLINE_CONTRACT", rel(f), "v3.0 契约门禁要求 SKILL.md 内联声明 metadata.contract_scope");
  if (strictV3 && text.includes("@PRO_SLOT")) err("C9_OPEN_NO_PRO_SLOT", rel(f), "L1 开源净室门禁禁止 SKILL.md 残留 @PRO_SLOT 商业槽位");
  if (strictV3 && !rel(f).startsWith("tools/") && totalSkillLines > MAX_SKILL_LINES) err("S1_MAX_SKILL_LINES", rel(f), `业务 SKILL.md 不超过 ${MAX_SKILL_LINES} 行，当前 ${totalSkillLines} 行；把样例、模板、长表下沉到 references/`);
  // S2：定位、主流程、安全与行为规则必须在正文里，不能下沉到 playbook（口径见 scripts/lib/core-sections.mjs）
  const playbook = join(dirname(f), "references", "extended-playbook.md");
  if (strictV3 && existsSync(playbook)) {
    for (const s of splitByHeading(readFileSync(playbook, "utf-8").split(/\r?\n/), 2).secs) {
      if (isCoreTitle(dir, s.title)) err("S2_CORE_IN_BODY", rel(playbook), `“${s.title}”属于定位、主流程或安全规则，必须留在 SKILL.md 正文（node scripts/restore-core-sections.mjs --write --only ${dir}）`);
    }
  }
  const autoLines = body.split("\n").filter((l) => AUTO_WORDS.test(l) && !/禁止|不得|❌|避免|不是|不做|而非|替代|不能|不会|并非|并不|不主动|边界|不自动/.test(l));
  if (autoLines.length) err("F3", rel(f), `正文含自动触发类措辞（${autoLines.length} 处），如：${autoLines[0].trim().slice(0, 60)}`);
}
// depends_on exist + cycles
const graph = new Map();
for (const [name, s] of skills) {
  const deps = Array.isArray(s.fm.metadata?.depends_on) ? s.fm.metadata.depends_on : [];
  graph.set(name, deps);
  for (const d of deps) if (!skills.has(d)) err("F1", rel(s.file), `depends_on 指向不存在的 SKILL：${d}`);
}
{
  const state = new Map(); const stack = [];
  const dfs = (n) => {
    state.set(n, 1); stack.push(n);
    for (const d of graph.get(n) || []) {
      if (!graph.has(d)) continue;
      if (state.get(d) === 1) { err("F2", n, `depends_on 成环：${[...stack.slice(stack.indexOf(d)), d].join(" → ")}`); continue; }
      if (!state.get(d)) dfs(d);
    }
    stack.pop(); state.set(n, 2);
  };
  for (const n of graph.keys()) if (!state.get(n)) dfs(n);
}

// ---------- R1/R2 references ----------
const norm = (t) => t.replace(/\s+/g, " ").replace(/[#>*`_\-|]/g, "").trim();
const seen = new Map();
for (const f of refFiles) {
  const text = readFileSync(f, "utf-8");
  if (strictV3 && !/^---\r?\ntier:\s*(?:open|pro|region_pack)\r?\n---\r?\n/.test(text)) {
    err("R3_TIER_REQUIRED", rel(f), "v3.0 商业资产分级门禁要求 references/*.md 头部声明 tier: open | pro | region_pack");
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).length;
  if (lines < 15 || /待补充/.test(text)) err("R1", rel(f), `疑似占位文件（${lines} 行${/待补充/.test(text) ? "，含“待补充”" : ""}）`);
  const key = norm(text);
  if (key.length > 400) {
    if (seen.has(key)) err("R2", rel(f), `与 ${seen.get(key)} 内容完全重复（下沉应移动而非复制）`);
    else seen.set(key, rel(f));
  }
  // A1（按原句豁免的写给模型的指令先去掉再判；文件里再出现别的“示例题/例题/样板题”，照样要声明）
  const a1Text = (A1_INSTRUCTION_ONLY[rel(f)] || []).reduce((t, phrase) => t.split(phrase).join(""), text);
  if (/示例题|例题|样板题/.test(a1Text) && /^\s*(\d+[.、)]|例\s*\d|题目[:：])/m.test(text) && !/示例题验算[:：]\s*\d{4}-\d{2}-\d{2}/.test(text)) warn("A1", rel(f), "含示例题但无“示例题验算：YYYY-MM-DD”声明（shared/ai-item-check.md §3）");
  // A2：验算日期不得早于文件最后一次实质提交（纯升版提交、未提交的纯版本号改动不算）——否则"验算日期"只是装饰
  const decl = text.match(/示例题验算[:：]\s*(\d{4}-\d{2}-\d{2})/);
  if (decl && gitOk) {
    if (gitShallow) a2Unchecked.push(rel(f));
    const later = gitShallow ? [] : gitLog(f).filter((l) => l.date > decl[1] && !/升版|版本号|全库升版|bump/i.test(l.subject) && !gitCommitVersionOnly(l.hash, f) && !gitCommitCosmeticOnly(l.hash, f));
    if (later.length) err("A2", rel(f), `示例题验算声明为 ${decl[1]}，但此后有 ${later.length} 次实质改动（最近 ${later[0].date}），请逐题重新验算并更新日期`);
    else if (gitDirty(f) && decl[1] < today() && !gitVersionOnly(f) && !gitCosmeticOnly(f)) err("A2", rel(f), `示例题验算声明为 ${decl[1]}，但文件有未提交改动，请验算后把日期更新为今天`);
  }
}
if (a2Unchecked.length) err("A2", "（浅克隆）", `当前仓库是浅克隆，提交历史不完整，${a2Unchecked.length} 份带“示例题验算”声明的文件只核对了未提交改动，没法核对提交历史（浅克隆最早的提交会被误当成每份文件的实质改动）。先运行 git fetch --unshallow 再跑校验`);

// ---------- V1/V2/P1/S1/G1 content scans ----------
const contentFiles = [...skillFiles, ...refFiles];
const DATA_FLOW = canonicalDataFlow(readFileSync(join(root, "shared", "platform-conventions.md"), "utf-8"));
const CRISIS_CLAUSE = canonicalCrisisClause(readFileSync(join(root, "shared", "crisis-exception.md"), "utf-8"));
for (const f of contentFiles) {
  const text = readFileSync(f, "utf-8");
  const lines = text.split(/\r?\n/);
  const isSkill = basename(f) === "SKILL.md";
  const isShared = rel(f).startsWith("shared/");
  if (isShared) continue;
  for (const w of DEPRECATED_VOCAB) {
    const idx = lines.findIndex((l) => l.includes(w) && !/废弃|已废弃|旧词|映射|→|禁止|不使用|原“|原"/.test(l));
    if (idx >= 0) err("V1", rel(f) + ":" + (idx + 1), `使用废弃词表“${w}”（见 shared/vocab.md）`);
  }
  for (const re of C1_TERMS) { const ix = lines.findIndex((l) => re.test(l) && !C1_EXEMPT.test(l)); if (ix >= 0) err("C1", rel(f) + ":" + (ix + 1), `合规用语“${lines[ix].match(re)[0]}”：分班、拍照发群、周末与寒暑假排课、学期包与推荐返利、月考都不写进技能（SECURITY_BASELINE.md 4.2，shared/contracts/off-campus-training.md）`); }
  if (!isSkill) for (const d of duplicateSections(text)) err("R3", rel(f), `“${d.title}”在同一级出现 ${d.lines.length} 次（第 ${d.lines.join("、")} 行），合并成一节`);
  if (basename(f) === "extended-playbook.md" && selfPointer(text)) err("R3", rel(f) + ":" + selfPointer(text), "“其余内容见 extended-playbook.md”指向自己，删掉");
  if (deadEditionRef(text)) err("R4", rel(f) + ":" + deadEditionRef(text), "引用了用户打不开的“商业版扩展参考”，删掉或换成随包资料");
  const claim = misleadingStorageClaim(text);
  if (claim) err("P2", rel(f) + ":" + claim.line, `数据留存说法与实际不符（“${claim.text}”）：会写记录的技能不得写“无痕完成”，没回复也不等于同意归档`);
  const ci = lines.findIndex((l) => OLD_COORD.test(l));
  if (ci >= 0) err("V2", rel(f) + ":" + (ci + 1), "协调器旧名称，应为“学习系统协调器”");
  // G1 章节豁免：所属技能 grade_bands 含 高中 时，高中章节整体免标；否则只有“初高衔接”章节免标
  const parts = rel(f).split("/"), ri = parts.lastIndexOf("references");
  const owner = skills.get(isSkill ? basename(dirname(f)) : ri > 0 ? parts[ri - 1] : "");
  const native = !!owner && (owner.fm.metadata?.grade_bands || []).includes("高中");
  const exemptHeading = (t) => HS_SECTION_ANY.test(t) || (native && HS_SECTION_NATIVE.test(t) && !JUNIOR_MARK.test(t));
  const secStack = []; let inFence = false;
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
    const h = !inFence && l.match(/^(#{1,6})\s+(.*)$/);
    if (h) { while (secStack.length && secStack[secStack.length - 1].level >= h[1].length) secStack.pop(); secStack.push({ level: h[1].length, exempt: exemptHeading(h[2]) }); }
    if (secStack.some((s) => s.exempt)) return;
    for (const t of HS_TERMS) if (l.includes(t) && !HS_OK.test(l)) { err("G1", rel(f) + ":" + (i + 1), `高中/超纲术语“${t}”未标注 ⚠高中`); break; }
    if (/(?<![引指领教辅向传半倒诱疏])导数/.test(l) && !HS_OK.test(l)) err("G1", rel(f) + ":" + (i + 1), "高中/超纲术语“导数”未标注 ⚠高中");
  });
  if (isSkill) {
    const plain = stripCrisis(text);
    const needsMemory = MEMORY_WORDS.test(plain);
    if (needsMemory) {
      if (!/shared\/platform-conventions\.md/.test(text)) err("P1", rel(f), "依赖持久记忆/提醒/档案，但未引用 shared/platform-conventions.md");
      if (!/查看我的/.test(text) || !/删除我的/.test(text)) err("P1", rel(f), "缺控制入口（查看我的… / 删除我的…）");
    }
    if (!rel(f).startsWith("tools/")) for (const p of dataFlowProblems(text, rel(f).split("/")[0], DATA_FLOW)) err("P2", rel(f), p);
    if (rel(f).startsWith("student/")) for (const p of oneQuestionProblems(text)) err("Q1", rel(f), p);
    if (!hasCrisisClause(text, CRISIS_CLAUSE)) err("S1", rel(f), "正文缺危机例外那一条，或改写过：从 shared/crisis-exception.md“在 SKILL.md 中的写法”原样复制——危机信号不挑场景");
    if (/出题|生成.{0,4}题|同类题|变式题|纯净版/.test(plain) && !/shared\/ai-item-check\.md/.test(text)) err("A1", rel(f), "会生成题目，但未引用 shared/ai-item-check.md");
    if (/不给答案|不给完整|永远不.{0,8}(?:答案|讲解|解题|讲题)|绝不.{0,6}答案|不直接给/.test(text) && !/shared\/hint-ladder\.md/.test(text)) err("H1", rel(f), "含“不给答案”类铁律，但未引用 shared/hint-ladder.md（提示阶梯与出口）");
    if (rel(f).startsWith("student/") && !(/shared\/vocab\.md §8 规则 4/.test(text) && /shared\/hint-ladder\.md §〇/.test(text))) err("G2", rel(f), "学生端 SKILL 缺“使用前提”行：须引用 shared/vocab.md §8 规则 4（小学需成人在场）与 shared/hint-ladder.md §〇（考试进行中不帮）");
    if (EXAM_SKILLS.has(basename(dirname(f))) && !/试题保密/.test(text)) err("T1", rel(f), "会接触试题的老师端 SKILL 缺“试题保密”段落（启用前的统考试题不得输入，见 SECURITY_BASELINE.md 4.2）");
    if (rel(f).startsWith("teacher/") && !/教学主体边界/.test(text)) err("T2", rel(f), "老师端 SKILL 缺“教学主体边界”行：AI 不作替代性教学主体、不直接回答学生、不直接评价学生（教育部 2025 生成式 AI 使用指南；SECURITY_BASELINE.md 4.3）");
    if ((/^(student|teacher)\/(history|biology|geography)\//.test(rel(f)) || basename(dirname(f)) === "xiaozhi-openbook-coach" || rel(f).startsWith("teacher/general/")) && !/^> 内容边界：/m.test(text)) err("B1", rel(f), "历史、生物、地理技能、开卷答题教练与老师通用技能缺“内容边界”行：历史评价以课标与教材为准、不替学生给观点；开卷只教方法、不产出道法观点；生物不做诊断与用药建议；地图以教材与标准地图为准；老师通用技能对道德与法治、思想政治只给工具层（SECURITY_BASELINE.md 4.4）");
  }
}

// ---------- C1 数据契约 schema 与示例（schemas/ 目录下的 JSON，含教师包一级的 teacher/general/schemas/、teacher/independent/schemas/；随包副本在 shared/ 下，不查） ----------
for (const sp of allFiles.filter((f) => /[\\/]schemas[\\/].*\.json$/.test(f)).map(rel).filter((p) => !/(^|\/)shared\//.test(p))) {
  const sl = readFileSync(join(root, sp), "utf-8").split(/\r?\n/);
  for (const re of C1_TERMS) { const ix = sl.findIndex((l) => re.test(l) && !C1_EXEMPT.test(l)); if (ix >= 0) err("C1", sp + ":" + (ix + 1), `合规用语“${sl[ix].match(re)[0]}”（SECURITY_BASELINE.md 4.2）`); }
}

// ---------- I1 teacher interface paths ----------
const schemaRoots = new Set();
for (const sp of ["teacher/independent/schemas/solo-teacher-workspace.schema.json", "teacher/general/schemas/class-teaching-workspace.schema.json", "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json"]) {
  const s = JSON.parse(readFileSync(join(root, sp), "utf-8"));
  for (const k of Object.keys(s.properties || {})) schemaRoots.add(k);
  for (const k of Object.keys(s.$defs || {})) schemaRoots.add(k);
}
for (const [name, s] of skills) {
  if (!name.startsWith("xiaozhi-teach-")) continue;
  const lines = s.body.split("\n");
  let inSection = false, inCode = false;
  lines.forEach((l, i) => {
    if (/^#{2,3}\s/.test(l)) inSection = /接口|契约|数据流|读写|输入输出|与.*协作|协同/.test(l);
    if (/^```/.test(l)) { inCode = !inCode; return; }
    if (!inSection) return;
    const ms = l.matchAll(/\b([a-z][A-Za-z]+)\.([A-Za-z]+)(?:\.[A-Za-z]+)*/g);
    for (const m of ms) {
      const rootKey = m[1];
      if (["e", "i", "vs", "www", "node", "npm", "schema", "shared", "ref", "refs", "workspace", "classWorkspace", "dna"].includes(rootKey)) continue;
      if (/\.(md|json|js|mjs)\b/.test(m[0])) continue;
      if (!schemaRoots.has(rootKey)) err("I1", rel(s.file) + ":" + (i + 1), `接口路径根字段“${rootKey}”不在任何 schema 中（${m[0]}）`);
    }
  });
}

// ---------- D1 docs ----------
const toolSkills = new Set(existsSync(join(root, "tools")) ? readdirSync(join(root, "tools")).filter((d) => existsSync(join(root, "tools", d, "SKILL.md"))) : []);
const facadeSuites = new Set((() => {
  const mp = join(root, "facades", "suites.manifest.json");
  if (!existsSync(mp)) return [];
  const mf = JSON.parse(readFileSync(mp, "utf-8"));
  return [...(mf.studentSuites || []), ...(mf.teacherSuites || [])].map((s) => s.suiteId).filter(Boolean);
})());
const retiredFacadeSuites = new Set(["xiaozhi-suite-subject-lesson"]);
for (const d of ["README.md", "docs/architecture.md", "docs/changelog.md", "docs/installation-guide.md"]) {
  const p = join(root, d); if (!existsSync(p)) continue;
  const text = readFileSync(p, "utf-8");
  // 只校验"当前版本"声明；schema 版本、历史版本小节、协议版本不参与
  const claimLines = text.split(String.fromCharCode(10)).filter((l) => /当前版本|Current version/i.test(l));
  const claimed = [...new Set(claimLines.flatMap((l) => [...l.matchAll(/v?(\d+\.\d+(?:\.\d+)?)/g)].map((m) => m[1])))];
  const badVers = claimed.filter((v) => v !== REPO_VERSION && v !== REPO_VERSION.split(".").slice(0, 2).join("."));
  if (badVers.length) err("D1", d, `“当前版本”声明为 ${badVers.join(", ")}，应为 ${REPO_VERSION}`);
  if (!claimLines.length && /^#\s/m.test(text) && d !== "docs/review-2026-09.md") warn("D1", d, "未声明当前版本");
  if (OLD_COORD.test(text)) err("V2", d, "协调器旧名称");
  for (const m of text.matchAll(/xiaozhi-[a-z0-9-]+/g)) if (!skills.has(m[0]) && !toolSkills.has(m[0]) && !facadeSuites.has(m[0]) && !(d === "docs/changelog.md" && retiredFacadeSuites.has(m[0])) && !/^xiaozhi-skills$/.test(m[0])) err("D1", d, `提到不存在的 SKILL：${m[0]}`);
  if (/演化观|五大物理观念/.test(text)) err("D1", d, "仍写“五大物理观念/演化观”，应为四大核心素养");
}

// ---------- report ----------
const uniq = (a) => [...new Set(a)];
const E = uniq(errors), W = uniq(warnings);
const byCode = (arr) => { const m = {}; for (const x of arr) { const c = x.slice(1, x.indexOf("]")); m[c] = (m[c] || 0) + 1; } return m; };
if (W.length) { console.log(`\n⚠️ 警告（${W.length}）：`); for (const w of W) console.log("   " + w); }
if (E.length) {
  console.error(`\n❌ 错误（${E.length}）：`); for (const e of E) console.error("   " + e);
  console.error("\n按类别：", JSON.stringify(byCode(E)));
  if (!warnOnly) process.exit(1);
}
console.log(`\n${E.length ? "⚠️ 以警告模式结束" : "✅ 内容级校验通过"}：${skills.size} 个 SKILL，${refFiles.length} 份 references。`);
