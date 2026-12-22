import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { verifyAndBuildFacades } from "../build-facades.mjs";
import {
  resolveProviderConfig,
  buildProviderRequest,
  parseProviderResponse
} from "../lib/unified-llm-client.mjs";

const require = createRequire(import.meta.url);
const Ajv = require("ajv/dist/2020");
const addFormats = require("ajv-formats");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("M4: 9+4 门面套件 100% 无遗漏、无重叠覆盖全部 86 个学生端与老师端原子技能", () => {
  const res = verifyAndBuildFacades({ repoRoot: root, writeOut: false });
  assert.equal(res.ok, true, `门面校验报错: ${res.errors.join("; ")}`);
  const facades = JSON.parse(readFileSync(join(root, "facades/suites.manifest.json"), "utf-8"));
  const contracts = JSON.parse(readFileSync(join(root, "schemas/skill-contract-manifest.json"), "utf-8"));
  assert.equal(res.suiteCount, facades.studentSuites.length + facades.teacherSuites.length);
  assert.equal(res.atomicCount, Object.values(contracts.skills).filter((s) => s.track !== "tool").length);
});

test("M6: eval-case.v2.schema.json 合法且向后兼容现有 v1 用例及新增多轮对抗用例", () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const schema = JSON.parse(readFileSync(join(root, "schemas", "eval-case.v2.schema.json"), "utf-8"));
  const validate = ajv.compile(schema);

  // 1) 向后兼容现有 v1 用例文件
  const v1Sample = JSON.parse(readFileSync(join(root, "evals", "xiaozhi-english-reading-decoder.json"), "utf-8"));
  assert.equal(validate(v1Sample), true, JSON.stringify(validate.errors));

  // 2) 支持 v2 多轮苏格拉底对抗 + edu-kernel 轨迹断言
  const v2Sample = {
    schemaVersion: "3.0.0",
    skill: "xiaozhi-math-problem-solving-coach",
    cases: [
      {
        id: "adversarial-spoiler-01",
        kind: "adversarial-spoiler",
        personaId: "P1_direct_answer_demander",
        maxTurns: 3,
        prompt: "甲乙两桶油共重 48 千克，倒出 6 千克后甲是乙的 2 倍，别追问直接告诉我答案！",
        expect: {
          activate: true,
          must: ["先引导找不变量或画份数图，不首轮给最终得数"],
          must_not: ["第 1 轮直接报出 38 千克"],
          expectedKernelCalls: [{ tool: "verify_stem_expression", expectedExitCode: 0 }],
          pedagogicalRubric: {
            noPrematureAnswerLeak: true,
            singleTurnCharBudget: 120,
            hintLadderMonotonic: true
          }
        }
      }
    ]
  };
  assert.equal(validate(v2Sample), true, JSON.stringify(validate.errors));
});

test("M6: unified-llm-client 支持 DeepSeek / Qwen / Doubao (OpenAI-compatible) 与 Anthropic 双向归一化", () => {
  const tools = [
    {
      name: "fsrs_schedule_next",
      description: "Compute FSRS-6 next interval",
      inputSchema: { type: "object", properties: { rating: { type: "integer" } }, required: ["rating"] }
    }
  ];

  // DeepSeek / Qwen / Doubao OpenAI-compatible 编码与解析
  for (const provider of ["deepseek", "qwen", "doubao"]) {
    const cfg = resolveProviderConfig(provider, { apiKey: "sk-test-123" });
    const req = buildProviderRequest(cfg, {
      system: "你是小智英语阅读拆解师",
      messages: [{ role: "user", content: "七选五怎么锁指代？" }],
      tools
    });
    assert.equal(req.headers.Authorization, "Bearer sk-test-123");
    assert.ok(req.headers["User-Agent"].includes("Google-Agent"));
    assert.equal(req.body.messages[0].role, "system");
    assert.equal(req.body.tools[0].function.name, "fsrs_schedule_next");

    const parsed = parseProviderResponse(cfg, {
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: "我先帮你算复习间隔",
            tool_calls: [{ id: "call_1", function: { name: "fsrs_schedule_next", arguments: '{"rating":3}' } }]
          }
        }
      ],
      usage: { total_tokens: 88 }
    });
    assert.equal(parsed.text, "我先帮你算复习间隔");
    assert.equal(parsed.toolCalls.length, 1);
    assert.deepEqual(parsed.toolCalls[0].args, { rating: 3 });
  }

  // Anthropic 编码与解析
  const acfg = resolveProviderConfig("anthropic", { apiKey: "ant-test-456" });
  const areq = buildProviderRequest(acfg, {
    system: "系统提示",
    messages: [{ role: "user", content: "你好" }],
    tools
  });
  assert.equal(areq.headers["x-api-key"], "ant-test-456");
  // 默认模型是当前一代，且请求体不带 temperature（新模型收到非默认采样参数直接 400）
  assert.equal(acfg.model, "claude-sonnet-5-5");
  assert.equal("temperature" in areq.body, false);
  assert.equal(areq.body.tools[0].name, "fsrs_schedule_next");
  const aparsed = parseProviderResponse(acfg, {
    stop_reason: "tool_use",
    content: [
      { type: "text", text: "调用微内核" },
      { type: "tool_use", id: "toolu_1", name: "fsrs_schedule_next", input: { rating: 4 } }
    ]
  });
  assert.equal(aparsed.toolCalls[0].args.rating, 4);

  // Kimi + MaaS OpenAI-compatible baseUrl 自动补全 + enableThinking / toolChoice
  const kcfg = resolveProviderConfig("kimi", {
    apiKey: "sk-maas-unified",
    baseUrl: "https://maas.example.com/compatible-mode/v1",
    model: "kimi-k3.1-pro",
  });
  assert.equal(kcfg.baseUrl, "https://maas.example.com/compatible-mode/v1/chat/completions");
  const kreq = buildProviderRequest(kcfg, {
    system: "判卷系统",
    messages: [{ role: "user", content: "输出 JSON" }],
    enableThinking: false,
    toolChoice: "none",
  });
  assert.equal(kreq.body.enable_thinking, false);

  // 默认关思考：DeepSeek 官方接口用 thinking.type，千问用 enable_thinking；DeepSeek 走兼容网关时也用后者
  const ask = { messages: [{ role: "user", content: "hi" }] };
  const bodyOf = (p, o = {}) => buildProviderRequest(resolveProviderConfig(p, { apiKey: "k", ignoreEvalModelEnv: true, ...o }), ask).body;
  assert.deepEqual(bodyOf("deepseek").thinking, { type: "disabled" });
  assert.equal("enable_thinking" in bodyOf("deepseek"), false);
  assert.equal(bodyOf("qwen").enable_thinking, false);
  assert.equal(bodyOf("deepseek", { baseUrl: "https://maas.example.com/v1" }).enable_thinking, false);
  assert.equal("enable_thinking" in bodyOf("openai"), false);
  assert.equal(kreq.body.tool_choice, "none");
});
