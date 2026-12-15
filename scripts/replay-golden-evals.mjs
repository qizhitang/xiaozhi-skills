#!/usr/bin/env node
// 历史黄金回放只测运行器与判卷管线，不给当前技能或新增用例打分。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runEvalSuite } from "./run-evals.mjs";
import { runRoutingEvalSuite } from "./run-routing-evals.mjs";
import { runJudgeCalibrationSuite } from "./calibrate-judge.mjs";
import { runBenchmarkMatrix } from "./run-benchmark-matrix.mjs";
import { defaultReportDir } from "./lib/vcr-cassette.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// v3.0.0 的发布提交与已入库磁带的技能、用例和门面输入相符。
const recordedRevision = "5b25d09b74524ce85fc5652075f906632bb9d71c";
const routingSkills = [
  "xiaozhi-math-problem-solving-coach", "xiaozhi-english-reading-decoder",
  "xiaozhi-teach-chinese-lesson-planner", "xiaozhi-teach-exam-designer",
];
const singleSkills = [...routingSkills, "xiaozhi-teach-lesson-log", "xiaozhi-skill-creator"];
const multiSkills = [...singleSkills, "xiaozhi-physics-concept-intuition", "xiaozhi-learning-plan"];
const personaSkills = [
  "xiaozhi-math-problem-solving-coach", "xiaozhi-learning-plan", "xiaozhi-physics-concept-intuition",
  "xiaozhi-teach-exam-designer", "xiaozhi-teach-lesson-log",
];
const cassette = (name) => join(root, "evals", "cassettes", `${name}.cassette.json`);

async function main() {
  const repoRoot = mkdtempSync(join(tmpdir(), "xiaozhi-golden-"));
  try {
    try {
      execFileSync("git", ["cat-file", "-e", `${recordedRevision}^{commit}`], { cwd: root, stdio: "ignore" });
    } catch {
      throw new Error("找不到黄金回放的 v3.0.0 提交。请在完整 Git 克隆中运行；浅克隆先执行 git fetch --unshallow --tags。");
    }
    const archive = execFileSync("git", [
      "-c", "core.autocrlf=false", "archive", "--format=tar", recordedRevision,
      "student", "teacher", "tools", "evals", "facades",
    ], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    execFileSync("tar", ["-xf", "-"], { cwd: repoRoot, input: archive, stdio: ["pipe", "ignore", "inherit"] });

    console.log(`历史黄金回放：v3.0.0（${recordedRevision.slice(0, 8)}），不代表当前版本的行为指标。`);
    const vcrMode = "replay";
    const reportFlag = process.argv.find((arg) => arg.startsWith("--report-dir="));
    const reportDir = reportFlag
      ? resolve(root, reportFlag.slice("--report-dir=".length))
      : join(defaultReportDir(root, vcrMode), "golden-v3.0.0");
    const opts = { repoRoot, vcrMode, legacyGoldenPrompts: true, reportDir };
    const judge = { judgeProvider: "qwen", judgeModel: "qwen-plus" };
    const behavior = { ...opts, ...judge, subjectProvider: "deepseek", subjectModel: "deepseek-chat" };
    for (const [layer, skillNames, file] of [
      ["single", singleSkills, "sprint-e2-golden-eval"],
      ["multi", multiSkills, "sprint-e3-golden-multiturn"],
    ]) {
      const result = await runEvalSuite({ ...behavior, layer, skillNames, cassetteFile: cassette(file) });
      assert.ok(result.total > 0 && result.vcrStats.hits > 0, `${layer} 黄金回放没有执行用例`);
      assert.equal(result.passed, result.total, `${layer} 黄金回放未全部通过`);
    }
    for (const mode of [{}, { facadeMode: true }, { twoStageMode: true }]) {
      const result = await runRoutingEvalSuite({
        ...opts, ...mode, provider: "deepseek", model: "deepseek-chat", skillNames: routingSkills,
        cassetteFile: cassette("sprint-e2-golden-routing"),
      });
      assert.ok(result.allExact && result.vcrStats.hits > 0, "路由黄金回放未全部通过");
    }
    const calibration = await runJudgeCalibrationSuite({
      ...opts, ...judge, cassetteFile: cassette("sprint-e4-judge-calibration"),
    });
    assert.ok(calibration.gatePassed && calibration.vcrStats.hits > 0, "黄金判卷校准未通过");

    const matrix = await runBenchmarkMatrix({
      ...opts, ...judge, providersSpec: "deepseek:deepseek-chat,qwen:qwen-plus",
      personaProvider: "qwen", personaModel: "qwen-plus", layer: "persona", skillNames: personaSkills,
      cassetteFile: cassette("sprint-e4-golden-persona-matrix"), minPassRate: 1,
    });
    assert.ok(matrix.gatePassed && matrix.leaderboard.length === 2, "双模型黄金回放未通过");
    for (const row of matrix.leaderboard) {
      assert.equal(row.total, 10);
      assert.equal(Object.keys(row.byPersona).length, 8, "黄金回放应覆盖 P1–P8");
    }
    assert.ok(existsSync(join(reportDir, "_matrix.json")));
    assert.ok(existsSync(join(reportDir, "_matrix.md")));
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
