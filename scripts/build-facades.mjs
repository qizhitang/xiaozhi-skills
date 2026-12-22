#!/usr/bin/env node
// M4 9+4 渐进式自包含门面套件编译器与完整性校验器
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, cpSync, rmSync, realpathSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

function parseBriefSkillInfo(skillMdPath) {
  const raw = readFileSync(skillMdPath, "utf-8");
  const lines = raw.split(/\r?\n/);
  let displayName = basename(dirname(skillMdPath));
  let version = "";
  let desc = "";
  let i = 1;
  while (i < lines.length && lines[i].trim() !== "---") {
    const l = lines[i];
    if (/^description:\s*[>|]/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && (lines[i].startsWith("  ") || !lines[i].trim()) && lines[i].trim() !== "---") {
        buf.push(lines[i].trim());
        i++;
      }
      desc = buf.join("");
      continue;
    }
    const mdm = l.match(/^  display_name:\s*(.+)$/);
    if (mdm) displayName = mdm[1].trim().replace(/^["']|["']$/g, "");
    const vm = l.match(/^  version:\s*(.+)$/);
    if (vm) version = vm[1].trim().replace(/^["']|["']$/g, "");
    const dm = l.match(/^description:\s*(.+)$/);
    if (dm && !desc) desc = dm[1].trim().replace(/^["']|["']$/g, "");
    i++;
  }
  return { displayName, version, desc };
}

function compareSemver(a, b) {
  const pa = String(a || "0.0.0").split(".").map((n) => Number(n) || 0);
  const pb = String(b || "0.0.0").split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function shouldCopySubskillAsset(srcPath) {
  const name = basename(srcPath);
  if (["examples", "evals", "node_modules", "__pycache__", ".DS_Store"].includes(name)) return false;
  if (/\.(js|mjs|cjs|py|bak)$/.test(name) || /\.test\.|\.spec\./.test(name)) return false;
  return true;
}

export function verifyAndBuildFacades({ repoRoot = root, writeOut = !checkOnly } = {}) {
  const manifestPath = join(repoRoot, "facades", "suites.manifest.json");
  if (!existsSync(manifestPath)) throw new Error("缺少 facades/suites.manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));

  const actualSkills = new Map();
  for (const side of ["student", "teacher"]) {
    const base = join(repoRoot, side);
    if (!existsSync(base)) continue;
    (function walk(d) {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (!statSync(p).isDirectory() || ["shared", "references", "schemas", "evals"].includes(n)) continue;
        if (existsSync(join(p, "SKILL.md"))) actualSkills.set(n, { side, dir: p });
        else walk(p);
      }
    })(base);
  }

  const allSuites = [...(manifest.studentSuites || []), ...(manifest.teacherSuites || [])];
  const errors = [];
  if ((manifest.studentSuites || []).length !== 9) errors.push(`studentSuites 数量应为 9`);
  if ((manifest.teacherSuites || []).length !== 4) errors.push(`teacherSuites 数量应为 4`);

  const assigned = new Map();
  for (const suite of allSuites) {
    if (!actualSkills.has(suite.entrypoint)) errors.push(`${suite.suiteId}: entrypoint "${suite.entrypoint}" 不存在`);
    for (const sk of suite.atomicSkills || []) {
      const meta = actualSkills.get(sk);
      if (!meta) errors.push(`${suite.suiteId}: 引用了不存在的原子技能 "${sk}"`);
      else if (meta.side !== suite.side) errors.push(`${suite.suiteId}: 技能 "${sk}" 端属性不一致`);
      if (assigned.has(sk)) errors.push(`原子技能 "${sk}" 重复分配`);
      assigned.set(sk, suite.suiteId);
    }
  }

  for (const [sk, meta] of actualSkills) {
    if (!assigned.has(sk)) errors.push(`原子技能 "${sk}" (${meta.side}) 未被纳入任何 9+4 门面套件`);
  }

  if (errors.length) {
    return { ok: false, errors, suiteCount: allSuites.length, atomicCount: actualSkills.size };
  }

  const generatedFiles = [];
  let bundledSubskills = 0;

  if (writeOut) {
    const outRoot = join(repoRoot, ".dist", "facades");
    rmSync(outRoot, { recursive: true, force: true });
    mkdirSync(outRoot, { recursive: true });
    const repoVer = existsSync(join(repoRoot, "VERSION")) ? readFileSync(join(repoRoot, "VERSION"), "utf-8").trim() : "3.0.0";

    for (const suite of allSuites) {
      const sDir = join(outRoot, suite.suiteId);
      const subDir = join(sDir, "subskills");
      mkdirSync(subDir, { recursive: true });

      const tableRows = [];
      // 清单里的 version 是下限：子技能升了版却没超过套件已发版本时，由 bump_version.py 写进来
      let suiteVer = suite.version && compareSemver(suite.version, repoVer) > 0 ? suite.version : repoVer;
      for (const sk of suite.atomicSkills) {
        const srcSkillDir = actualSkills.get(sk).dir;
        const dstSkillDir = join(subDir, sk);
        cpSync(srcSkillDir, dstSkillDir, { recursive: true, filter: shouldCopySubskillAsset });
        bundledSubskills++;
        const info = parseBriefSkillInfo(join(srcSkillDir, "SKILL.md"));
        if (info.version && compareSemver(info.version, suiteVer) > 0) suiteVer = info.version;
        tableRows.push(`| ${info.displayName} | \`subskills/${sk}/SKILL.md\` | ${info.desc.replace(/\|/g, "\\|")} |`);
      }

      const lines = [
        "---",
        `name: ${suite.suiteId}`,
        `description: "${suite.displayName}：${suite.summary}"`,
        "license: MIT",
        "compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub",
        "metadata:",
        `  display_name: "${suite.displayName}"`,
        `  version: "${suiteVer}"`,
        `  entrypoint: "${suite.entrypoint}"`,
        `  atomic_count: ${suite.atomicSkills.length}`,
        "---",
        "",
        `# ${suite.displayName}`,
        "",
        `> ${suite.summary}`,
        "",
        "## 一、渐进式按需路由协议（Progressive Disclosure）",
        "",
        "1. **首轮轻装上阵**：仅根据下表识别用户当前意图，按需读取对应的单个 `subskills/<skill>/SKILL.md`，严禁一次性把全部子技能载入上下文。",
        `2. **默认总控入口**：意图跨子域或尚不明确时，优先加载 \`subskills/${suite.entrypoint}/SKILL.md\`。`,
        "3. **自包含离线运行**：每个子技能已自带 `references/` 与裁剪版 `shared/` 契约副本，单装本门面包即可完整工作。",
        "",
        "## 二、内嵌原子子技能路由矩阵",
        "",
        "| 子技能名称 | 按需挂载相对路径 | 触发场景与边界摘要 |",
        "| --- | --- | --- |",
        ...tableRows,
        "",
      ];

      if (lines.length > 150) throw new Error(`门面路由文件超出 150 行上限：${suite.suiteId}`);
      const outFile = join(sDir, "SKILL.md");
      writeFileSync(outFile, lines.join("\n"), "utf-8");
      writeFileSync(
        join(sDir, "suite-manifest.json"),
        JSON.stringify({ suiteId: suite.suiteId, version: suiteVer, side: suite.side, entrypoint: suite.entrypoint, subskills: suite.atomicSkills.map((sk) => `subskills/${sk}/SKILL.md`) }, null, 2) + "\n",
        "utf-8"
      );
      generatedFiles.push(outFile);
    }
  }

  return { ok: true, errors: [], suiteCount: allSuites.length, atomicCount: actualSkills.size, bundledSubskills, generatedFiles };
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const res = verifyAndBuildFacades({ writeOut: !checkOnly });
  if (!res.ok) {
    console.error("❌ 9+4 门面套件校验失败：", res.errors);
    process.exit(1);
  }
  console.log(`✅ 9+4 门面套件${checkOnly ? "核对通过" : `自包含构建完成（已内嵌 ${res.bundledSubskills} 个 subskills 子技能包）`}：${res.suiteCount} 个门面套件 100% 无重叠覆盖全部 ${res.atomicCount} 个学生端与老师端原子技能。`);
}
