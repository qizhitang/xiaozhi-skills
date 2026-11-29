#!/usr/bin/env node
// M4 9+3 渐进式门面套件编译器与完整性校验器
// 用法：
//   node scripts/build-facades.mjs --check   校验 suites.manifest.json 100% 无遗漏无重复覆盖全部学生端+老师端原子技能
//   node scripts/build-facades.mjs           在 .dist/facades/ 下生成 12 个门面入口包（不污染原子层目录）
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

export function verifyAndBuildFacades({ repoRoot = root, writeOut = !checkOnly } = {}) {
  const manifestPath = join(repoRoot, "facades", "suites.manifest.json");
  if (!existsSync(manifestPath)) throw new Error("缺少 facades/suites.manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));

  // 枚举真实仓库中的全部学生端与老师端原子技能
  const actualSkills = new Map(); // skillName -> side
  for (const side of ["student", "teacher"]) {
    const base = join(repoRoot, side);
    if (!existsSync(base)) continue;
    (function walk(d) {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (!statSync(p).isDirectory() || ["shared", "references", "schemas", "evals"].includes(n)) continue;
        if (existsSync(join(p, "SKILL.md"))) actualSkills.set(n, side);
        else walk(p);
      }
    })(base);
  }

  const allSuites = [...(manifest.studentSuites || []), ...(manifest.teacherSuites || [])];
  const errors = [];
  if ((manifest.studentSuites || []).length !== 9) {
    errors.push(`studentSuites 数量应为 9，实际为 ${(manifest.studentSuites || []).length}`);
  }
  if ((manifest.teacherSuites || []).length !== 3) {
    errors.push(`teacherSuites 数量应为 3，实际为 ${(manifest.teacherSuites || []).length}`);
  }

  const assigned = new Map();
  for (const suite of allSuites) {
    if (!actualSkills.has(suite.entrypoint)) {
      errors.push(`${suite.suiteId}: entrypoint "${suite.entrypoint}" 不存在`);
    }
    for (const sk of suite.atomicSkills || []) {
      if (!actualSkills.has(sk)) {
        errors.push(`${suite.suiteId}: 引用了不存在的原子技能 "${sk}"`);
      } else if (actualSkills.get(sk) !== suite.side) {
        errors.push(`${suite.suiteId}: 技能 "${sk}" 端属性(${actualSkills.get(sk)})与套件(${suite.side})不一致`);
      }
      if (assigned.has(sk)) {
        errors.push(`原子技能 "${sk}" 同时出现在 ${assigned.get(sk)} 与 ${suite.suiteId}`);
      }
      assigned.set(sk, suite.suiteId);
    }
  }

  for (const [sk, side] of actualSkills) {
    if (!assigned.has(sk)) {
      errors.push(`原子技能 "${sk}" (${side}) 未被纳入任何 9+3 门面套件`);
    }
  }

  if (errors.length) {
    return { ok: false, errors, suiteCount: allSuites.length, atomicCount: actualSkills.size };
  }

  const generatedFiles = [];
  if (writeOut) {
    const outRoot = join(repoRoot, ".dist", "facades");
    mkdirSync(outRoot, { recursive: true });
    for (const suite of allSuites) {
      const sDir = join(outRoot, suite.suiteId);
      mkdirSync(sDir, { recursive: true });
      const lines = [
        "---",
        `name: ${suite.suiteId}`,
        `description: "${suite.displayName}：${suite.summary}"`,
        "license: MIT",
        "compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub",
        "metadata:",
        `  display_name: "${suite.displayName}"`,
        `  entrypoint: "${suite.entrypoint}"`,
        `  atomic_count: ${suite.atomicSkills.length}`,
        "---",
        "",
        `# ${suite.displayName}`,
        "",
        `> ${suite.summary}`,
        "",
        "## 渐进式二级路由表（按意图按需加载单个原子 SKILL）",
        "",
        `默认首选入口：\`${suite.entrypoint}\``,
        "",
        ...suite.atomicSkills.map((s) => `- \`${s}\``),
        "",
      ];
      const outFile = join(sDir, "SKILL.md");
      writeFileSync(outFile, lines.join("\n"), "utf-8");
      generatedFiles.push(outFile);
    }
  }

  return { ok: true, errors: [], suiteCount: allSuites.length, atomicCount: actualSkills.size, generatedFiles };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = verifyAndBuildFacades({ writeOut: !checkOnly });
  if (!res.ok) {
    console.error("❌ 9+3 门面套件校验失败：");
    for (const e of res.errors) console.error("   - " + e);
    process.exit(1);
  }
  console.log(
    `✅ 9+3 门面套件${checkOnly ? "核对通过" : "构建完成"}：${res.suiteCount} 个门面套件 100% 无重叠覆盖全部 ${res.atomicCount} 个学生端与老师端原子技能。`
  );
}
