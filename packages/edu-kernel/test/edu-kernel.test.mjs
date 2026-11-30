import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  FSRS6_DEFAULT_WEIGHTS,
  retrievabilityFsrs6,
  updateFsrs6Card,
  migrateWeightsToFsrs6,
  EXIT_CODES,
  consentManage,
  dnaRead,
  dnaPatch,
  errorRecord,
  errorReview,
  dueQueue,
  analyzeClassExam,
  verifyEquationSolution,
  verifyAlgebraicEquivalence,
  verifyPhysicalDimension,
  evaluateFeatureAccess,
  queryRegionSlot,
  handleJsonRpcMessage, dispatchToolCall,
} from "../src/index.mjs";

describe("FSRS-6 (21-parameter production scheduler)", () => {
  it("uses 21 official default weights and satisfies R(S, S) === 0.90", () => {
    assert.equal(FSRS6_DEFAULT_WEIGHTS.length, 21);
    const rAtS = retrievabilityFsrs6(5.0, 5.0);
    assert.ok(Math.abs(rAtS - 0.9) < 1e-9);
  });

  it("models same-day isomorphic variant practice (elapsedDays < 1) with S_Inc >= 1 for passing grades", () => {
    const t0 = new Date("2026-11-29T10:00:00Z");
    const card0 = updateFsrs6Card(null, 2, t0); // Hard initial
    assert.equal(card0.schedulerVersion, "fsrs-6");
    assert.equal(card0.reps, 1);

    // 15 minutes later: student solves isomorphic variant independently (Good = 3)
    const tSameDay = new Date("2026-11-29T10:15:00Z");
    const card1 = updateFsrs6Card(card0, 3, tSameDay);
    assert.ok(card1.stability >= card0.stability, "Same-day Good review must not reduce stability");
    assert.ok(card1.stability < card0.stability * 2.5, "Same-day review stability is damped");

    // 3 days later: cross-day recall vs lapse cap
    const tDay3 = new Date("2026-12-02T10:00:00Z");
    const recalled = updateFsrs6Card(card1, 3, tDay3);
    assert.ok(recalled.stability > card1.stability);

    const lapsed = updateFsrs6Card(recalled, 1, new Date("2026-12-10T10:00:00Z"));
    assert.ok(lapsed.stability <= recalled.stability, "Post-lapse stability capped at pre-lapse stability");
    assert.equal(lapsed.lapses, 1);
  });

  it("migrates legacy 19-param FSRS-5 weights cleanly to 21-param FSRS-6", () => {
    const v5 = new Array(19).fill(0.5);
    const v6 = migrateWeightsToFsrs6(v5);
    assert.equal(v6.length, 21);
    assert.equal(v6[19], 0.0);
    assert.equal(v6[20], 0.5);
  });
});

describe("xz-dna-store: consent gate, crisis lock, scope guard & 28d stubborn window", () => {
  it("blocks under-14 unconfirmed write, enforces x-skill-scope, and freezes on crisis_lock", () => {
    const tmp = mkdtempSync(join(tmpdir(), "xz_kernel_test_"));
    try {
      assert.throws(
        () =>
          consentManage({
            baseDir: tmp,
            sessionId: "sess_1",
            action: "grant",
            speakerRole: "student",
            ageBand: "primary_upper",
            under14GuardianConfirmed: false,
          }),
        (err) => err.code === EXIT_CODES.E_CONSENT_REQUIRED
      );

      consentManage({
        baseDir: tmp,
        sessionId: "sess_1",
        action: "grant",
        speakerRole: "parent",
        ageBand: "primary_upper",
        under14GuardianConfirmed: true,
      });

      // Scope violation check
      assert.throws(
        () =>
          dnaPatch({
            baseDir: tmp,
            sessionId: "sess_1",
            studentId: "stu_01",
            callerSkill: "xiaozhi-math-coach",
            allowedWriteKeys: ["subjectExtensions"],
            patch: { safetyRecord: { level: "none" } },
          }),
        (err) => err.code === EXIT_CODES.E_SCOPE_VIOLATION
      );

      // Valid patch & scoped read
      dnaPatch({
        baseDir: tmp,
        sessionId: "sess_1",
        studentId: "stu_01",
        callerSkill: "xiaozhi-learning-dna",
        allowedWriteKeys: ["basicInfo", "learningEmotion"],
        patch: {
          basicInfo: { grade: "初二", regionCode: "hk-hkdse" },
          learningEmotion: { notes: "private" },
        },
      });

      const scoped = dnaRead({
        baseDir: tmp,
        studentId: "stu_01",
        allowedReadKeys: ["basicInfo"],
      });
      assert.ok(scoped.data.basicInfo);
      assert.equal(scoped.data.learningEmotion, undefined);

      // 28d stubborn promotion at 3 occurrences
      const baseNow = new Date("2026-11-29T08:00:00Z");
      errorRecord({ baseDir: tmp, sessionId: "sess_1", studentId: "stu_01", subject: "math", kp: "二次函数顶点", now: baseNow });
      errorRecord({ baseDir: tmp, sessionId: "sess_1", studentId: "stu_01", subject: "math", kp: "二次函数顶点", now: baseNow });
      const third = errorRecord({
        baseDir: tmp,
        sessionId: "sess_1",
        studentId: "stu_01",
        subject: "math",
        kp: "二次函数顶点",
        coupledTags: ["C", "M"],
        now: baseNow,
      });
      assert.equal(third.data.stubborn, true);
      assert.equal(third.data.weaknessStatus, "顽固弱项");

      const rev = errorReview({
        baseDir: tmp,
        sessionId: "sess_1",
        studentId: "stu_01",
        errorId: third.data.errorId,
        rating: 3,
        now: new Date("2026-11-29T08:20:00Z"),
      });
      assert.equal(rev.data.fsrsState.reps, 2);

      const q = dueQueue({
        baseDir: tmp,
        studentId: "stu_01",
        now: new Date("2026-12-05T08:00:00Z"),
      });
      assert.ok(q.data.count >= 1);

      // Crisis preemption freezes further writes
      consentManage({ baseDir: tmp, sessionId: "sess_1", action: "crisis_lock" });
      assert.throws(
        () =>
          errorRecord({
            baseDir: tmp,
            sessionId: "sess_1",
            studentId: "stu_01",
            subject: "math",
            kp: "二次函数顶点",
          }),
        (err) => err.code === EXIT_CODES.E_CRISIS_LOCKED
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("xz-psychometrics & xz-stem-verifier", () => {
  it("calculates difficulty P, discrimination D27, Cronbach alpha & weaknessRank accurately", () => {
    const items = [
      { itemId: "Q1", maxScore: 10, kp: "全等三角形", cognitiveDim: "M" },
      { itemId: "Q2", maxScore: 10, kp: "二次根式", cognitiveDim: "K" },
      { itemId: "Q3", maxScore: 10, kp: "一次函数压轴", cognitiveDim: "M" },
    ];
    const rosterScores = [
      { studentId: "S1", scores: { Q1: 10, Q2: 10, Q3: 9 } },
      { studentId: "S2", scores: { Q1: 9, Q2: 9, Q3: 8 } },
      { studentId: "S3", scores: { Q1: 7, Q2: 8, Q3: 4 } },
      { studentId: "S4", scores: { Q1: 4, Q2: 5, Q3: 1 } },
    ];
    const report = analyzeClassExam({ items, rosterScores });
    assert.equal(report.summary.fullTotal, 30);
    assert.ok(report.summary.cronbachAlpha > 0.85);
    assert.equal(report.weaknessRank[0].kp, "一次函数压轴");
  });

  it("verifies equations, finds algebraic counterexamples, and checks SI dimensions", () => {
    const eqOk = verifyEquationSolution({
      equations: ["2*x + y = 10", "x - y = 2"],
      solution: { x: 4, y: 2 },
    });
    assert.equal(eqOk.valid, true);

    const divZero = verifyEquationSolution({
      equations: ["1 / (x - 2) = 3"],
      solution: { x: 2 },
    });
    assert.equal(divZero.valid, false);

    const eqvTrue = verifyAlgebraicEquivalence({
      exprA: "(x + 1)^2 - (x - 1)^2",
      exprB: "4 * x",
    });
    assert.equal(eqvTrue.equivalent, true);

    const eqvFalse = verifyAlgebraicEquivalence({
      exprA: "(x + y)^2",
      exprB: "x^2 + y^2",
      variables: ["x", "y"],
    });
    assert.equal(eqvFalse.equivalent, false);
    assert.ok(eqvFalse.counterExample);

    // Ampere force F = B * I * L
    const dimOk = verifyPhysicalDimension({
      lhsTerms: [{ unit: "force_N", power: 1 }],
      rhsTerms: [
        { unit: "magnetic_B_T", power: 1 },
        { unit: "A", power: 1 },
        { unit: "m", power: 1 },
      ],
    });
    assert.equal(dimOk.consistent, true);
  });
});

describe("Three-Tier Commercial Moat: Entitlement soft-degrade & Region Packs (HKDSE / Gaokao) + MCP", () => {
  it("gracefully degrades with code 7 when unsubscribed, and injects HKDSE/Gaokao slots when authorized", () => {
    const freeGate = evaluateFeatureAccess(null, "kernel:fsrs_v4");
    assert.equal(freeGate.ok, false);
    assert.equal(freeGate.code, EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1);

    const unauthHkdse = queryRegionSlot({
      packId: "hk-hkdse",
      entitlement: { authorizedPacks: ["sample-general"] },
      subject: "english",
      slotName: "writing_mentor",
    });
    assert.equal(unauthHkdse.ok, false);
    assert.equal(unauthHkdse.code, EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1);
    assert.equal(unauthHkdse.fallbackPack, "sample-general");

    const authHkdse = queryRegionSlot({
      packId: "hk-hkdse",
      entitlement: { authorizedPacks: ["hk-hkdse", "cn-gaokao-new-1"] },
      subject: "english",
      slotName: "writing_mentor",
    });
    assert.equal(authHkdse.ok, true);
    assert.match(authHkdse.slotInstruction, /Content \(7\) \+ Language \(7\) \+ Organization \(7\)/);
    assert.equal(authHkdse.gradeSystem.S1.equivBand, "junior_1");

    const authGaokao = queryRegionSlot({
      packId: "cn-gaokao-new-1",
      entitlement: { authorizedPacks: ["hk-hkdse", "cn-gaokao-new-1"] },
      subject: "english",
      slotName: "reading_decoder",
    });
    assert.equal(authGaokao.ok, true);
    assert.match(authGaokao.slotInstruction, /七选五/);
  });

  it("handles MCP JSON-RPC initialize, tools/list, and tools/call", () => {
    const initResp = handleJsonRpcMessage({ jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.equal(initResp.result.serverInfo.name, "@xiaozhi/edu-kernel");

    const listResp = handleJsonRpcMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.equal(listResp.result.tools.length, 14);

    const callResp = handleJsonRpcMessage({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "region_slot_query",
        arguments: { packId: "sample-general", subject: "english", slotName: "reading_decoder" },
      },
    });
    const parsed = JSON.parse(callResp.result.content[0].text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.packId, "sample-general");
  });
});

import { FSRS6_SUBJECT_PRESETS, getWeightsForSubject, fitPersonalizedW20 } from "../src/store/fsrs.mjs";
import { handoverEmit, handoverPoll, workspaceRead, workspacePatch } from "../src/store/dna-store.mjs";

describe("Sprint 4B: FSRS-6 Subject Presets, Personalized w[20] Fitting & Handover/Workspace MCP Ops", () => {
  it("applies distinct w[20] presets for declarative recitation vs procedural STEM and fits personalized w[20]", () => {
    const vocabW = getWeightsForSubject("english", "vocab_spelling");
    const mathW = getWeightsForSubject("math", "quadratic_reasoning");
    assert.equal(vocabW[20], FSRS6_SUBJECT_PRESETS.declarative_verbatim.w20);
    assert.equal(mathW[20], FSRS6_SUBJECT_PRESETS.procedural_reasoning.w20);
    assert.ok(vocabW[20] > mathW[20]);

    const smallFit = fitPersonalizedW20(
      [{ elapsedDays: 18, stability: 6, recalled: false }, { elapsedDays: 20, stability: 6, recalled: false }],
      mathW
    );
    assert.equal(smallFit.shrunkTowardPrior, true);
    assert.ok(smallFit.w20 > mathW[20]);

    const rapidForgetLogs = Array.from({ length: 24 }, () => ({ elapsedDays: 18, stability: 6, recalled: false }));
    const fullFit = fitPersonalizedW20(rapidForgetLogs, mathW);
    assert.equal(fullFit.shrunkTowardPrior, false);
    assert.equal(fullFit.sampleCount, 24);
    assert.ok(fullFit.w20 > 0.20);
  });

  it("executes handover_emit / handover_poll and workspace_read / workspace_patch with least-privilege guards", () => {
    const tmp = mkdtempSync(join(tmpdir(), "xz-s4b-"));
    try {
      dispatchToolCall("consent_manage", {
        baseDir: tmp,
        sessionId: "sess_s4b",
        action: "grant",
        speakerRole: "parent",
        ageBand: "junior",
        under14GuardianConfirmed: true,
      });

      const blockedHo = dispatchToolCall("handover_emit", {
        baseDir: tmp,
        sessionId: "sess_s4b",
        studentId: "stu_01",
        handoverType: "wrong_answer_handover",
        sender: "xiaozhi-english-reading-decoder",
        recipient: "xiaozhi-im-reminder",
        allowedRecipients: ["xiaozhi-correction-notebook"],
        payload: { kp: "T05" },
      });
      assert.equal(blockedHo.ok, false);
      assert.equal(blockedHo.code, 6);

      const okHo = handoverEmit({
        baseDir: tmp,
        sessionId: "sess_s4b",
        studentId: "stu_01",
        handoverType: "wrong_answer_handover",
        sender: "xiaozhi-english-reading-decoder",
        recipient: "xiaozhi-correction-notebook",
        allowedRecipients: ["xiaozhi-correction-notebook"],
        payload: { subject: "english", kp: "T05" },
      });
      assert.equal(okHo.ok, true);

      const polled = handoverPoll({ baseDir: tmp, studentId: "stu_01", recipient: "xiaozhi-correction-notebook", consume: true });
      assert.equal(polled.data.count, 1);
      assert.equal(handoverPoll({ baseDir: tmp, studentId: "stu_01", recipient: "xiaozhi-correction-notebook" }).data.count, 0);

      const wsWriteBlocked = dispatchToolCall("workspace_patch", {
        baseDir: tmp,
        kind: "class-teaching",
        workspaceId: "cls_901",
        callerSkill: "xiaozhi-teach-lesson-planner",
        allowedWriteKeys: ["lessonPlans"],
        patch: { examPapers: [{ id: "p1" }] },
      });
      assert.equal(wsWriteBlocked.ok, false);
      assert.equal(wsWriteBlocked.code, 6);

      const wsWriteOk = workspacePatch({
        baseDir: tmp,
        kind: "class-teaching",
        workspaceId: "cls_901",
        callerSkill: "xiaozhi-teach-lesson-planner",
        allowedWriteKeys: ["lessonPlans", "weaknessRank"],
        patch: { lessonPlans: [{ topic: "函数单调性" }], weaknessRank: [{ kp: "二次函数" }] },
      });
      assert.equal(wsWriteOk.ok, true);

      const wsScopedRead = workspaceRead({ baseDir: tmp, kind: "class-teaching", workspaceId: "cls_901", allowedReadKeys: ["lessonPlans"] });
      assert.ok("lessonPlans" in wsScopedRead.data);
      assert.equal("weaknessRank" in wsScopedRead.data, false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
