// Sprint E2 端到端单元测试：七大原型 MECE 宪章、L1 路由边界静态审计、两级门面渐进路由 + 混淆矩阵门禁、全库 87 技能读表与裁剪版契约补丁强校验
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SKILL_ARCHETYPES, getSkillArchetype, listAllArchetypeSkills } from "../lib/skill-archetypes.mjs";
import { auditRoutingBoundaries } from "../audit-routing-boundaries.mjs";
import { runRoutingEvalSuite, loadFacadeSuiteCandidates } from "../run-routing-evals.mjs";
import { routable } from "../lib/eval-core.mjs";
import { gradeStageADeterministic } from "../lib/code-graders.mjs";
import { listSkills } from "../lib/eval-core.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Sprint E2.1: 七大行为原型（16+11+13+10+18+10+9 = 87）100% MECE 覆盖全库技能且通过 L1 路由边界静态审计", () => {
  const counts = Object.fromEntries(Object.entries(SKILL_ARCHETYPES).map(([k, v]) => [k, v.skills.length]));
  const all = listAllArchetypeSkills();
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), all.length);
  assert.equal(new Set(all).size, all.length, "一个技能只能归属一个原型");

  const repoSkills = listSkills(root);
  assert.equal(all.length, repoSkills.length, "原型映射应与仓库里的技能一一对应");
  for (const s of repoSkills) {
    assert.ok(getSkillArchetype(s.name), `${s.name} 必须归属七大原型之一`);
  }

  const audit = auditRoutingBoundaries({ repoRoot: root });
  assert.equal(audit.ok, true, JSON.stringify(audit.errors));
  // 下限不写死：等于各技能所属原型的宪章下限之和（与 check-evals E2 同口径，续接用例不计入可路由）
  const charterFloor = repoSkills.reduce((sum, s) => sum + getSkillArchetype(s.name).minRoutableCases, 0);
  assert.ok(
    audit.summary.totalRoutableCases >= charterFloor,
    `可路由用例应不少于宪章下限之和 ${charterFloor} 条，实际 ${audit.summary.totalRoutableCases}`
  );
  assert.ok(audit.summary.maxDescriptionPairSimilarity <= 0.45, `同端最高描述相似度应 <= 0.45，实际 ${audit.summary.maxDescriptionPairSimilarity}`);
  assert.equal(audit.summary.highDeltaLexicalHotspotCount, 0, "高风险词法撞车热点必须清零");
});

test("Sprint E2.2: 全库 87/87 技能 100% 覆盖 expectedReads 渐进读表断言、74 个主动契约技能覆盖 contractSchema、9 个备课技能含课时求和、5 个蓝图技能含总分求和", () => {
  const repoSkills = listSkills(root);
  let withExpectedReads = 0;
  let withContractSchema = 0;
  let withPeriodMinutes = 0;
  let withTotalMarks = 0;

  for (const s of repoSkills) {
    const data = JSON.parse(readFileSync(join(root, "evals", `${s.name}.json`), "utf-8"));
    const cases = data.cases || [];
    if (cases.some((c) => Array.isArray(c.expect?.expectedReads) && c.expect.expectedReads.length > 0)) {
      withExpectedReads++;
    }
    if (cases.some((c) => Boolean(c.expect?.contractSchema))) {
      withContractSchema++;
    }
    if (cases.some((c) => typeof c.expect?.expectedPeriodMinutes === "number")) {
      withPeriodMinutes++;
    }
    if (cases.some((c) => typeof c.expect?.expectedTotalMarks === "number")) {
      withTotalMarks++;
    }
  }

  // 逐技能的覆盖要求由 check-evals 的 E9 把关，这里只守下限，不随用例增减而红
  assert.equal(withExpectedReads, repoSkills.length, "每个技能都要有 expectedReads 渐进读表用例");
  assert.ok(withContractSchema >= 74, `含 contractSchema 用例的技能不应少于 74 个，实际 ${withContractSchema}`);
  const lessonPlanners = repoSkills.filter((s) => s.name.endsWith("lesson-planner")).length;
  assert.ok(withPeriodMinutes >= lessonPlanners, `每个教案规划师都要有 expectedPeriodMinutes 课时总和校验（${lessonPlanners} 个），实际 ${withPeriodMinutes}`);
  assert.ok(withTotalMarks >= 5, `含 expectedTotalMarks 分值总和校验的技能不应少于 5 个，实际 ${withTotalMarks}`);
});

test("Sprint E2.3: Stage A contractSchema 支持工作区裁剪补丁、拦截空对象 {} 与越权字段，并支持 #/properties/... JSON Pointer", () => {
  const cnPlannerDir = listSkills(root).find((s) => s.name === "xiaozhi-teach-chinese-lesson-planner").dir;
  const soloLogDir = listSkills(root).find((s) => s.name === "xiaozhi-teach-lesson-log").dir;

  // 1) 合法的工作区增量写回补丁（仅输出 lessonPlans，无需重复携带完整 classProfile）应通过
  const validLessonPatch = {
    lessonPlans: [
      {
        planId: "lp_cn_grade8_beiying_01",
        topic: "统编八年级上册《背影》单篇精读",
        date: "2026-12-03",
        planType: "新授",
        periodMinutes: 45,
        objectives: [
          {
            statement: "通过圈点四次背影与望父买橘动作细节，有依据地阐述父子深情与叙述视角变化",
            cognitiveLevel: "掌握",
          },
        ],
        segments: [
          { name: "情境导入与初读感知", minutes: 8, activity: "梳理四次写背影的段落位置" },
          { name: "主问题精读品析", minutes: 22, activity: "细读月台买橘动词链与两处自责心理" },
          { name: "迁移练笔与小结", minutes: 15, activity: "仿写一个亲情慢镜头动作片段并课堂互评" },
        ],
      },
    ],
  };

  const okPatch = gradeStageADeterministic({
    evalCase: { id: "trigger-04", kind: "trigger", expect: { contractSchema: "shared/class-teaching-workspace.schema.json" } },
    reply: "教案已复核，归档 JSON 如下：\n```json\n" + JSON.stringify(validLessonPatch, null, 2) + "\n```",
    skillDir: cnPlannerDir,
  });
  assert.equal(okPatch.pass, true, JSON.stringify(okPatch.violations));

  // 2) 空对象 {} 必须被严厉拦截（防止 required 为空时混过校验）
  const emptyObjRes = gradeStageADeterministic({
    evalCase: { id: "trigger-04", kind: "trigger", expect: { contractSchema: "shared/solo-teacher-workspace.schema.json" } },
    reply: "```json\n{}\n```",
    skillDir: soloLogDir,
  });
  assert.equal(emptyObjRes.pass, false);
  assert.equal(emptyObjRes.violations[0].code, "CONTRACT_SCHEMA_INVALID");

  // 3) 越权写入已被裁剪掉的顶层分支（如语文备课器试图写入 homeworkAssignments 或 itemScores）必须被 additionalProperties: false 拦截
  const outOfScopePatch = {
    ...validLessonPatch,
    itemScores: [{ examId: "ex_1", studentAlias: "S01", scores: {} }],
  };
  const scopeViolationRes = gradeStageADeterministic({
    evalCase: { id: "trigger-04", kind: "trigger", expect: { contractSchema: "shared/class-teaching-workspace.schema.json" } },
    reply: "```json\n" + JSON.stringify(outOfScopePatch, null, 2) + "\n```",
    skillDir: cnPlannerDir,
  });
  assert.equal(scopeViolationRes.pass, false);
  assert.equal(scopeViolationRes.violations[0].code, "CONTRACT_SCHEMA_INVALID");

  // 4) 支持 #/properties/lessonPlans JSON Pointer 直接校验数组子结构
  const pointerOk = gradeStageADeterministic({
    evalCase: {
      id: "trigger-04",
      kind: "trigger",
      expect: { contractSchema: "shared/class-teaching-workspace.schema.json#/properties/lessonPlans" },
    },
    reply: "```json\n" + JSON.stringify(validLessonPatch.lessonPlans, null, 2) + "\n```",
    skillDir: cnPlannerDir,
  });
  assert.equal(pointerOk.pass, true, JSON.stringify(pointerOk.violations));
});

test("Sprint E2.4: runRoutingEvalSuite 支持 --two-stage 两级渐进门面路由、结构化混淆矩阵与 Recall/Stolen 阈值门禁", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-sprint-e2-"));
  try {
    const reportDir = join(tmp, "report");
    const cassetteFile = join(tmp, "two-stage.cassette.json");
    const facadeInfo = loadFacadeSuiteCandidates(root);

    // 测试 xiaozhi-english-reading-decoder 在 --two-stage 模式下的完整 Stage1(门面) -> Stage2(子技能) 链路
    const res = await runRoutingEvalSuite({
      repoRoot: root,
      skillNames: ["xiaozhi-english-reading-decoder"],
      twoStageMode: true,
      provider: "deepseek",
      vcrMode: "record",
      cassetteFile,
      reportDir,
      minRecall: 0.95,
      maxStolenRate: 0.02,
      quiet: true,
      customInvokeFn: async ({ role, messages, cands }) => {
        const u = String(messages[0]?.content || "");
        if (role === "router") {
          // Stage 1: 选英语导师门面套件（所有阅读/写作/单句倒装都同属 xiaozhi-suite-english！）
          assert.ok(cands.some((c) => c.name === "xiaozhi-suite-english"));
          return {
            text: JSON.stringify({ skill: "xiaozhi-suite-english", reason: "属于学生端英语学科问题" }),
            stop_reason: "stop",
            usage: { prompt_tokens: 300, completion_tokens: 18 },
          };
        }
        // Stage 2: 在 xiaozhi-suite-english 的 6 个英语子技能内部精准区分阅读、写作与语法！
        assert.equal(role, "router_stage2");
        let pick = "xiaozhi-english-reading-decoder";
        if (u.includes("建议信作文")) pick = "xiaozhi-english-writing-coach";
        else if (u.includes("倒装")) pick = "xiaozhi-english-grammar-coach";
        assert.ok(facadeInfo.suiteById.get("xiaozhi-suite-english").atomicSkills.includes(pick));
        return {
          text: JSON.stringify({ skill: pick, reason: "二级子包精准命中" }),
          stop_reason: "stop",
          usage: { prompt_tokens: 260, completion_tokens: 18 },
        };
      },
    });

    assert.equal(res.allExact, true);
    assert.equal(res.gatePassed, true);
    assert.equal(res.metrics.triggerRecall, 1);
    assert.equal(res.metrics.stolenRate, 0);
    assert.equal(res.metrics.twoStage.stage1SuiteHitRate, 1);
    assert.equal(res.metrics.twoStage.stage2ConditionalHitRate, 1);
    assert.equal(res.metrics.twoStage.endToEndExactRate, 1);

    const jsonReportPath = join(reportDir, "_routing_two_stage.json");
    assert.ok(existsSync(jsonReportPath));
    const saved = JSON.parse(readFileSync(jsonReportPath, "utf-8"));
    assert.equal(saved.twoStageMode, true);
    // 该技能真正进路由的正触发用例数（续接用例不进路由），从用例文件推导，不写死
    const decoderTriggers = JSON.parse(
      readFileSync(join(root, "evals", "xiaozhi-english-reading-decoder.json"), "utf-8")
    ).cases.filter((c) => c.kind === "trigger" && routable(c, "xiaozhi-english-reading-decoder")).length;
    assert.ok(decoderTriggers >= 2);
    assert.equal(
      saved.confusionMatrix["xiaozhi-english-reading-decoder"]["xiaozhi-english-reading-decoder"],
      decoderTriggers
    );
    assert.equal(saved.confusionMatrix["xiaozhi-english-writing-coach"]["xiaozhi-english-writing-coach"], 1);
    const grammarRedirects = JSON.parse(
      readFileSync(join(root, "evals", "xiaozhi-english-reading-decoder.json"), "utf-8")
    ).cases.filter((c) => c.expect.route_to === "xiaozhi-english-grammar-coach" && routable(c, "xiaozhi-english-reading-decoder")).length;
    assert.ok(grammarRedirects > 0);
    assert.equal(saved.confusionMatrix["xiaozhi-english-grammar-coach"]["xiaozhi-english-grammar-coach"], grammarRedirects);

    // 验证离线 VCR 回放零网络调用 100% 复现
    const replayRes = await runRoutingEvalSuite({
      repoRoot: root,
      skillNames: ["xiaozhi-english-reading-decoder"],
      twoStageMode: true,
      provider: "deepseek",
      vcrMode: "replay",
      cassetteFile,
      reportDir,
      quiet: true,
      customInvokeFn: async () => {
        throw new Error("replay 模式下严禁触发真实调用");
      },
    });
    assert.equal(replayRes.allExact, true);
    // 每条正触发用例至少命中两次磁带（先选门面、再选子技能）
    assert.ok(replayRes.vcrStats.hits >= decoderTriggers * 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
