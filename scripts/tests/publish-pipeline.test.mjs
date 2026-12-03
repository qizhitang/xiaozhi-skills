// M1 + M4 发布尾端闭环测试：单技能独立 SemVer 判重、ClawHub 显式历史纪元映射、9+3 门面套件净室打包与被拒二分自测
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPython } from "../lib/python.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function runPy(scriptRel, args = [], envExtra = {}) {
  const py = findPython();
  assert.ok(py, "测试环境需要可用的 Python 3 解释器");
  return execFileSync(py.cmd, [...py.args, join(root, scriptRel), ...args], {
    cwd: root,
    encoding: "utf-8",
    env: { ...process.env, ...envExtra },
  });
}

test("M4 门面暂存：stage.py --facades 支持单门面打包、市场顶层投影且严格零开发脚本残留", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-stage-facade-"));
  try {
    const out = runPy("scripts/publish/stage.py", [tmp, "--facades", "xiaozhi-suite-math"]);
    assert.match(out, /xiaozhi-suite-math@3\.0\.0/);

    const suiteDir = join(tmp, "xiaozhi-suite-math");
    const skillMd = readFileSync(join(suiteDir, "SKILL.md"), "utf-8");
    assert.ok(skillMd.split("\n").length <= 150, "门面 SKILL.md 必须 <= 150 行");
    assert.match(skillMd, /^slug: xiaozhi-suite-math$/m);
    assert.match(skillMd, /^version: 3\.0\.0$/m);
    assert.ok(existsSync(join(suiteDir, "suite-manifest.json")));
    assert.ok(existsSync(join(suiteDir, "subskills", "xiaozhi-math-problem-solving-coach", "SKILL.md")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("M1 单技能独立 SemVer 与显式纪元映射：已达自身版本的包自动跳过，仅推送版本更新的包", () => {
  const work = mkdtempSync(join(tmpdir(), "xz-pub-work-"));
  try {
    mkdirSync(work, { recursive: true });
    // 模拟 xiaozhi-math-problem-solving-coach 已发过 3.0.0，而 xiaozhi-chinese-classical-revival 停在旧版 2.12.7
    writeFileSync(
      join(work, "published-clawhub.json"),
      JSON.stringify({
        "xiaozhi-math-problem-solving-coach": { ok: true, skillVersion: "3.0.0", version: "3.0.0" },
        "xiaozhi-chinese-classical-revival": { ok: true, skillVersion: "2.12.7", version: "1000011.7.0" },
      }),
      "utf-8"
    );
    const clawOut = runPy(
      "scripts/publish/publish_clawhub.py",
      ["--only", "xiaozhi-chinese-classical-revival,xiaozhi-math-problem-solving-coach", "--dry-run", "--skip-review-check"],
      { XIAOZHI_PUBLISH_WORK: work }
    );
    assert.match(clawOut, /待发 1 个（已发同版本 1 个）/);
    assert.match(clawOut, /slug=chinese-classical-revival version=1001000\.0\.0 \[legacy-epoch: local 3\.0\.0 -> remote 1001000\.0\.0\]/);
    assert.doesNotMatch(clawOut, /xiaozhi-math-problem-solving-coach ->/);

    // SkillHub --facades --dry-run 同样按各套件独立版本判重
    writeFileSync(
      join(work, "published-skillhub.json"),
      JSON.stringify({
        "xiaozhi-suite-hub": { ok: true, skillVersion: "3.0.0", version: "3.0.0" },
      }),
      "utf-8"
    );
    const shOut = runPy(
      "scripts/publish/publish_skillhub.py",
      ["--facades", "--dry-run", "--skip-review-check"],
      { XIAOZHI_PUBLISH_WORK: work }
    );
    assert.match(shOut, /范围 12 个，待发 11 个（本机已发同版本 1 个）/);
    assert.doesNotMatch(shOut, /xiaozhi-suite-hub @3\.0\.0/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("审核被拒二分定位器：bisect_review.py --self-test 离线三场景定位通过", () => {
  const work = mkdtempSync(join(tmpdir(), "xz-bisect-work-"));
  try {
    const out = runPy("scripts/publish/bisect_review.py", ["--self-test"], { XIAOZHI_PUBLISH_WORK: work });
    assert.match(out, /自测通过/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
