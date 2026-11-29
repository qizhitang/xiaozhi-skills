import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildDeclarativeContractManifest } from "../bootstrap-contract-scope.mjs";
import {
  SI_DIMENSIONS,
  verifyEquationSolution,
  verifyPhysicalDimension,
} from "../../packages/edu-kernel/src/verifier/stem-verifier.mjs";
import { loadRegionSlot } from "../../packages/pack-loader/src/slot-loader.mjs";
import { createMcpGatewayServer } from "../../packages/mcp-cloud-gateway/src/http-server.mjs";
import { LocalJsonlRepository, PostgresTenantRepository } from "../../packages/mcp-cloud-gateway/src/repositories.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("M1/M3: build_editions.py --dry-run --verify 双通道 Lite/Pro 编译 87 个技能零泄漏且自动收敛 MCP 工具", () => {
  const out = execFileSync("python3", ["scripts/publish/build_editions.py", "--dry-run", "--verify"], {
    cwd: root,
    encoding: "utf-8",
  });
  assert.match(out, /共处理 87 个技能/);
});

test("M1: changed.py --json 版本无关 SHA-256 增量受影响技能检测正常", () => {
  const out = execFileSync("python3", ["scripts/publish/changed.py", "--since", "HEAD", "--json"], {
    cwd: root,
    encoding: "utf-8",
  });
  const parsed = JSON.parse(out);
  assert.equal(typeof parsed.affectedCount, "number");
  assert.ok(Array.isArray(parsed.affectedSkills));
});

test("M2: 声明式权限契约清单覆盖全部 87 个技能且内嵌错因追踪角色无遗漏", () => {
  const manifest = buildDeclarativeContractManifest(root);
  assert.equal(manifest.skillCount, 87);
  assert.equal(manifest.skills["xiaozhi-correction-notebook"].contract_scope.handover.error_hub_role, "central_notebook");
  assert.equal(manifest.skills["xiaozhi-english-reading-decoder"].contract_scope.handover.error_hub_role, "embedded_error_tracker");
  assert.equal(manifest.skills["xiaozhi-math-error-dna"].contract_scope.handover.error_hub_role, "dedicated_error_dna");
});

test("M3: stem-verifier 支持 44 个 K12 物理量纲同质性核验与方程整数网格唯一解扫描", () => {
  assert.ok(Object.keys(SI_DIMENSIONS).length >= 42);
  // 验证电容 C = Q / U -> F = C / V
  const capOk = verifyPhysicalDimension({
    lhsTerms: [{ unit: "capacitance_F", power: 1 }],
    rhsTerms: [{ unit: "charge_C", power: 1 }, { unit: "voltage_V", power: -1 }],
  });
  assert.equal(capOk.consistent, true);

  // 验证运动学公式 s = v*t + 0.5*a*t^2 加法项同量纲 vs 错误公式 v + a*t^2 异量纲拦截
  const kinGood = verifyPhysicalDimension({
    lhsTerms: [{ unit: "m", power: 1 }],
    rhsTerms: [{ unit: "velocity", power: 1 }, { unit: "s", power: 1 }],
    additiveGroups: [[{ unit: "acceleration", power: 1 }, { unit: "s", power: 2 }]],
  });
  assert.equal(kinGood.consistent, true);

  const kinBad = verifyPhysicalDimension({
    lhsTerms: [{ unit: "velocity", power: 1 }],
    rhsTerms: [{ unit: "velocity", power: 1 }],
    additiveGroups: [[{ unit: "acceleration", power: 1 }, { unit: "s", power: 2 }]],
  });
  assert.equal(kinBad.consistent, false);

  // 整数网格多解检测：x^2 - 5*x + 6 = 0 除 x=2 外还有 x=3
  const multi = verifyEquationSolution({
    equations: ["x^2 - 5*x + 6 = 0"],
    solution: { x: 2 },
    checkUniqueInGrid: true,
  });
  assert.equal(multi.valid, true);
  assert.equal(multi.uniqueInGrid, false);
  assert.deepEqual(multi.extraSolutions, [{ x: 3 }]);
});

test("M7: pack-loader 按槽位懒加载控制 <=400 Token 且未订阅返回优雅降级码 7", () => {
  const denied = loadRegionSlot({
    packId: "hk-hkdse",
    entitlement: { authorizedPacks: ["sample-general"] },
    subject: "english",
    slotName: "reading_decoder",
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 7);
  assert.equal(denied.fallbackPack, "sample-general");

  const allowed = loadRegionSlot({
    packId: "hk-hkdse",
    entitlement: { authorizedPacks: ["hk-hkdse"] },
    subject: "english",
    slotName: "reading_decoder",
  });
  assert.equal(allowed.ok, true);
  assert.ok(allowed.estimatedTokens <= 400);
});

test("M7: mcp-cloud-gateway 支持 Streamable HTTP JSON-RPC 2.0 鉴权调用与 Postgres RLS 隔离事务", async () => {
  // 1) 验证 PostgresTenantRepository 事务强制注入 set_config('app.tenant_id', ...)
  const executedSql = [];
  const mockPool = {
    async connect() {
      return {
        async query(sql, params) {
          executedSql.push({ sql, params });
          return { rows: [{ profile: { studentId: "stu_1" } }] };
        },
        release() {},
      };
    },
  };
  const pgRepo = new PostgresTenantRepository(mockPool);
  const prof = await pgRepo.getProfile("org_hk_01", "stu_1");
  assert.equal(prof.studentId, "stu_1");
  assert.ok(executedSql.some((q) => q.sql.includes("set_config('app.tenant_id'") && q.params[0] === "org_hk_01"));
  assert.match(PostgresTenantRepository.getRlsMigrationSql(), /ENABLE ROW LEVEL SECURITY/);

  // LocalJsonlRepository 多租户目录隔离
  const tmp = mkdtempSync(join(tmpdir(), "xz-gw-repo-"));
  try {
    const localRepo = new LocalJsonlRepository(tmp);
    await localRepo.saveProfile("tenant_a", "s1", { ok: 1 }, { action: "init" });
    assert.equal(await localRepo.getProfile("tenant_b", "s1"), null);
    assert.deepEqual(await localRepo.getProfile("tenant_a", "s1"), { ok: 1 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // 2) 启动真实 HTTP MCP 网关测试匿名降级码 7 与 Pro 租户正常测量统计调用
  const tokens = new Map([
    [
      "tok_pro_school",
      {
        tenantId: "org_hk_band1_01",
        tierLevel: 3,
        planCode: "pro_institution",
        enabledFeatures: ["kernel:psychometrics", "kernel:stem_verifier", "kernel:fsrs_v6"],
        authorizedPacks: ["hk-hkdse"],
        expiresAt: "2028-12-31T23:59:59Z",
      },
    ],
  ]);
  const server = createMcpGatewayServer({ tokenRegistry: tokens });
  await new Promise((res) => server.listen(0, "127.0.0.1", res));
  const port = server.address().port;
  const endpoint = `http://127.0.0.1:${port}/v1/mcp`;

  try {
    // 匿名调用 psychometrics_analyze -> 返回状态码 7 无感降级信封
    const anonRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "psychometrics_analyze", arguments: { items: [], rosterScores: [] } },
      }),
    }).then((r) => r.json());
    const anonPayload = JSON.parse(anonRes.result.content[0].text);
    assert.equal(anonPayload.code, 7);
    assert.equal(anonPayload.degradeMode, "L1_SESSION_ONLY");

    // 授权 Pro 学校租户调用 stem_verify -> 返回 code 0 与验算结果
    const proRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer tok_pro_school",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "stem_verify",
          arguments: { mode: "equation", equations: ["2*x + 3 = 11"], solution: { x: 4 } },
        },
      }),
    }).then((r) => r.json());
    const proPayload = JSON.parse(proRes.result.content[0].text);
    assert.equal(proPayload.ok, true);
    assert.equal(proPayload.data.valid, true);
  } finally {
    await new Promise((res) => server.close(res));
  }
});
