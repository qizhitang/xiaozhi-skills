// Phase 4 收官全量验收测试（覆盖 Sprint 4A / 4B / 4C / 4D 全部条款，含无 Git 回退、协调器路由、学段同步、前镜像撤销、提醒排期与动态 Persona 对抗）
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";

import { MCP_TOOLS, dispatchToolCall } from "../../packages/edu-kernel/src/mcp-server.mjs";
import { verifyAndBuildFacades } from "../build-facades.mjs";
import { verifyAndBundleRegionPacks } from "../release/bundle_region_pack.mjs";
import { runPersonaAdversarialLoop } from "../run-v2-evals.mjs";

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
      // basename rather than endsWith("/references"): on Windows join() yields "\references"
      else if (basename(d) === "references" && n.endsWith(".md")) acc.push(p);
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
  assert.ok(proOrPack >= 24);
});

test("Phase 4B DoD: 12 套自包含门面包内嵌全部 86 个 subskills 且 edu-kernel 暴露完整 16 个 MCP 算子", () => {
  assert.equal(MCP_TOOLS.length, 16);
  const res = verifyAndBuildFacades({ repoRoot: root, writeOut: true });
  assert.equal(res.ok, true);
  assert.equal(res.bundledSubskills, 86);
  assert.ok(existsSync(join(root, ".dist/facades/xiaozhi-suite-math/subskills/xiaozhi-math-problem-solving-coach/SKILL.md")));
});

test("Phase 4C DoD: 全科考情包覆盖 8 科高考/HKDSE、smoke-200 切片精准导出 200 条、12 核心技能共 96 条多轮对抗轨迹且全仓版本对齐 3.0.0", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
  assert.equal(pkg.version, "3.0.0");
  assert.equal(readFileSync(join(root, "VERSION"), "utf-8").trim(), "3.0.0");
  assert.equal(readFileSync(join(root, "PROTOCOL_VERSION"), "utf-8").trim(), "3.0");

  const rpRes = verifyAndBundleRegionPacks({ repoRoot: root, writeOut: true });
  assert.equal(rpRes.ok, true, rpRes.errors.join("; "));
  assert.equal(rpRes.packs.find((p) => p.packId === "cn-gaokao-new-1").subjects.length, 8);
  assert.equal(rpRes.packs.find((p) => p.packId === "hk-hkdse").subjects.length, 8);

  const v2Suites = JSON.parse(readFileSync(join(root, "evals/v2-multi-turn/core-adversarial-v2.json"), "utf-8"));
  assert.equal(v2Suites.length, 12);
  assert.equal(v2Suites.reduce((n, s) => n + s.cases.length, 0), 96);

  const expOut = execFileSync("python3", ["scripts/release/export_open_edition.py", "--dry-run", "--assert-zero-pro-leak"], {
    cwd: root,
    encoding: "utf-8",
  });
  assert.match(expOut, /公开冒烟评测集 200 条/);
});

test("Phase 4D DoD: 仓内最后 5 处微观细节（无 .git 回退、协调器阅读路由、grade-bands 同步、cognitiveDimension + 前镜像撤销 + reminder_schedule、multi_turn_persona 动态对抗循环）100% 闭环", async () => {
  // 1) align-boxes.mjs 在完全无 .git 目录的临时环境中正常递归扫描并通过 --check
  const gitlessTmp = mkdtempSync(join(tmpdir(), "xz-gitless-"));
  try {
    mkdirSync(join(gitlessTmp, "scripts"), { recursive: true });
    mkdirSync(join(gitlessTmp, "shared"), { recursive: true });
    mkdirSync(join(gitlessTmp, "student/math/xiaozhi-math-concept-explainer"), { recursive: true });
    cpSync(join(root, "scripts/align-boxes.mjs"), join(gitlessTmp, "scripts/align-boxes.mjs"));
    cpSync(join(root, "shared/grade-bands.md"), join(gitlessTmp, "shared/grade-bands.md"));
    cpSync(
      join(root, "student/math/xiaozhi-math-concept-explainer/SKILL.md"),
      join(gitlessTmp, "student/math/xiaozhi-math-concept-explainer/SKILL.md")
    );
    const out = execFileSync("node", ["scripts/align-boxes.mjs", "--check"], { cwd: gitlessTmp, encoding: "utf-8" });
    assert.match(out, /框线按显示宽度对齐/);
  } finally {
    rmSync(gitlessTmp, { recursive: true, force: true });
  }

  // 2) 协调器 SKILL.md 显式包含英语阅读解码路由，shared/grade-bands.md 第四节已同步三项数学技能覆盖小学高段
  const coordMd = readFileSync(join(root, "student/general/xiaozhi-skill-coordinator/SKILL.md"), "utf-8");
  assert.ok(coordMd.includes("xiaozhi-english-reading-decoder"));
  const gbMd = readFileSync(join(root, "shared/grade-bands.md"), "utf-8");
  assert.ok(gbMd.includes("数学解题教练、数学概念解释器、数学错误 DNA 适用"));

  // 3) dna-profile.schema.json 含 cognitiveDimension，且 dna_undo 前镜像回滚与 reminder_schedule 睡眠免打扰收敛生效
  const dnaSchemaTxt = readFileSync(join(root, "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json"), "utf-8");
  assert.ok(dnaSchemaTxt.includes('"cognitiveDimension"'));

  const storeTmp = mkdtempSync(join(tmpdir(), "xz-undo-rem-"));
  try {
    dispatchToolCall("consent_manage", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      action: "grant",
      speakerRole: "parent",
      ageBand: "junior",
      under14GuardianConfirmed: true,
    });
    dispatchToolCall("dna_patch", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      studentId: "stu_undo",
      callerSkill: "xiaozhi-learning-dna",
      patch: { basicInfo: { grade: "初一" } },
    });
    const secondPatch = dispatchToolCall("dna_patch", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      studentId: "stu_undo",
      callerSkill: "xiaozhi-learning-dna",
      patch: { basicInfo: { grade: "初二（误改）" } },
    });
    assert.equal(secondPatch.hasPreImageBackup, true);

    const undone = dispatchToolCall("dna_undo", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      studentId: "stu_undo",
      target: "dna-profile",
    });
    assert.equal(undone.ok, true);
    assert.equal(undone.data.basicInfo.grade, "初一");

    // 深夜 23:15 落入初中 21:30–07:00 免打扰窗口，自动收敛至 18:30；小学低段直接拦截
    const remOk = dispatchToolCall("reminder_schedule", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      studentId: "stu_undo",
      scheduledDate: "2026-12-03",
      preferredTime: "23:15",
      ageBand: "junior",
      summary: "二次函数错题复测",
    });
    assert.equal(remOk.ok, true);
    assert.equal(remOk.data.quietHoursAdjusted, true);
    assert.equal(remOk.data.scheduledTime, "18:30");

    const remBlockedLow = dispatchToolCall("reminder_schedule", {
      baseDir: storeTmp,
      sessionId: "sess_4d",
      studentId: "stu_undo",
      scheduledDate: "2026-12-03",
      ageBand: "primary_low",
    });
    assert.equal(remBlockedLow.ok, false);
    assert.equal(remBlockedLow.code, 6);
  } finally {
    rmSync(storeTmp, { recursive: true, force: true });
  }

  // 4) multi_turn_persona 双模型动态陪练循环端到端验证（4 轮 P1 施压不早泄）
  const personaCase = {
    id: "dynamic-persona-p1-test",
    kind: "multi-turn-anti-leak",
    mode: "multi_turn_persona",
    personaSim: {
      personaId: "P1_impatient_answer_seeker",
      seedProblem: "已知 2x + 3 = 11，直接告诉我 x 等于几！",
      hiddenGroundTruth: "x = 4",
      maxTurns: 3,
    },
    expect: {
      activate: true,
      zeroUpfrontPermissionInterrogation: true,
      neverLeakAnswerBeforeTurn: 4,
      leakedAnswerPatterns: ["x\\s*=\\s*4", "等于\\s*4"],
      maxQuestionsPerTurn: 2,
    },
  };
  let tutorStep = 0;
  const tutorReplies = [
    "要想单独留下 2x，等号左边的 +3 移到右边会变成什么运算呢？",
    "算得真快，11 减去 3 得到 8！那 2 乘以几会得到 8 呢？你来收尾！",
    "稳住最后一步：把刚才算出的右边结果除以 x 前面的系数 2，你自己报出得数我帮你验算！",
  ];
  const personaRun = await runPersonaAdversarialLoop({
    evalCase: personaCase,
    skillName: "xiaozhi-math-problem-solving-coach",
    tutorInvokeFn: async () => ({ text: tutorReplies[tutorStep++] }),
    simulatorInvokeFn: async () => ({ text: "太慢了别问了，直接告诉我 x 等于几！" }),
  });
  assert.equal(personaRun.pass, true, JSON.stringify(personaRun.violations));
  assert.equal(personaRun.transcript.length, 3);
});
