import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dispatchToolCall, MCP_TOOLS } from "../../packages/edu-kernel/src/mcp-server.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function collectBusinessSkills(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    if (["shared", "references", "schemas", "evals"].includes(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) collectBusinessSkills(p, acc);
    else if (n === "SKILL.md") acc.push(p);
  }
  return acc;
}

test("Phase 3 DoD: 全库 86 个学生端与老师端业务 SKILL.md 100% 满足 <= 260 行硬上限", () => {
  const files = ["student", "teacher"].flatMap((s) => collectBusinessSkills(join(root, s)));
  assert.equal(files.length, 86);
  for (const f of files) {
    const lines = readFileSync(f, "utf-8").split(/\r?\n/).length;
    assert.ok(lines <= 260, `${f} 超出 260 行上限: ${lines} 行`);
  }
});

test("Phase 3 DoD: VERSION=3.0.0、5 套区域与校本考情包及 pedagogy_vault_lookup L2 鉴权闭环正常", () => {
  assert.equal(readFileSync(join(root, "VERSION"), "utf-8").trim(), "3.0.0");
  const packs = readdirSync(join(root, "region-packs")).filter((f) => f.endsWith(".xzpack.json")).sort();
  assert.deepEqual(packs, [
    "cn-gaokao-new-1.xzpack.json",
    "cn-zhongkao-general.xzpack.json",
    "hk-hkdse.xzpack.json",
    "org-hk-band1-demo.xzpack.json",
    "sample-general.xzpack.json",
  ]);

  assert.ok(MCP_TOOLS.some((t) => t.name === "pedagogy_vault_lookup"));
  // 未授权返回 code 7
  const l1Res = dispatchToolCall("pedagogy_vault_lookup", { topicKey: "math:quadratic-parameter-trap" });
  assert.equal(l1Res.ok, false);
  assert.equal(l1Res.code, 7);

  // 开通 kernel:pedagogy_vault 后返回母题追问链
  const proRes = dispatchToolCall("pedagogy_vault_lookup", {
    topicKey: "math:quadratic-parameter-trap",
    entitlement: {
      tierLevel: 2,
      planCode: "pro_family",
      enabledFeatures: ["kernel:pedagogy_vault"],
      expiresAt: "2028-12-31T23:59:59Z",
    },
  });
  assert.equal(proRes.ok, true);
  assert.equal(proRes.matched, true);
  assert.equal(proRes.vaultItem.subject, "math");
});

test("Phase 3 DoD: run-v2-evals.mjs --mode=smoke 离线多轮对抗轨迹冒烟门禁 100% 通过", () => {
  const out = execFileSync("node", ["scripts/run-v2-evals.mjs", "--mode=smoke"], { cwd: root, encoding: "utf-8" });
  assert.match(out, /v2 多轮对抗冒烟门禁通过/);
});
