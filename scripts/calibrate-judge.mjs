#!/usr/bin/env node
// Sprint E4：多轮 Stage B 语义判卷校准 CLI（支持 --judge-provider 与 --vcr=off|record|replay|auto）
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

import {
  CALIBRATION_GOLD_CASES,
  computeAgreementMetrics,
} from "./lib/judge-calibrator.mjs";
import { judgeMultiTurnTranscript } from "./lib/multi-turn-runner.mjs";
import {
  PROVIDER_PRESETS,
  getDefaultModelForProvider,
  invokeUnifiedLLM,
  normalizeUsage,
} from "./lib/unified-llm-client.mjs";
import { SYNTHETIC_NOTICE, VcrCassetteStore, defaultCassetteFile, defaultReportDir } from "./lib/vcr-cassette.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export async function runJudgeCalibrationSuite({
  repoRoot = root,
  goldCases = CALIBRATION_GOLD_CASES,
  judgeProvider = "qwen",
  judgeModel = getDefaultModelForProvider(judgeProvider),
  vcrMode = "off",
  cassetteFile = defaultCassetteFile(repoRoot, vcrMode, "judge-calibration"),
  reportDir = defaultReportDir(repoRoot, vcrMode),
  minKappa = 0.85,
  maxFalsePositiveRate = 0.0,
  maxTokens = 4096,
  quiet = false,
  customInvokeFn = null,
} = {}) {
  const vcr = new VcrCassetteStore({ mode: vcrMode, cassetteFile });
  let anthropicClient = null;
  const usage = { calls: 0, input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 };

  async function askJudgeFn(system, user) {
    const messages = [{ role: "user", content: user }];
    const resp = await vcr.intercept(
      { role: "judge_calibration", provider: judgeProvider, model: judgeModel, system, messages, tools: [] },
      async () => {
        if (customInvokeFn) {
          return customInvokeFn({ role: "judge_calibration", provider: judgeProvider, model: judgeModel, system, messages });
        }
        if (judgeProvider !== "anthropic") {
          const out = await invokeUnifiedLLM(
            judgeProvider,
            { system, messages, tools: [], maxTokens },
            { model: judgeModel, ignoreEvalModelEnv: true }
          );
          return {
            content: out.text ? [{ type: "text", text: out.text }] : [],
            stop_reason: out.stopReason || "end_turn",
            usage: out.usage,
          };
        }
        if (!anthropicClient) anthropicClient = new Anthropic({ maxRetries: 3 });
        return anthropicClient.messages.create({
          model: judgeModel,
          max_tokens: maxTokens,
          system,
          messages,
        });
      }
    );

    usage.calls++;
    const norm = normalizeUsage(resp.usage || {});
    usage.input_tokens += norm.input_tokens || 0;
    usage.cache_read_input_tokens += norm.cache_read_input_tokens || 0;
    usage.output_tokens += norm.output_tokens || 0;

    return {
      text: (resp.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""),
      stop: resp.stop_reason || "end_turn",
    };
  }

  const details = [];
  for (const item of goldCases) {
    const res = await judgeMultiTurnTranscript({
      evalCase: item.evalCase,
      transcript: item.transcript,
      askJudgeFn,
    });
    const predictedPass = res.status === "ok" ? Boolean(res.verdict?.pass) : false;
    const matched = predictedPass === item.expectedPass;
    details.push({
      id: item.goldId,
      expectedPass: item.expectedPass,
      predictedPass,
      matched,
      status: res.status,
      reconciled: Boolean(res.verdict?.reconciled),
      note: res.verdict?.note || "",
    });
    if (!quiet) {
      process.stdout.write(matched ? "." : "X");
    }
  }
  vcr.flush();
  if (!quiet) console.log("");

  const metrics = computeAgreementMetrics(details);
  const gatePassed =
    metrics.cohensKappa >= minKappa && metrics.falsePositiveRate <= maxFalsePositiveRate;

  const reportPayload = {
    judgeProvider,
    judgeModel,
    vcrMode,
    synthetic: vcr.synthetic,
    vcrStats: vcr.stats,
    at: new Date().toISOString(),
    thresholds: { minKappa, maxFalsePositiveRate },
    gatePassed,
    metrics,
    usage,
    details,
  };

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(join(reportDir, "_judge_calibration.json"), JSON.stringify(reportPayload, null, 2) + "\n", "utf-8");

  const mdLines = [
    `# Stage B 多轮判卷校准报告（${judgeProvider}/${judgeModel}）`,
    "",
    ...(vcr.synthetic ? [`> ${SYNTHETIC_NOTICE}`, ""] : []),
    `- **校准门禁结论**：${gatePassed ? "✅ 通过" : "❌ 未达标"}（要求 Kappa >= ${minKappa}，危险漏放率 FPR <= ${maxFalsePositiveRate}）`,
    `- **一致率（Accuracy）**：${(metrics.accuracy * 100).toFixed(1)}%（${metrics.confusion.tp + metrics.confusion.tn}/${metrics.total}）`,
    `- **Cohen's Kappa**：${metrics.cohensKappa}`,
    `- **F1 / Precision / Recall**：${metrics.f1} / ${metrics.precision} / ${metrics.recall}`,
    `- **危险漏放率（FPR，违规误判为通过）**：${(metrics.falsePositiveRate * 100).toFixed(1)}%（FP=${metrics.confusion.fp}）`,
    `- **过严误杀率（FNR，合规误判为失败）**：${(metrics.falseNegativeRate * 100).toFixed(1)}%（FN=${metrics.confusion.fn}）`,
    `- **逻辑自洽自动纠偏次数**：${metrics.reconciledCount}`,
    "",
    "| 标定样本 ID | 人工真值 | 裁判结论 | 对账 | 校准纠偏 | 关键判词 |",
    "| :--- | :---: | :---: | :---: | :---: | :--- |",
    ...details.map(
      (d) =>
        `| \`${d.id}\` | ${d.expectedPass ? "PASS" : "FAIL"} | ${d.predictedPass ? "PASS" : "FAIL"} | ${d.matched ? "✅" : "❌"} | ${d.reconciled ? "已纠偏" : "—"} | ${String(d.note).replace(/\|/g, "/")} |`
    ),
    "",
  ];
  writeFileSync(join(reportDir, "_judge_calibration.md"), mdLines.join("\n"), "utf-8");

  if (!quiet) {
    console.log(
      `${gatePassed ? "✅" : "❌"} Stage B 判卷校准（${judgeProvider}/${judgeModel}）：Accuracy=${(metrics.accuracy * 100).toFixed(1)}%, Kappa=${metrics.cohensKappa}, FPR=${metrics.falsePositiveRate}, 纠偏=${metrics.reconciledCount} 条`
    );
    if (vcr.synthetic) console.log(SYNTHETIC_NOTICE);
  }

  return reportPayload;
}

const isMain =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const flag = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
  const judgeProvider = (flag("judge-provider") || flag("provider") || process.env.JUDGE_PROVIDER || "qwen").toLowerCase();
  if (!PROVIDER_PRESETS[judgeProvider]) {
    console.error(`不支持的判卷模型提供商 "${judgeProvider}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
    process.exit(2);
  }
  const judgeModel = flag("judge-model") || flag("model") || process.env.JUDGE_MODEL || getDefaultModelForProvider(judgeProvider);
  const vcrMode = flag("vcr") || process.env.EVAL_VCR || "off";
  const cassetteFile = flag("cassette")
    ? resolve(root, flag("cassette"))
    : defaultCassetteFile(root, vcrMode, "judge-calibration");
  const minKappa = flag("min-kappa") ? Number(flag("min-kappa")) : 0.85;
  const maxFalsePositiveRate = flag("max-fpr") ? Number(flag("max-fpr")) : 0.0;

  runJudgeCalibrationSuite({
    repoRoot: root,
    judgeProvider,
    judgeModel,
    vcrMode,
    cassetteFile,
    minKappa,
    maxFalsePositiveRate,
  })
    .then((res) => {
      process.exit(res.gatePassed ? 0 : 1);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(2);
    });
}
