// M1 + M4 发布尾端闭环测试：单技能独立 SemVer 判重、ClawHub 显式历史纪元映射、9+4 门面套件净室打包与被拒二分自测
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPython } from "../lib/python.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const repoVersion = readFileSync(join(root, "VERSION"), "utf-8").trim();
const esc = (v) => v.replace(/\./g, "\\.");

// 技能可以单独升版，所以期望的版本号从各自的 SKILL.md 读，不假定都等于仓库版本
const skillVersion = (rel) => readFileSync(join(root, rel, "SKILL.md"), "utf-8").match(/^  version:\s*(\d+\.\d+\.\d+)/m)[1];
const maxVersion = (vs) => vs.reduce((a, b) => (a.localeCompare(b, "en", { numeric: true }) >= 0 ? a : b));
const skillDirs = new Map();
(function walk(d) {
  for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
    if (!e.isDirectory() || ["shared", "references", "schemas"].includes(e.name)) continue;
    const p = `${d}/${e.name}`;
    if (existsSync(join(root, p, "SKILL.md"))) skillDirs.set(e.name, p);
    else walk(p);
  }
  if (d === "student") walk("teacher");
})("student");
const facadeManifest = JSON.parse(readFileSync(join(root, "facades", "suites.manifest.json"), "utf-8"));
// 门面版本 = 仓库版本、它内嵌子技能的最高版本、清单里的显式 version（可省）三者最大
const suiteVersion = (id) => {
  const s = [...facadeManifest.studentSuites, ...facadeManifest.teacherSuites].find((x) => x.suiteId === id);
  return maxVersion([repoVersion, ...(s.version ? [s.version] : []), ...s.atomicSkills.map((n) => skillVersion(skillDirs.get(n)))]);
};
const mathSuiteVer = suiteVersion("xiaozhi-suite-math");
const hubSuiteVer = suiteVersion("xiaozhi-suite-hub");
const mathCoachVer = skillVersion(skillDirs.get("xiaozhi-math-problem-solving-coach"));
const classicalVer = skillVersion(skillDirs.get("xiaozhi-chinese-classical-revival"));
const expectedLegacyRemoteVer = `1001000.${Number(classicalVer.split(".")[2])}.0`;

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
    assert.match(out, new RegExp(`xiaozhi-suite-math@${esc(mathSuiteVer)}`));

    const suiteDir = join(tmp, "xiaozhi-suite-math");
    const skillMd = readFileSync(join(suiteDir, "SKILL.md"), "utf-8");
    assert.ok(skillMd.split("\n").length <= 150, "门面 SKILL.md 必须 <= 150 行");
    assert.match(skillMd, /^slug: xiaozhi-suite-math$/m);
    assert.match(skillMd, new RegExp(`^version: ${esc(mathSuiteVer)}$`, "m"));
    assert.ok(existsSync(join(suiteDir, "suite-manifest.json")));
    assert.ok(existsSync(join(suiteDir, "subskills", "xiaozhi-math-problem-solving-coach", "SKILL.md")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("门面暂存：多个子技能共用的相同 shared/ 文件提到门面根只存一份，单包不超过 SkillHub 200 个文件上限", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-stage-hoist-"));
  try {
    for (const suiteId of ["xiaozhi-suite-humanities-lesson", "xiaozhi-suite-stem-lesson"]) {
      runPy("scripts/publish/stage.py", [tmp, "--facades", suiteId]);
      const suiteDir = join(tmp, suiteId);
      const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
      assert.ok(walk(suiteDir).length <= 200, `${suiteId} 门面包文件数必须 <= 200（SkillHub 单包上限）`);

      const rootShared = readdirSync(join(suiteDir, "shared"));
      assert.ok(rootShared.includes("vocab.md"), `${suiteId} 共用的 vocab.md 应只在门面根 shared/ 存一份`);
      for (const sk of readdirSync(join(suiteDir, "subskills"))) {
        const subShared = join(suiteDir, "subskills", sk, "shared");
        const own = existsSync(subShared) ? readdirSync(subShared) : [];
        assert.ok(own.includes("class-teaching-workspace.schema.json"), `${sk} 应保留自己裁剪版的 schema`);
        const clash = own.filter((n) => rootShared.includes(n));
        assert.deepEqual(clash, [], `${sk} 的 shared/ 与门面根 shared/ 不应有同名文件`);
      }
      assert.match(readFileSync(join(suiteDir, "SKILL.md"), "utf-8"), /没有就读门面根目录 `shared\/`/);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("M1 单技能独立 SemVer 与显式纪元映射：已达自身版本的包自动跳过，仅推送版本更新的包", () => {
  const work = mkdtempSync(join(tmpdir(), "xz-pub-work-"));
  try {
    mkdirSync(work, { recursive: true });
    // 模拟 xiaozhi-math-problem-solving-coach 已发过当前版本，而 xiaozhi-chinese-classical-revival 停在旧版 2.12.7
    writeFileSync(
      join(work, "published-clawhub.json"),
      JSON.stringify({
        "xiaozhi-math-problem-solving-coach": { ok: true, skillVersion: mathCoachVer, version: mathCoachVer },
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
    assert.match(
      clawOut,
      new RegExp(`slug=chinese-classical-revival version=${esc(expectedLegacyRemoteVer)} \\[legacy-epoch: local ${esc(classicalVer)} -> remote ${esc(expectedLegacyRemoteVer)}\\]`)
    );
    assert.doesNotMatch(clawOut, /xiaozhi-math-problem-solving-coach ->/);

    // SkillHub --facades --dry-run 同样按各套件独立版本判重
    writeFileSync(
      join(work, "published-skillhub.json"),
      JSON.stringify({
        "xiaozhi-suite-hub": { ok: true, skillVersion: hubSuiteVer, version: hubSuiteVer },
      }),
      "utf-8"
    );
    const shOut = runPy(
      "scripts/publish/publish_skillhub.py",
      ["--facades", "--dry-run", "--skip-review-check"],
      { XIAOZHI_PUBLISH_WORK: work }
    );
    assert.match(shOut, /范围 13 个，待发 12 个（本机已发同版本 1 个）/);
    assert.doesNotMatch(shOut, new RegExp(`xiaozhi-suite-hub @${esc(hubSuiteVer)}`));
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

test("技能市场 ASO 学段/角色投影：stage.py 同时为门面套件与原子技能注入学段或『XX老师·』身份前缀", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-stage-aso-meta-"));
  try {
    runPy("scripts/publish/stage.py", [tmp, "--facades", "xiaozhi-suite-math"]);
    const facadeMd = readFileSync(join(tmp, "xiaozhi-suite-math", "SKILL.md"), "utf-8");
    assert.match(facadeMd, /^display_name: 小高与初高中数学·解题建模与思维导师$/m);
    assert.match(facadeMd, /^examples_zh:\n  - /m);
    assert.match(facadeMd, /^examples_en:\n  - /m);

    runPy("scripts/publish/stage.py", [tmp, "xiaozhi-openbook-coach"]);
    const openbookMd = readFileSync(join(tmp, "xiaozhi-openbook-coach", "SKILL.md"), "utf-8");
    assert.match(openbookMd, /^slug: xiaozhi-openbook-coach$/m);
    assert.match(openbookMd, /^display_name: 初中·开卷答题教练$/m);
    // 商店示例只取人工标了 marketExample 的用例；“正在考”“答案是什么”是考拒绝的用例，不能上架
    const marked = JSON.parse(readFileSync(join(root, "evals", "xiaozhi-openbook-coach.json"), "utf-8")).cases.filter((c) => c.marketExample);
    const shown = openbookMd.match(/^examples_zh:\n((?:  - .*\n)+)/m)[1].trimEnd().split("\n");
    assert.equal(shown.length, marked.length);
    assert.doesNotMatch(shown.join("\n"), /正在考|答案是什么/);

    runPy("scripts/publish/stage.py", [tmp, "xiaozhi-teach-physics-experiment-coach"]);
    const teacherMd = readFileSync(join(tmp, "xiaozhi-teach-physics-experiment-coach", "SKILL.md"), "utf-8");
    assert.match(teacherMd, /^slug: xiaozhi-teach-physics-experiment-coach$/m);
    assert.match(teacherMd, /^display_name: 初高中物理与科学老师·/m);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("SkillHub 额度估算：固定 24 小时窗口，过期后的第一次发布开新窗口", () => {
  const py = findPython();
  const code = [
    "import sys, json; sys.path.insert(0, 'scripts/publish')",
    "from _common import skillhub_quota as q",
    "H = 3600",
    "out = [q([], 0), q([0, H, 2 * H], 3 * H), q([0, H, 25 * H], 26 * H), q([0, H], 24 * H), q(list(range(100)), H)]",
    "print(json.dumps(out))",
  ].join("\n");
  const out = execFileSync(py.cmd, [...py.args, "-c", code], { cwd: root, encoding: "utf-8" });
  assert.deepEqual(JSON.parse(out), [[0, 100, null], [3, 97, 86400], [1, 99, 49 * 3600], [0, 100, null], [100, 0, 86400]]);
});

test("套件版本：显式 version 是下限；子技能新版没超过已发版本时能查出来", () => {
  const py = findPython();
  const code = [
    "import sys, json; sys.path.insert(0, 'scripts/publish')",
    "import _common as c",
    "raw = {'suiteId': 's', 'atomicSkills': ['a', 'b']}",
    "v = [c.suite_version(raw, {'a': '3.0.7', 'b': '3.0.8'}, '3.0.5'), c.suite_version({**raw, 'version': '3.0.9'}, {'a': '3.0.7'}, '3.0.5'), c.suite_version({**raw, 'version': '3.0.6'}, {'a': '3.0.7'}, '3.0.5')]",
    "hub = next(s for s in c.facade_suites() if s['suiteId'] == 'xiaozhi-suite-hub')",
    "low = min(hub['atomicSkills'], key=lambda n: c.parse_semver_tuple(c.skill_versions()[n]))",
    "import os; c._git_show = lambda ref, rel: open(os.path.join(c.REPO, rel), encoding='utf-8').read()", // 基准 = 现状：内容变了而版本没动
    "ids = lambda vers=None: [x[0] for x in c.stale_suites('x', [low], vers)]",
    "print(json.dumps([v, ids(), ids({**c.skill_versions(), low: '9.9.9'}), c.stale_suites('x', [])]))",
  ].join("\n");
  const out = execFileSync(py.cmd, [...py.args, "-c", code], { cwd: root, encoding: "utf-8" });
  const [versions, stuck, moved, untouched] = JSON.parse(out);
  assert.deepEqual(versions, ["3.0.8", "3.0.9", "3.0.7"]);
  assert.deepEqual(stuck, ["xiaozhi-suite-hub"]);
  assert.deepEqual(moved, []);
  assert.deepEqual(untouched, []);
});

test("扫描与审核：旧版本的报告不顶替新版本；只等真正在审核的包", () => {
  const py = findPython();
  const code = [
    "import sys, json; sys.path.insert(0, 'scripts/publish')",
    "import fetch_scans as f, verify_publish as v",
    "full = {'clawscan': 'clean', 'complete': True, 'version': '3.0.7'}",
    "scans = [f.final(full, '3.0.7'), f.final(full, '3.0.8'), f.final({**full, 'complete': False}, '3.0.7'), f.final({'clawscan': 'clean', 'complete': True}, '3.0.7'), f.final(None, '3.0.7')]",
    "p = lambda ver, ok, st: {'version': ver, 'approved': ok, 'review': st}",
    "live = {'审核中': p('2', '1', 'pending'), '已过': p('2', '2', 'approved'), '被拒': p('2', '1', 'rejected'), '没传上去': p('1', '1', 'approved')}",
    "print(json.dumps([scans, v.waiting({k: '2' for k in [*live, '缺失']}, live)], ensure_ascii=True))",
  ].join("\n");
  const out = execFileSync(py.cmd, [...py.args, "-c", code], { cwd: root, encoding: "utf-8" });
  assert.deepEqual(JSON.parse(out), [[true, false, false, false, false], ["审核中"]]);
});

test("ClawHub 上传：只有网络错误才重试，成功或其他错误立即停", () => {
  const py = findPython();
  const code = [
    "import sys, json; sys.path.insert(0, 'scripts/publish')",
    "import publish_clawhub as p",
    "def run(replies):",
    "    n = [0]",
    "    def send():",
    "        n[0] += 1",
    "        return replies[min(n[0], len(replies)) - 1]",
    "    return [*p.publish_with_retry(send, wait=0), n[0]]",
    "net = (False, 'Error: Network request failed: the request timed out.')",
    "print(json.dumps([run([(True, '')]), run([net, (True, '')]), run([net]), run([(False, 'Version 3.0.8 already exists')])]))",
  ].join("\n");
  const out = JSON.parse(execFileSync(py.cmd, [...py.args, "-c", code], { cwd: root, encoding: "utf-8" }));
  assert.deepEqual(out.map((r) => [r[0], r[2]]), [[true, 1], [true, 2], [false, 3], [false, 1]]);
});
