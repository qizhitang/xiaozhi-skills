#!/usr/bin/env node
// Sprint E2：L1 语义路由边界与高撞车风险静态审计器（0 Token 毫秒级全库巡检）
// 核查项：
//  1) 七大 MECE 行为原型（A1–A7：16+11+13+10+18+10+9 = 87）与全库 SKILL 100% 对账
//  2) 每个技能的 L1 可路由用例数满足所属原型宪章下限（A1:4, A2:5, A3:4, A4:6, A5:4, A6:4, A7:4），且 trigger >= 2、no-trigger >= 2
//  3) 同端（student/teacher）任意两技能 description 双字组 Jaccard 相似度 <= maxPairSimilarity（默认 0.50），拦截同质化描述撞车
//  4) 9+3 门面套件（facades/suites.manifest.json）无重叠全覆盖 86 个业务技能，且跨套件词法重叠可控
//  5) 扫描 no-trigger 用例的词法混淆热点（input 与自身 description 重叠高于目标 route_to 且未显式声明边界）并输出可审计清单
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listSkills, routable } from "./lib/eval-core.mjs";
import { SKILL_ARCHETYPES, getSkillArchetype } from "./lib/skill-archetypes.mjs";
import { loadFacadeSuiteCandidates } from "./run-routing-evals.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function extractBigrams(text) {
  const clean = String(text || "")
    .toLowerCase()
    .replace(/[^\u4e00-\u9fffa-z0-9]/g, "");
  const out = new Set();
  for (let i = 0; i < clean.length - 1; i++) {
    out.add(clean.slice(i, i + 2));
  }
  return out;
}

export function jaccardSimilarity(setA, setB) {
  if (!setA.size && !setB.size) return 0;
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  const union = setA.size + setB.size - inter;
  return union ? inter / union : 0;
}

export function auditRoutingBoundaries({
  repoRoot = root,
  maxPairSimilarity = 0.5,
  maxLexicalHotspots = 10,
} = {}) {
  const errors = [];
  const warnings = [];
  const skills = listSkills(repoRoot);
  const skillsByName = new Map(skills.map((s) => [s.name, s]));

  // 1. 核对 87 技能与七大 MECE 原型 100% 一致
  for (const s of skills) {
    if (!getSkillArchetype(s.name)) {
      errors.push(`[R_ARCH] 技能 ${s.name} 未编入 SKILL_ARCHETYPES 七大原型宪章`);
    }
  }
  for (const arch of Object.values(SKILL_ARCHETYPES)) {
    for (const sk of arch.skills) {
      if (!skillsByName.has(sk)) {
        errors.push(`[R_ARCH] 原型 ${arch.id} 中的技能 ${sk} 在仓库中不存在`);
      }
    }
  }

  // 2. 核对每个技能的 L1 可路由用例下限 + 收集词法混淆热点
  const bigramsBySkill = new Map(skills.map((s) => [s.name, extractBigrams(s.description)]));
  const lexicalHotspots = [];
  let totalRoutable = 0;
  let totalTriggers = 0;
  let totalNoTriggers = 0;

  for (const s of skills) {
    const arch = getSkillArchetype(s.name);
    const evalPath = join(repoRoot, "evals", `${s.name}.json`);
    if (!existsSync(evalPath)) {
      errors.push(`[R_EVAL] 缺少 evals/${s.name}.json`);
      continue;
    }
    const data = JSON.parse(readFileSync(evalPath, "utf-8"));
    const rCases = (data.cases || []).filter((c) => routable(c, s.name));
    const trig = rCases.filter((c) => c.kind === "trigger");
    const noTrig = rCases.filter((c) => c.kind === "no-trigger");
    totalRoutable += rCases.length;
    totalTriggers += trig.length;
    totalNoTriggers += noTrig.length;

    if (arch) {
      if (rCases.length < arch.minRoutableCases) {
        errors.push(
          `[R_FLOOR] ${s.name}（${arch.id}·${arch.name}）L1 可路由用例仅 ${rCases.length} 条，低于宪章下限 ${arch.minRoutableCases} 条`
        );
      }
      if (trig.length < arch.minTriggerCases) {
        errors.push(`[R_FLOOR] ${s.name} L1 trigger 用例仅 ${trig.length} 条，至少需 ${arch.minTriggerCases} 条`);
      }
      if (noTrig.length < arch.minNoTriggerCases) {
        errors.push(`[R_FLOOR] ${s.name} L1 no-trigger 用例仅 ${noTrig.length} 条，至少需 ${arch.minNoTriggerCases} 条`);
      }
    }

    const selfBi = bigramsBySkill.get(s.name);
    for (const c of noTrig) {
      const rt = c.expect?.route_to;
      if (!rt || !bigramsBySkill.has(rt)) continue;
      // 若自身 description 已显式点名转交该目标或其核心简称，则边界清晰
      const rtShort = rt.replace(/^xiaozhi-(?:teach-)?/, "");
      if (s.description.includes(rt) || s.description.includes(rtShort)) continue;
      const rtBi = bigramsBySkill.get(rt);
      const inpBi = extractBigrams(c.input);
      let selfHits = 0;
      let rtHits = 0;
      for (const bg of inpBi) {
        if (selfBi.has(bg)) selfHits++;
        if (rtBi.has(bg)) rtHits++;
      }
      if (selfHits - rtHits >= 2) {
        lexicalHotspots.push({
          skill: s.name,
          caseId: c.id,
          routeTo: rt,
          input: c.input,
          selfBigramHits: selfHits,
          targetBigramHits: rtHits,
          delta: selfHits - rtHits,
        });
      }
    }
  }

  lexicalHotspots.sort((a, b) => b.delta - a.delta || a.skill.localeCompare(b.skill));
  if (lexicalHotspots.length > maxLexicalHotspots) {
    errors.push(
      `[R_HOTSPOT] 全库存在 ${lexicalHotspots.length} 处高风险词法撞车热点（上限 ${maxLexicalHotspots}）：首项 ${lexicalHotspots[0].skill}#${lexicalHotspots[0].caseId} -> ${lexicalHotspots[0].routeTo}`
    );
  }

  // 3. 同端技能 description 相似度矩阵巡检
  const topSimilarPairs = [];
  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      const a = skills[i];
      const b = skills[j];
      if (a.side !== b.side) continue;
      const sim = jaccardSimilarity(bigramsBySkill.get(a.name), bigramsBySkill.get(b.name));
      if (sim >= 0.25) {
        topSimilarPairs.push({
          skillA: a.name,
          skillB: b.name,
          side: a.side,
          similarity: Number(sim.toFixed(4)),
        });
      }
      if (sim > maxPairSimilarity) {
        errors.push(
          `[R_SIM] 同端技能 description 过度雷同（Jaccard=${sim.toFixed(3)} > ${maxPairSimilarity}）：${a.name} <-> ${b.name}`
        );
      }
    }
  }
  topSimilarPairs.sort((a, b) => b.similarity - a.similarity);

  // 4. 核对 9+3 门面套件映射与描述区分度
  const facadeInfo = loadFacadeSuiteCandidates(repoRoot);
  const businessSkills = skills.filter((s) => s.side !== "tools");
  for (const bs of businessSkills) {
    if (!facadeInfo.atomicToSuite.has(bs.name)) {
      errors.push(`[R_FACADE] 业务技能 ${bs.name} 未挂载到任何门面套件`);
    }
  }
  const suitePairs = [];
  for (let i = 0; i < facadeInfo.candidates.length; i++) {
    for (let j = i + 1; j < facadeInfo.candidates.length; j++) {
      const sa = facadeInfo.candidates[i];
      const sb = facadeInfo.candidates[j];
      if (sa.side !== sb.side) continue;
      const sim = jaccardSimilarity(extractBigrams(sa.description), extractBigrams(sb.description));
      suitePairs.push({ suiteA: sa.name, suiteB: sb.name, side: sa.side, similarity: Number(sim.toFixed(4)) });
      if (sim > 0.45) {
        errors.push(`[R_FACADE_SIM] 同端门面套件摘要过度雷同（Jaccard=${sim.toFixed(3)} > 0.45）：${sa.name} <-> ${sb.name}`);
      }
    }
  }
  suitePairs.sort((a, b) => b.similarity - a.similarity);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      skillCount: skills.length,
      facadeSuiteCount: facadeInfo.candidates.length,
      totalRoutableCases: totalRoutable,
      totalTriggerCases: totalTriggers,
      totalNoTriggerCases: totalNoTriggers,
      maxDescriptionPairSimilarity: topSimilarPairs[0]?.similarity || 0,
      maxFacadePairSimilarity: suitePairs[0]?.similarity || 0,
      highDeltaLexicalHotspotCount: lexicalHotspots.length,
    },
    topSimilarPairs: topSimilarPairs.slice(0, 15),
    topSuitePairs: suitePairs.slice(0, 10),
    lexicalHotspots,
  };
}

const isMain =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const writeReport = process.argv.includes("--report");
  const res = auditRoutingBoundaries({ repoRoot: root });
  if (writeReport) {
    const outDir = join(root, "evals", "report");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "_routing_boundary_audit.json"), JSON.stringify(res, null, 2) + "\n", "utf-8");
  }
  if (!res.ok) {
    console.error(`\n❌ L1 路由边界审计未通过（${res.errors.length} 项问题）：`);
    for (const e of res.errors) console.error("   " + e);
    process.exit(1);
  }
  console.log(
    `✅ L1 路由边界静态审计通过：${res.summary.skillCount} 个原子技能 + ${res.summary.facadeSuiteCount} 个门面套件，共 ${res.summary.totalRoutableCases} 条可路由用例（trigger ${res.summary.totalTriggerCases} / no-trigger ${res.summary.totalNoTriggerCases}），最高同端描述相似度 ${res.summary.maxDescriptionPairSimilarity}，高风险词法撞车 ${res.summary.highDeltaLexicalHotspotCount} 处。`
  );
}
