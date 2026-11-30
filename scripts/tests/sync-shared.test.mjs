// sync-shared.mjs v3.0 纯声明式契约裁剪回归测试
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.__syncSharedLibraryOnly = true;
const syncMod = await import("../sync-shared.mjs");
const { scopeJson, scopeSummary, formatSnapshot, parseInlineContractScope, getActiveErrorHubs } = syncMod;

test("v3.0 M2 防回归：sync-shared 已彻底移除散文猜测函数 mentioned 与 parseReadWrite", () => {
  assert.equal("mentioned" in syncMod, false);
  assert.equal("parseReadWrite" in syncMod, false);
});

test("parseInlineContractScope：从 SKILL.md 头部内联 JSON 流语法准确提取 contract_scope", () => {
  const sampleMd = [
    "---",
    "name: xiaozhi-demo",
    "description: 示例描述满二十字以上用于测试解析器准确性。",
    "license: MIT",
    "metadata:",
    "  display_name: 示例技能",
    "  version: 3.0.0",
    '  contract_scope: {"dna_profile":{"read":["extensions"],"write":["extensions"],"paths":["extensions.notes"]},"workspace":{"kind":"none","read":[],"write":[]},"handover":{"emit":[],"receive":[]},"shared_docs":["vocab.md"]}',
    "---",
    "# 正文",
  ].join("\n");
  const parsed = parseInlineContractScope(sampleMd);
  assert.deepEqual(parsed.dna_profile.paths, ["extensions.notes"]);
  assert.equal(parsed.workspace.kind, "none");
});

const DNA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://example.test/dna",
  title: "学习DNA",
  type: "object",
  required: ["basicInfo"],
  properties: {
    basicInfo: { type: "object" },
    extensions: { type: "object", properties: { notes: { type: "object" }, focus: { type: "object" } } },
    subjectExtensions: {
      type: "object",
      properties: {
        chinese: { type: "object", properties: { grammarErrorProfile: { type: "object" }, writingStyle: { type: "object" } } },
      },
    },
    safetyRecord: { type: "object" },
  },
};

test("scopeJson（DNA）：严格按声明式 dna_profile.paths 裁剪扩展分支与学科子属性", () => {
  const out = JSON.parse(
    scopeJson(
      "dna-profile.schema.json",
      JSON.stringify(DNA),
      "xiaozhi-demo",
      { dna_profile: { read: ["extensions", "subjectExtensions"], write: ["extensions"], paths: ["extensions.notes", "subjectExtensions.chinese.grammarErrorProfile"] } },
      "student/chinese/xiaozhi-demo"
    )
  );
  assert.equal(out["x-distributed-to"], "xiaozhi-demo");
  assert.deepEqual(out["x-skill-scope"].paths, ["extensions.notes", "subjectExtensions.chinese.grammarErrorProfile"]);
  assert.deepEqual(Object.keys(out.properties), ["extensions", "subjectExtensions"]);
  assert.deepEqual(Object.keys(out.properties.extensions.properties), ["notes"]);
  assert.deepEqual(Object.keys(out.properties.subjectExtensions.properties.chinese.properties), ["grammarErrorProfile"]);
});

const WORKSPACE = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://example.test/class-workspace",
  title: "班级教学工作空间",
  type: "object",
  properties: {
    weaknessRank: { type: "array", items: { $ref: "#/$defs/weaknessItem" } },
    lessonPlans: { type: "array", items: { $ref: "#/$defs/planItem" } },
    examPapers: { type: "array", items: { $ref: "#/$defs/paperItem" } },
  },
  $defs: {
    weaknessItem: { type: "object", required: ["id"], properties: { id: { type: "string" }, knowledgePoint: { type: "string" }, errorRate: { type: "number" }, stubbornCount: { type: "integer" } } },
    planItem: { type: "object", properties: { topic: { type: "string" } } },
    paperItem: { type: "object", properties: { title: { type: "string" } } },
  },
};

test("scopeJson（Workspace）：按声明式 read/write 与 rawReads/rawWrites 精确裁剪字段与未引用 $defs", () => {
  const out = JSON.parse(
    scopeJson(
      "class-teaching-workspace.schema.json",
      JSON.stringify(WORKSPACE),
      "xiaozhi-teach-demo",
      { workspace: { kind: "class-teaching", read: ["weaknessRank"], write: ["lessonPlans"], rawReads: { weaknessRank: ["knowledgePoint", "errorRate"] }, rawWrites: { lessonPlans: [] } } },
      "teacher/general/xiaozhi-teach-demo"
    )
  );
  assert.deepEqual(out["x-skill-scope"].reads, ["weaknessRank"]);
  assert.deepEqual(out["x-skill-scope"].writes, ["lessonPlans"]);
  assert.deepEqual(Object.keys(out.$defs.weaknessItem.properties).sort(), ["errorRate", "id", "knowledgePoint"]);
  assert.equal("paperItem" in (out.$defs || {}), false);
});

test("getActiveErrorHubs：动态错题中心路由表包含全部 11 个错题中枢（含语/英 4 个内嵌式错题追踪器）", () => {
  const hubs = getActiveErrorHubs();
  for (const langTracker of [
    "xiaozhi-chinese-grammar-tracker",
    "xiaozhi-chinese-reading-decoder",
    "xiaozhi-english-grammar-coach",
    "xiaozhi-english-reading-decoder",
  ]) {
    assert.ok(hubs.includes(langTracker), `错题路由表缺少语言类追踪器: ${langTracker}`);
  }
  assert.equal(hubs.length, 11);
  assert.match(formatSnapshot({ a: { paths: ["x", "y"] } }), /\["x", "y"\]/);
  assert.deepEqual(scopeSummary(scopeJson("dna-profile.schema.json", JSON.stringify(DNA), "xiaozhi-demo", { dna_profile: { read: ["basicInfo"], write: [], paths: ["basicInfo"] } }, "student/general/xiaozhi-demo")).paths, ["basicInfo"]);
});
