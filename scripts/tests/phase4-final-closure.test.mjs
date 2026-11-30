// Phase 4 收官全量验收测试（逐项锁死设计文档第 1–9 章与附录 A 全部曾未落地的尾盘条款）
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MCP_TOOLS } from "../../packages/edu-kernel/src/mcp-server.mjs";
import { verifyAndBuildFacades } from "../build-facades.mjs";
import { verifyAndBundleRegionPacks } from "../release/bundle_region_pack.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function walkSkillMds(side, acc = []) {
  const base = join(root, side);
  if (!existsSync(base)) return acc;
  for (const n of readdirSync(base)) {
    if (["shared", "references", "schemas", "evals"].includes(n)) continue;
    const p = join(base, n);
    if (statSync(p).isDirectory()) {
      const sk = join(p, "SKILL.md");
      if (existsSync(sk)) acc.push(sk);
      else walkSkillMds(join(side, n), acc);
    }
  }
  return acc;
}

function walkRefMds(side, acc = []) {
  const base = join(root, side);
  if (!existsSync(base)) return acc;
  (function rec(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) rec(p);
      else if (d.endsWith("/references") && n.endsWith(".md")) acc.push(p);
    }
  })(base);
  return acc;
}

test("Phase 4A DoD: 87 份 SKILL.md 100% 内联 contract_scope、36 份教师技能内聚 runtime、86 份业务技能含 @PRO_SLOT、372 份 references 100% 商业分级", () => {
  const studentSkills = walkSkillMds("student");
  const teacherSkills = walkSkillMds("teacher");
  const toolSkills = walkSkillMds("tools");
  assert.equal(studentSkills.length + teacherSkills.length + toolSkills.length, 87);
  assert.equal(teacherSkills.length, 36);

  for (const f of [...studentSkills, ...teacherSkills, ...toolSkills]) {
    const txt = readFileSync(f, "utf-8");
    assert.match(txt, /^  contract_scope:\s*\{/m, `${f} 缺少内联 contract_scope`);
    assert.doesNotMatch(txt.split("---")[1], /^id:\s/m, `${f} 仍残留顶层 id`);
  }
  for (const f of teacherSkills) {
    assert.match(readFileSync(f, "utf-8"), /^  runtime:\s*\{"openclaw_id":/m, `${f} 缺少内聚 metadata.runtime`);
  }
  for (const f of [...studentSkills, ...teacherSkills]) {
    assert.ok(readFileSync(f, "utf-8").includes("@PRO_SLOT:START"), `${f} 缺少 @PRO_SLOT`);
  }

  const allRefs = ["student", "teacher", "tools"].flatMap((s) => walkRefMds(s));
  assert.equal(allRefs.length, 372);
  let proOrPack = 0;
  for (const r of allRefs) {
    const head = readFileSync(r, "utf-8").slice(0, 80);
    assert.match(head, /^---\ntier:\s*(open|pro|region_pack)\n---\n/, `${r} 缺少 tier 分级头`);
    if (/tier:\s*(pro|region_pack)/.test(head)) proOrPack++;
  }
  assert.ok(proOrPack >= 24, `专有/考情分级参考文档数量异常: ${proOrPack}`);
});

test("Phase 4B DoD: 12 套自包含门面包内嵌全部 86 个 subskills 且 edu-kernel 暴露完整 14 个 MCP 算子", () => {
  assert.equal(MCP_TOOLS.length, 14);
  const res = verifyAndBuildFacades({ repoRoot: root, writeOut: true });
  assert.equal(res.ok, true);
  assert.equal(res.bundledSubskills, 86);
  assert.ok(existsSync(join(root, ".dist/facades/xiaozhi-suite-math/subskills/xiaozhi-math-problem-solving-coach/SKILL.md")));
});

test("Phase 4C DoD: 全科考情包覆盖 8 科高考/HKDSE、smoke-200 切片精准导出 200 条、12 核心技能各 >=8 条共 96 条多轮对抗轨迹且全仓版本对齐 3.0.0", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
  assert.equal(pkg.version, "3.0.0");
  assert.equal(readFileSync(join(root, "VERSION"), "utf-8").trim(), "3.0.0");
  assert.equal(readFileSync(join(root, "PROTOCOL_VERSION"), "utf-8").trim(), "3.0");

  const rpRes = verifyAndBundleRegionPacks({ repoRoot: root, writeOut: true });
  assert.equal(rpRes.ok, true, rpRes.errors.join("; "));
  const gaokao = rpRes.packs.find((p) => p.packId === "cn-gaokao-new-1");
  const hkdse = rpRes.packs.find((p) => p.packId === "hk-hkdse");
  assert.equal(gaokao.subjects.length, 8);
  assert.equal(hkdse.subjects.length, 8);
  assert.ok(existsSync(join(root, ".dist/region-packs/region-pack-index.json")));

  // 校验 12 个核心辅导技能各 >= 8 条多轮对抗轨迹（合计 >= 96 条）
  const v2Suites = JSON.parse(readFileSync(join(root, "evals/v2-multi-turn/core-adversarial-v2.json"), "utf-8"));
  assert.equal(v2Suites.length, 12);
  let totalTraj = 0;
  for (const s of v2Suites) {
    assert.ok(s.cases.length >= 8, `${s.skill} 多轮对抗轨迹不足 8 条: ${s.cases.length}`);
    totalTraj += s.cases.length;
  }
  assert.equal(totalTraj, 96);

  // 校验净室导出切分出精确 200 条公开冒烟用例
  const expOut = execFileSync("python3", ["scripts/release/export_open_edition.py", "--dry-run", "--assert-zero-pro-leak"], {
    cwd: root,
    encoding: "utf-8",
  });
  assert.match(expOut, /公开冒烟评测集 200 条/);

  // 校验云网关生产部署四件套齐全
  assert.ok(existsSync(join(root, "packages/mcp-cloud-gateway/bin/start-gateway.mjs")));
  assert.ok(existsSync(join(root, "packages/mcp-cloud-gateway/sql/001_init_tenant_rls.sql")));
  assert.ok(existsSync(join(root, "packages/mcp-cloud-gateway/Dockerfile")));
  assert.ok(existsSync(join(root, ".github/workflows/export-open-edition.yml")));
});
