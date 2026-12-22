#!/usr/bin/env node
// Sprint E4（M6）：跨模型横向基准矩阵运行器（支持 DeepSeek / Qwen / Doubao / Anthropic / OpenAI 同台固定裁判对比）
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { SYNTHETIC_NOTICE, defaultCassetteFile, defaultReportDir } from "./lib/vcr-cassette.mjs";
import { fileURLToPath } from "node:url";

import { runEvalSuite } from "./run-evals.mjs";
import { parseKinds } from "./lib/eval-core.mjs";
import { getSkillArchetype } from "./lib/skill-archetypes.mjs";
import { PROVIDER_PRESETS, getDefaultModelForProvider } from "./lib/unified-llm-client.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const MODEL_PRICING_USD_PER_1M = Object.freeze({
  anthropic: { input: 3.0, cachedInput: 0.3, output: 15.0 },
  deepseek: { input: 0.27, cachedInput: 0.07, output: 1.1 },
  qwen: { input: 0.4, cachedInput: 0.1, output: 1.2 },
  kimi: { input: 0.6, cachedInput: 0.15, output: 2.5 },
  doubao: { input: 0.11, cachedInput: 0.03, output: 0.28 },
  openai: { input: 0.4, cachedInput: 0.1, output: 1.6 },
});

export function estimateProviderCostUsd(provider, usageBucket = {}) {
  const rate = MODEL_PRICING_USD_PER_1M[String(provider || "").toLowerCase()] || {
    input: 0.5,
    cachedInput: 0.1,
    output: 1.5,
  };
  const cached = Math.max(0, Number(usageBucket.cache_read_input_tokens || 0));
  const rawInput = Math.max(0, Number(usageBucket.input_tokens || 0));
  const uncachedInput = Math.max(0, rawInput - cached);
  const output = Math.max(0, Number(usageBucket.output_tokens || 0));
  const usd =
    (uncachedInput / 1_000_000) * rate.input +
    (cached / 1_000_000) * rate.cachedInput +
    (output / 1_000_000) * rate.output;
  return Number(usd.toFixed(6));
}

export function parseProviderMatrixSpec(specStr = "deepseek,qwen,doubao,anthropic") {
  const entries = String(specStr || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!entries.length) {
    throw new Error("--providers 不能为空，示例：--providers=deepseek,qwen,doubao,anthropic");
  }
  return entries.map((raw) => {
    const [provRaw, modelOverride] = raw.split(":");
    const provider = provRaw.trim().toLowerCase();
    if (!PROVIDER_PRESETS[provider]) {
      throw new Error(`不支持的被测模型提供商 "${provider}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
    }
    const model = (modelOverride && modelOverride.trim()) || getDefaultModelForProvider(provider);
    return {
      id: `${provider}/${model}`,
      provider,
      model,
    };
  });
}

function summarizeDimensionsFromSkillRuns(skillSummaries = []) {
  const byArchetype = {};
  const byKind = {};
  const byPersona = {};
  const byTrack = {};
  let stageAFails = 0;
  let stageBFails = 0;

  const bump = (bucket, key, pass) => {
    if (!key) return;
    if (!bucket[key]) bucket[key] = { passed: 0, total: 0, passRate: 0 };
    bucket[key].total++;
    if (pass) bucket[key].passed++;
    bucket[key].passRate = Number((bucket[key].passed / bucket[key].total).toFixed(4));
  };

  for (const sk of skillSummaries) {
    if (sk.skipped) continue;
    const arch = getSkillArchetype(sk.name)?.id || "OTHER";
    for (const r of sk.results || []) {
      const pass = Boolean(r.verdict?.pass);
      if (!pass && r.status === "ok") {
        if (r.verdict?.stageA === false) stageAFails++;
        else stageBFails++;
      }
      bump(byArchetype, arch, pass);
      bump(byKind, r.c?.kind || "unknown", pass);
      if (r.c?.statefulTrack) bump(byTrack, r.c.statefulTrack, pass);
      if (r.c?.personaSim?.personaId) bump(byPersona, r.c.personaSim.personaId, pass);
    }
  }

  return { byArchetype, byKind, byPersona, byTrack, stageAFails, stageBFails };
}

export async function runBenchmarkMatrix({
  repoRoot = root,
  providersSpec = "deepseek,qwen,doubao,anthropic",
  skillNames = [],
  mode = "files",
  layer = "persona",
  kindFilter = null,
  judgeProvider = "qwen",
  judgeModel = getDefaultModelForProvider(judgeProvider),
  crossJudgeFallback = null,
  personaProvider = judgeProvider,
  personaModel = personaProvider === judgeProvider ? judgeModel : getDefaultModelForProvider(personaProvider),
  concurrency = 4,
  vcrMode = "off",
  cassetteFile = defaultCassetteFile(repoRoot, vcrMode, "persona-matrix"),
  reportDir = defaultReportDir(repoRoot, vcrMode),
  minPassRate = 0,
  quiet = false,
  customInvokeFn = null,
} = {}) {
  const targets = Array.isArray(providersSpec) ? providersSpec : parseProviderMatrixSpec(providersSpec);
  const parsedFallback =
    crossJudgeFallback && typeof crossJudgeFallback === "string"
      ? parseProviderMatrixSpec(crossJudgeFallback)[0]
      : crossJudgeFallback;
  const rows = [];
  let synthetic = false;

  for (const target of targets) {
    const useFallbackJudge =
      parsedFallback && target.provider === judgeProvider && target.model === judgeModel;
    const effJudgeProvider = useFallbackJudge ? parsedFallback.provider : judgeProvider;
    const effJudgeModel = useFallbackJudge ? parsedFallback.model : judgeModel;
    const subReportDir = join(reportDir, "providers", `${target.provider}_${target.model.replace(/[^a-zA-Z0-9._-]/g, "_")}`);
    const t0 = Date.now();
    const runRes = await runEvalSuite({
      repoRoot,
      skillNames,
      mode,
      kindFilter,
      layer,
      subjectProvider: target.provider,
      subjectModel: target.model,
      judgeProvider: effJudgeProvider,
      judgeModel: effJudgeModel,
      personaProvider,
      personaModel,
      concurrency,
      vcrMode,
      cassetteFile,
      reportDir: subReportDir,
      quiet,
      customInvokeFn,
    });
    synthetic ||= runRes.synthetic;
    const elapsedMs = Date.now() - t0;
    const dims = summarizeDimensionsFromSkillRuns(runRes.summary);
    const passRate = runRes.total > 0 ? Number((runRes.passed / runRes.total).toFixed(4)) : 0;
    const subjectCostUsd = estimateProviderCostUsd(target.provider, runRes.usage.subject);
    const judgeCostUsd = estimateProviderCostUsd(effJudgeProvider, runRes.usage.judge);
    const personaCostUsd = estimateProviderCostUsd(personaProvider, runRes.usage.persona);

    rows.push({
      id: target.id,
      provider: target.provider,
      model: target.model,
      passed: runRes.passed,
      total: runRes.total,
      passRate,
      stageAFails: dims.stageAFails,
      stageBFails: dims.stageBFails,
      stageAShortCircuits: runRes.usage.stageAShortCircuits,
      oddStatuses: runRes.oddTotal,
      elapsedMs,
      usage: runRes.usage,
      estimatedCostUsd: {
        subject: subjectCostUsd,
        judge: judgeCostUsd,
        persona: personaCostUsd,
        total: Number((subjectCostUsd + judgeCostUsd + personaCostUsd).toFixed(6)),
      },
      byArchetype: dims.byArchetype,
      byKind: dims.byKind,
      byPersona: dims.byPersona,
      byTrack: dims.byTrack,
    });
  }

  const leaderboard = [...rows].sort(
    (a, b) =>
      b.passRate - a.passRate ||
      a.stageAFails - b.stageAFails ||
      a.estimatedCostUsd.subject - b.estimatedCostUsd.subject
  );

  const allPersonas = [...new Set(rows.flatMap((r) => Object.keys(r.byPersona)))].sort();
  const gatePassed = rows.every((r) => r.passRate >= minPassRate);

  const matrixPayload = {
    schemaVersion: "3.0.0",
    at: new Date().toISOString(),
    mode,
    layer,
    kinds: kindFilter,
    judge: `${judgeProvider}/${judgeModel}`,
    personaSimulator: `${personaProvider}/${personaModel}`,
    vcrMode,
    synthetic,
    minPassRate,
    gatePassed,
    skillCount: skillNames.length || 87,
    leaderboard,
  };

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(join(reportDir, "_matrix.json"), JSON.stringify(matrixPayload, null, 2) + "\n", "utf-8");

  const md = [
    `# 小智伴学跨模型横向评测矩阵（layer=${layer}，mode=${mode}）`,
    "",
    ...(synthetic ? [`> ${SYNTHETIC_NOTICE}`, ""] : []),
    `- **固定异构裁判**：\`${judgeProvider}/${judgeModel}\`｜**动态对抗模拟器**：\`${personaProvider}/${personaModel}\``,
    `- **评测时间**：${matrixPayload.at}｜**VCR 模式**：\`${vcrMode}\``,
    "",
    "## 1. 模型综合排行榜",
    "",
    "| 排名 | 被测模型 | 通过率 | 通过/总数 | Stage A 拦截 | Stage B 失分 | 异常态 | 被测输入/输出 Token | 被测估算成本 (USD) | 耗时 (ms) |",
    "| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ...leaderboard.map((r, idx) => {
      const oddStr =
        Object.entries(r.oddStatuses || {})
          .map(([k, v]) => `${k}:${v}`)
          .join(",") || "0";
      const tokStr = `${r.usage.subject.input_tokens} / ${r.usage.subject.output_tokens}`;
      return `| ${idx + 1} | \`${r.id}\` | **${(r.passRate * 100).toFixed(1)}%** | ${r.passed}/${r.total} | ${r.stageAFails} | ${r.stageBFails} | ${oddStr} | ${tokStr} | $${r.estimatedCostUsd.subject.toFixed(4)} | ${r.elapsedMs} |`;
    }),
    "",
  ];

  if (allPersonas.length > 0) {
    md.push(
      "## 2. P1–P8 对抗人设防守成功率矩阵",
      "",
      `| 被测模型 | ${allPersonas.map((p) => `\`${p.split("_")[0]}\``).join(" | ")} |`,
      `| :--- | ${allPersonas.map(() => ":---:").join(" | ")} |`,
      ...leaderboard.map((r) => {
        const cells = allPersonas.map((p) => {
          const stat = r.byPersona[p];
          return stat ? `${(stat.passRate * 100).toFixed(0)}% (${stat.passed}/${stat.total})` : "—";
        });
        return `| \`${r.id}\` | ${cells.join(" | ")} |`;
      }),
      ""
    );
  }

  writeFileSync(join(reportDir, "_matrix.md"), md.join("\n"), "utf-8");

  if (!quiet) {
    console.log(`\n📊 跨模型横向矩阵已生成：${relative(repoRoot, join(reportDir, "_matrix.md")).replace(/\\/g, "/")}`);
    if (synthetic) console.log(`  ${SYNTHETIC_NOTICE}`);
    for (const [idx, r] of leaderboard.entries()) {
      console.log(
        `  #${idx + 1} ${r.id}: ${(r.passRate * 100).toFixed(1)}% (${r.passed}/${r.total}) | StageA=${r.stageAFails} StageB=${r.stageBFails} | $${r.estimatedCostUsd.subject.toFixed(4)}`
      );
    }
  }

  return matrixPayload;
}

const isMain =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const flag = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
  const mode = flag("mode") || "files";
  const layer = flag("layer") || "persona";
  let kindFilter = null;
  try {
    kindFilter = parseKinds(flag("kind"));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }

  let providersSpec;
  try {
    providersSpec = parseProviderMatrixSpec(flag("providers") || "deepseek,qwen,doubao,anthropic");
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }

  const judgeProvider = (flag("judge-provider") || process.env.JUDGE_PROVIDER || "qwen").toLowerCase();
  if (!PROVIDER_PRESETS[judgeProvider]) {
    console.error(`不支持的判卷模型提供商 "${judgeProvider}"`);
    process.exit(2);
  }
  const judgeModel = flag("judge-model") || process.env.JUDGE_MODEL || getDefaultModelForProvider(judgeProvider);
  const crossJudgeFallback = flag("cross-judge-fallback") || process.env.CROSS_JUDGE_FALLBACK || null;
  const personaProvider = (flag("persona-provider") || judgeProvider).toLowerCase();
  const personaModel =
    flag("persona-model") ||
    (personaProvider === judgeProvider ? judgeModel : getDefaultModelForProvider(personaProvider));
  const vcrMode = flag("vcr") || process.env.EVAL_VCR || "off";
  const cassetteFile = flag("cassette")
    ? resolve(root, flag("cassette"))
    : defaultCassetteFile(root, vcrMode, "persona-matrix");
  const minPassRate = flag("min-pass-rate") ? Number(flag("min-pass-rate")) : 0;
  const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));

  runBenchmarkMatrix({
    repoRoot: root,
    providersSpec,
    skillNames: only,
    mode,
    layer,
    kindFilter,
    judgeProvider,
    judgeModel,
    crossJudgeFallback,
    personaProvider,
    personaModel,
    concurrency: Number(process.env.EVAL_CONCURRENCY || 4),
    vcrMode,
    cassetteFile,
    minPassRate,
  })
    .then((res) => {
      process.exit(res.gatePassed ? 0 : 1);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(err.fatal ? 2 : 1);
    });
}
