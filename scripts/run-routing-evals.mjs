#!/usr/bin/env node
// L1 两级语义路由评测运行器（Sprint E1 增强版）：
// - 原生支持五大模型提供商（--provider=deepseek|qwen|doubao|openai|anthropic），移除单一 SDK 锁死与占位模型名
// - 支持 87 个原子技能路由评测（--scope=side|all）与 12 套 9+3 门面聚合套件路由评测（--facades）
// - 支持 VCR 磁带录制与零成本离线回放（--vcr=off|record|replay|auto）
// - 支持依赖图 + route_to 双向混淆邻居增量路由评测（--affected --since=origin/main）
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { listSkills, routingCandidates, scoreRouting, routable, NONE } from "./lib/eval-core.mjs";
import { invokeUnifiedLLM, PROVIDER_PRESETS, getDefaultModelForProvider, normalizeUsage } from "./lib/unified-llm-client.mjs";
import { VcrCassetteStore } from "./lib/vcr-cassette.mjs";
import { resolveAffectedEvalSkills } from "./lib/affected-evals.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COORDINATOR = "xiaozhi-skill-coordinator";
const FATAL_STATUS = new Set([400, 401, 402, 403, 404]);

export function loadFacadeSuiteCandidates(repoRoot = root) {
  const manifestPath = join(repoRoot, "facades", "suites.manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
  const allSuites = [...(manifest.studentSuites || []), ...(manifest.teacherSuites || [])];
  const atomicToSuite = new Map();
  const candidates = [];
  for (const st of allSuites) {
    candidates.push({
      name: st.suiteId,
      side: st.side,
      description: `${st.displayName}：${st.summary}`,
      atomicSkills: st.atomicSkills,
    });
    for (const ak of st.atomicSkills || []) {
      atomicToSuite.set(ak, st.suiteId);
    }
  }
  return { candidates, atomicToSuite };
}

function buildRouterSystemText(cands) {
  const list = cands.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return (
    `你是一个装了下面这些技能的 AI 助手。平台现在只给了你每个技能的 name 和 description，技能正文要选中之后才会加载。\n` +
    `用户发来一句话。判断你会加载哪一个技能来处理它：只能选一个；如果没有任何技能该接（闲聊、超出这些技能的范围、或者该直接回答），选 "${NONE}"。\n` +
    `按 description 写明的触发条件和转交说明来判断，不要因为话题沾边就选。\n` +
    `只输出合法 JSON 对象，格式严格为：{"skill": "<候选技能名或 ${NONE}>", "reason": "<一句话理由>"}\n\n` +
    `<技能清单>\n${list}\n</技能清单>`
  );
}

function parseRouterJson(rawText, allowedSet) {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(match ? match[0] : cleaned);
  if (!parsed || typeof parsed.skill !== "string") {
    return { odd: "JSON 缺少 skill 字符串字段" };
  }
  if (!allowedSet.has(parsed.skill)) {
    return { odd: `选出了不在候选集中的技能 "${parsed.skill}"` };
  }
  return { skill: parsed.skill, reason: String(parsed.reason || "") };
}

export async function runRoutingEvalSuite({
  repoRoot = root,
  skillNames = [],
  scope = "side",
  facadeMode = false,
  provider = "anthropic",
  model = getDefaultModelForProvider(provider),
  concurrency = 8,
  vcrMode = "off",
  cassetteFile = join(repoRoot, "evals", "cassettes", "routing-runs.cassette.json"),
  reportDir = join(repoRoot, "evals", "report"),
  quiet = false,
  customInvokeFn = null,
} = {}) {
  const vcr = new VcrCassetteStore({ mode: vcrMode, cassetteFile });
  let anthropicClient = null;
  const getAnthropic = () => (anthropicClient ||= new Anthropic({ maxRetries: 4 }));

  const skills = listSkills(repoRoot);
  const facadeInfo = facadeMode ? loadFacadeSuiteCandidates(repoRoot) : null;

  const usage = {
    calls: 0,
    input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: 0,
  };

  function stopIfFatal(e) {
    if (e?.code === "VCR_CACHE_MISS") {
      if (!quiet) console.error(`\n\n${e.message}`);
      throw e;
    }
    const isFatalAnthropic = e instanceof Anthropic.APIError && FATAL_STATUS.has(e.status);
    const isFatalHttp = e?.status && FATAL_STATUS.has(e.status);
    const isMissingCreds = /Could not resolve authentication|缺少 .* 的 API Key/i.test(String(e?.message || ""));
    if (!isFatalAnthropic && !isFatalHttp && !isMissingCreds) return;
    if (!quiet) {
      console.error(`\n\n调用 API 失败，停止运行：${e.message}`);
      console.error(`请检查 ${provider} 的 API Key 环境变量与模型名（当前 ${provider}/${model}）。`);
    }
    const fatal = new Error(e.message);
    fatal.fatal = true;
    throw fatal;
  }

  async function routeSingle(cands, c) {
    const user =
      (c.role ? `（说话人：${c.role === "unknown" ? "未确认，学生与家长共用会话" : c.role}）\n` : "") +
      (c.context ? `【前情】${c.context}\n\n` : "") +
      c.input;
    const sysText = buildRouterSystemText(cands);
    const allowedSet = new Set([...cands.map((s) => s.name), NONE]);
    const messages = [{ role: "user", content: user }];

    const resp = await vcr.intercept(
      { role: "router", provider, model, system: sysText, messages, tools: [] },
      async () => {
        if (customInvokeFn) {
          return customInvokeFn({ role: "router", provider, model, system: sysText, messages, cands });
        }
        if (provider !== "anthropic") {
          const out = await invokeUnifiedLLM(
            provider,
            { system: sysText, messages, maxTokens: 512, temperature: 0 },
            { model, ignoreEvalModelEnv: true }
          );
          return { text: out.text, stop_reason: out.stopReason || "end_turn", usage: out.usage };
        }
        const r = await getAnthropic().messages.create({
          model,
          max_tokens: 1024,
          temperature: 0,
          system: [{ type: "text", cache_control: { type: "ephemeral" }, text: sysText }],
          messages,
        });
        return {
          text: (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""),
          stop_reason: r.stop_reason,
          usage: r.usage,
        };
      }
    );

    usage.calls++;
    const normU = normalizeUsage(resp.usage || {});
    for (const k of Object.keys(usage)) if (k !== "calls") usage[k] += normU[k] || 0;

    if (resp.stop_reason && resp.stop_reason !== "end_turn" && resp.stop_reason !== "stop") {
      return { odd: resp.stop_reason === "refusal" ? "拒答" : `没有正常结束（${resp.stop_reason}）` };
    }
    try {
      return parseRouterJson(resp.text, allowedSet);
    } catch {
      return { odd: "输出不是合法 JSON：" + String(resp.text || "").slice(0, 80) };
    }
  }

  // ---- 收集用例 ----
  const jobs = [];
  for (const s of skills) {
    if (facadeMode && s.side === "tools") continue;
    if (skillNames.length && !skillNames.includes(s.name)) continue;
    const ef = join(repoRoot, "evals", `${s.name}.json`);
    if (!existsSync(ef)) continue;
    for (const c of JSON.parse(readFileSync(ef, "utf-8")).cases.filter(routable)) {
      if (facadeMode) {
        // 门面模式下，同套门面内部原子子技能之间的 no-trigger 属于二级路由而非顶层套件排斥，仅测跨套件与正触发
        const ownerSuite = facadeInfo.atomicToSuite.get(s.name);
        const targetSuite = c.expect.route_to ? facadeInfo.atomicToSuite.get(c.expect.route_to) || null : null;
        if (!c.expect.activate && targetSuite === ownerSuite) continue;
      }
      jobs.push({ skill: s.name, c });
    }
  }

  if (!jobs.length) {
    throw new Error("没有可跑的 trigger / no-trigger 路由用例");
  }

  if (!quiet) {
    console.log(
      `路由评测（${facadeMode ? "12 门面套件层" : "87 原子技能层"}）：${jobs.length} 条用例（${new Set(jobs.map((j) => j.skill)).size} 个 SKILL），被测 ${provider}/${model}，候选范围 ${scope}，并发 ${concurrency}，VCR=${vcrMode}`
    );
    console.log(`（. 选对  m 没选中  l 被别的技能抢走  S 本技能抢了不该接的  o 去了别处  E 出错）\n`);
  }

  const MARK = { correct: ".", missed: "m", lost: "l", stolen: "S", other: "o", error: "E" };
  const results = [];
  let next = 0;

  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      let outcome = "error",
        chosen = null,
        reason = "";
      try {
        let cands;
        let expectedSelf = job.skill;
        let evalCopy = job.c;

        if (facadeMode) {
          const selfSkill = skills.find((x) => x.name === job.skill);
          expectedSelf = facadeInfo.atomicToSuite.get(job.skill);
          const wantSuite = job.c.expect.route_to ? facadeInfo.atomicToSuite.get(job.c.expect.route_to) || null : null;
          cands =
            scope === "all"
              ? facadeInfo.candidates
              : facadeInfo.candidates.filter((fc) => fc.side === selfSkill.side || fc.name === wantSuite);
          evalCopy = { ...job.c, expect: { ...job.c.expect, route_to: wantSuite } };
        } else {
          cands = routingCandidates(skills, job.skill, job.c.expect.route_to, scope);
        }

        const got = await routeSingle(cands, job.c);
        if (got.odd) reason = got.odd;
        else {
          chosen = got.skill;
          reason = got.reason;
          outcome = scoreRouting(evalCopy, expectedSelf, chosen);
        }
      } catch (e) {
        stopIfFatal(e);
        reason = "调用失败（已重试）：" + e.message;
      }
      results.push({ ...job, outcome, chosen, reason });
      if (!quiet) process.stdout.write(MARK[outcome]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  vcr.flush();
  if (!quiet) console.log("\n");

  // ---- 汇总 ----
  const per = new Map();
  const blank = () => ({ trigger: 0, triggerOk: 0, noTrigger: 0, noTriggerOk: 0, stolen: 0, lost: 0, missed: 0, other: 0, error: 0 });
  for (const r of results) {
    const keyName = facadeMode ? facadeInfo.atomicToSuite.get(r.skill) : r.skill;
    const p = per.get(keyName) || per.set(keyName, blank()).get(keyName);
    if (r.outcome === "error") {
      p.error++;
      continue;
    }
    if (r.c.expect.activate) {
      p.trigger++;
      if (r.outcome === "correct") p.triggerOk++;
      else p[r.outcome]++;
    } else {
      p.noTrigger++;
      if (r.outcome === "correct") p.noTriggerOk++;
      else p[r.outcome]++;
    }
  }
  const total = blank();
  for (const p of per.values()) for (const k of Object.keys(total)) total[k] += p[k];
  const pct = (a, b) => (b ? `${a}/${b}（${Math.round((100 * a) / b)}%）` : "—");

  const pairs = new Map();
  for (const r of results) {
    if (r.outcome === "correct" || r.outcome === "error") continue;
    const want = facadeMode
      ? r.c.expect.activate
        ? facadeInfo.atomicToSuite.get(r.skill)
        : r.c.expect.route_to == null
          ? NONE
          : facadeInfo.atomicToSuite.get(r.c.expect.route_to) || NONE
      : r.c.expect.activate
        ? r.skill
        : r.c.expect.route_to == null
          ? NONE
          : r.c.expect.route_to;
    const key = `${want} → ${r.chosen}`;
    pairs.set(key, (pairs.get(key) || 0) + 1);
  }
  const toCoordinator = results.filter((r) => r.chosen === COORDINATOR && r.outcome !== "correct").length;

  const reportPrefix = facadeMode ? "_routing_facades" : "_routing";
  const md = [
    `# ${facadeMode ? "门面套件（9+3）" : "原子技能"}路由评测结果`,
    "",
    `被测 ${provider}/${model}，候选范围 ${scope}，${results.length} 条用例。`,
    "",
    `- 该接的接住了：${pct(total.triggerOk, total.trigger)}；没选中任何技能 ${total.missed}，被别的技能抢走 ${total.lost}`,
    `- 不该接的去对了地方：${pct(total.noTriggerOk, total.noTrigger)}；**被本技能抢了 ${total.stolen}**，去了别处 ${total.other}`,
    ...(!facadeMode ? [`- 选了协调器（${COORDINATOR}）而期望不是它：${toCoordinator} 条`] : []),
    ...(total.error ? [`- 出错未计入：${total.error} 条`] : []),
    "",
    "## 最常见的混淆（期望 → 实际）",
    "",
    ...[...pairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, n]) => `- ${n} 次：${k}`),
    "",
    `## 各${facadeMode ? "门面套件" : "技能"}`,
    "",
    "| 名称 | 该接的接住 | 不该接的去对 | 抢了不该接的 | 被抢走 | 没选中 | 去了别处 |",
    "|---|---|---|---|---|---|---|",
    ...[...per.entries()]
      .sort((a, b) => b[1].stolen + b[1].lost + b[1].missed - (a[1].stolen + a[1].lost + a[1].missed) || a[0].localeCompare(b[0]))
      .map(([n, p]) => `| ${n} | ${p.triggerOk}/${p.trigger} | ${p.noTriggerOk}/${p.noTrigger} | ${p.stolen} | ${p.lost} | ${p.missed} | ${p.other} |`),
    "",
    "## 没选对的用例",
    "",
  ];
  for (const r of results.filter((r) => r.outcome !== "correct").sort((a, b) => a.skill.localeCompare(b.skill) || a.c.id.localeCompare(b.c.id))) {
    const want = r.c.expect.activate ? r.skill : r.c.expect.route_to == null ? NONE : r.c.expect.route_to;
    md.push(`- **${r.skill} / ${r.c.id}**（${r.outcome}）「${r.c.input}」期望 ${want}，选了 ${r.chosen ?? "—"}：${r.reason}`);
  }

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(join(reportDir, `${reportPrefix}.md`), md.join("\n") + "\n");
  writeFileSync(
    join(reportDir, `${reportPrefix}.json`),
    JSON.stringify(
      {
        provider,
        model,
        facadeMode,
        scope,
        vcrMode,
        vcrStats: vcr.stats,
        at: new Date().toISOString(),
        usage,
        total,
        toCoordinator,
        perSkill: Object.fromEntries(per),
        confusions: Object.fromEntries(pairs),
        cases: results.map((r) => ({ skill: r.skill, id: r.c.id, outcome: r.outcome, chosen: r.chosen, reason: r.reason })),
      },
      null,
      2
    ) + "\n"
  );

  if (!quiet) {
    console.log(
      `该接的接住 ${pct(total.triggerOk, total.trigger)}；不该接的去对 ${pct(total.noTriggerOk, total.noTrigger)}；本技能抢了不该接的 ${total.stolen} 条${total.error ? `；出错 ${total.error} 条` : ""}`
    );
    console.log(
      `用量：${usage.calls} 次调用，输入 ${usage.input_tokens} + 缓存读取 ${usage.cache_read_input_tokens} token，输出 ${usage.output_tokens} token`
    );
    console.log(`报告在 evals/report/${reportPrefix}.md`);
  }

  const allExact = !(total.error || total.stolen || total.lost || total.missed || total.other);
  return { allExact, total, usage, vcrStats: vcr.stats, results };
}

const isMain =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const flag = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
  const scope = flag("scope") || "side";
  if (!["side", "all"].includes(scope)) {
    console.error(`--scope 只能是 side 或 all，收到：${scope}`);
    process.exit(2);
  }
  const provider = (flag("provider") || process.env.EVAL_PROVIDER || "anthropic").toLowerCase();
  if (!PROVIDER_PRESETS[provider]) {
    console.error(`--provider 不支持 "${provider}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
    process.exit(2);
  }
  const model = flag("model") || process.env.EVAL_MODEL || getDefaultModelForProvider(provider);
  const facadeMode = process.argv.includes("--facades");
  const vcrMode = flag("vcr") || process.env.EVAL_VCR || "off";
  const cassetteFile = flag("cassette")
    ? resolve(root, flag("cassette"))
    : join(root, "evals", "cassettes", "routing-runs.cassette.json");

  let only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  if (process.argv.includes("--affected") && !only.length) {
    const sinceRef = flag("since") || "HEAD~1";
    const aff = resolveAffectedEvalSkills(root, { baseRef: sinceRef, includeNeighbors: true });
    if (!aff.targetSkills.length) {
      console.log(`✅ 增量路由评测（基准 ${sinceRef}）：0 个技能发生变化，无需重跑。`);
      process.exit(0);
    }
    only = aff.targetSkills;
    console.log(
      `🔍 增量路由评测（基准 ${sinceRef}）：直接变更 [${aff.directSkills.join(", ")}] + 关联混淆邻居 [${aff.neighborSkills.join(", ")}]（共 ${only.length} 个技能）`
    );
  }

  runRoutingEvalSuite({
    repoRoot: root,
    skillNames: only,
    scope,
    facadeMode,
    provider,
    model,
    concurrency: Number(process.env.EVAL_CONCURRENCY || 8),
    vcrMode,
    cassetteFile,
  })
    .then(({ allExact }) => {
      process.exit(allExact ? 0 : 1);
    })
    .catch((err) => {
      process.exit(err.fatal ? 2 : 1);
    });
}
