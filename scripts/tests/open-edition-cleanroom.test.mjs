// 公开开源仓 (qizhitang/xiaozhi-skills) L1 净室边界与契约完整性守护测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyAndBuildFacades } from "../build-facades.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// 数量一律从清单推导，不写死：加一个技能、一份参考资料或一套门面时，这里不该跟着红。
const contractManifest = JSON.parse(readFileSync(join(root, "schemas/skill-contract-manifest.json"), "utf-8"));
const facadeManifest = JSON.parse(readFileSync(join(root, "facades/suites.manifest.json"), "utf-8"));
const EXPECTED_SKILLS = Object.keys(contractManifest.skills).length;
const EXPECTED_ATOMIC = Object.values(contractManifest.skills).filter((s) => s.track !== "tool").length;
const EXPECTED_SUITES = facadeManifest.studentSuites.length + facadeManifest.teacherSuites.length;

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
      else if (basename(d) === "references" && n.endsWith(".md")) acc.push(p);
    }
  })(base);
  return acc;
}

test("Open-Core Public Repo Guard: 零闭源内核目录、零商业考情包、零专有 tier:pro/region_pack 文档且零 @PRO_SLOT 残留", () => {
  for (const forbiddenDir of ["packages", "pedagogy-vault", "evals-pro", "evals/v2-multi-turn", "evals/personas", "scripts/release"]) {
    assert.equal(existsSync(join(root, forbiddenDir)), false, `公开仓严禁残留闭源目录: ${forbiddenDir}`);
  }

  const packs = readdirSync(join(root, "region-packs")).filter((f) => f.endsWith(".json"));
  assert.deepEqual(packs, ["sample-general.xzpack.json"], "公开仓仅允许保留 sample-general.xzpack.json 接口示例包");

  const lic = readFileSync(join(root, "LICENSE"), "utf-8");
  assert.ok(lic.startsWith("MIT License"), "公开仓根 LICENSE 必须为标准 MIT License");

  const skills = ["student", "teacher", "tools"].flatMap((s) => walkSkillMds(s));
  assert.equal(skills.length, EXPECTED_SKILLS, "仓库里的技能目录应与 schemas/skill-contract-manifest.json 一一对应");
  for (const sf of skills) {
    const txt = readFileSync(sf, "utf-8");
    assert.ok(!txt.includes("@PRO_SLOT"), `${sf} 严禁残留 @PRO_SLOT 商业槽位标记`);
    assert.match(txt, /^  contract_scope:\s*\{/m, `${sf} 必须保留内联 contract_scope`);
  }

  const refs = ["student", "teacher", "tools"].flatMap((s) => walkRefMds(s));
  assert.ok(refs.length > 0, "公开仓应保留开放参考文档");
  for (const rf of refs) {
    const head = readFileSync(rf, "utf-8").slice(0, 100);
    assert.doesNotMatch(head, /^tier:\s*(pro|region_pack)\b/m, `${rf} 严禁残留闭源专有参考文档`);
  }

  const smoke = JSON.parse(readFileSync(join(root, "evals/smoke-200/public-smoke-200.json"), "utf-8"));
  assert.equal(smoke.count, 200);
});

test("Open-Core Public Tooling: 12 套门面聚合套件自包含构建与无 .git 目录框线校验正常", () => {
  const res = verifyAndBuildFacades({ repoRoot: root, writeOut: false });
  assert.equal(res.ok, true);
  assert.equal(res.suiteCount, EXPECTED_SUITES);
  assert.equal(res.atomicCount, EXPECTED_ATOMIC);

  const gitlessTmp = mkdtempSync(join(tmpdir(), "xz-open-gitless-"));
  try {
    mkdirSync(join(gitlessTmp, "scripts"), { recursive: true });
    mkdirSync(join(gitlessTmp, "shared"), { recursive: true });
    cpSync(join(root, "scripts/align-boxes.mjs"), join(gitlessTmp, "scripts/align-boxes.mjs"));
    cpSync(join(root, "shared/grade-bands.md"), join(gitlessTmp, "shared/grade-bands.md"));
    const out = execFileSync(process.execPath, ["scripts/align-boxes.mjs", "--check"], { cwd: gitlessTmp, encoding: "utf-8" });
    assert.match(out, /框线按显示宽度对齐/);
  } finally {
    rmSync(gitlessTmp, { recursive: true, force: true });
  }
});
