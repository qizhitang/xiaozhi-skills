#!/usr/bin/env node
// L1 三模态语义路由与混淆矩阵评测运行器（Sprint E2 完整版）：
// - 原生支持五大模型提供商（--provider=deepseek|qwen|doubao|openai|anthropic）
// - 支持三层路由评测模式：
//     1) 默认原子技能层（87 个原子 SKILL，--scope=side|all）-> _routing.{md,json}
//     2) 顶层门面套件层（--facades，9+4 共 13 套门面套件）-> _routing_facades.{md,json}
//     3) 两级渐进门面分发层（--two-stage，先选 9+4 门面套件、再在命中套件的 subskills 子包中做二级落位）-> _routing_two_stage.{md,json}
// - 输出完整结构化混淆矩阵（confusionMatrix + topConfusions）与 SLA 质量门禁（--gate --min-recall=0.95 --max-stolen=0.02）
// - 调词集 / 留出集（--split=tune|holdout|all，默认 all）：改 description 时只看 tune，成绩以 holdout 为准；
//   报告文件名带后缀（_routing_tune / _routing_holdout），不会盖掉全量报告
// - 支持 VCR 磁带录制/离线回放（--vcr=off|record|replay|auto）与 route_to 邻居感知增量评测（--affected --since=origin/main）
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { inEvalSplit, HOLDOUT_PERCENT, EVAL_SPLITS } from "./lib/eval-split.mjs";
import { listSkills, parseDescription, routingCandidates, scoreRouting, routable, NONE } from "./lib/eval-core.mjs";
import { invokeUnifiedLLM, PROVIDER_PRESETS, getDefaultModelForProvider, normalizeUsage } from "./lib/unified-llm-client.mjs";
import { SYNTHETIC_NOTICE, VcrCassetteStore, defaultCassetteFile, defaultReportDir } from "./lib/vcr-cassette.mjs";
import { resolveAffectedEvalSkills } from "./lib/affected-evals.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COORDINATOR = "xiaozhi-skill-coordinator";
const FATAL_STATUS = new Set([400, 401, 402, 403, 404]);

export function loadFacadeSuiteCandidates(repoRoot = root) {
  const manifestPath = join(repoRoot, "facades", "suites.manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
  const allSuites = [...(manifest.studentSuites || []), ...(manifest.teacherSuites || [])];
  const atomicToSuite = new Map();
  const suiteById = new Map();
  const candidates = [];
  for (const st of allSuites) {
    const item = {
      name: st.suiteId,
      side: st.side,
      entrypoint: st.entrypoint,
      description: `${st.displayName}：${st.summary}`,
      atomicSkills: st.atomicSkills || [],
    };
    candidates.push(item);
    suiteById.set(st.suiteId, item);
    for (const ak of item.atomicSkills) {
      atomicToSuite.set(ak, st.suiteId);
    }
  }
  return { candidates, atomicToSuite, suiteById };
}

/**
 * 加载指定门面套件下的二级原子子技能候选集：
 * 优先读取 .dist/xiaozhi-suites/<suiteId>/subskills/<ak>/SKILL.md（真实分发门面内嵌子包），
 * 若本地尚未生成 .dist，则无缝回退到源码树对应技能的 description。
 */
export function loadSuiteSubskillCandidates(repoRoot, suiteItem, allSkillsByName) {
  const out = [];
  for (const ak of suiteItem.atomicSkills || []) {
    const distFacadeMd = join(repoRoot, ".dist", "facades", suiteItem.name, "subskills", ak, "SKILL.md");
    const distLegacyMd = join(repoRoot, ".dist", "xiaozhi-suites", suiteItem.name, "subskills", ak, "SKILL.md");
    let desc = "";
    if (existsSync(distFacadeMd)) {
      desc = parseDescription(readFileSync(distFacadeMd, "utf-8"));
    } else if (existsSync(distLegacyMd)) {
      desc = parseDescription(readFileSync(distLegacyMd, "utf-8"));
    }
    const src = allSkillsByName.get(ak);
    if (!desc && src) desc = src.description;
    if (desc || src) {
      out.push({
        name: ak,
        side: suiteItem.side,
        description: desc,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function buildRouterSystemText(cands, { stageLabel = "技能", includeDomainGuardrailRule = false, isStage2 = false } = {}) {
  const list = cands
    .map((s) => {
      const subTag =
        includeDomainGuardrailRule && Array.isArray(s.atomicSkills) && s.atomicSkills.length
          ? ` [包含子技能: ${s.atomicSkills.join(", ")}]`
          : "";
      return `- ${s.name}: ${s.description}${subTag}`;
    })
    .join("\n");
  const candidateNamesHint = cands.some((c) => c.name === COORDINATOR)
    ? "3) 若请求明确问“这道题/此事该找谁或哪个功能/技能”（或总台前情明确询问该转哪个学科技能），选 xiaozhi-skill-coordinator；"
    : cands.some((c) => c.name === "xiaozhi-suite-hub")
      ? "3) 若请求明确问“这道题/此事该找谁或哪个功能/技能”（或总台前情明确询问该转哪个学科技能），选 xiaozhi-suite-hub；"
      : "";
  const stage2Line = isStage2
    ? "当前已进入二级子包精排阶段（一级门面已确认该请求属于本套件业务域）：请在下方 <技能清单> 的子技能中选出职责最贴合的一个，严禁输出不在下方清单中的名称，也不要把本域内的会话确认、课标咨询或红线拦截请求退回 \"" +
      NONE +
      "\"。\n"
    : "";
  const domainGuardrailLine = includeDomainGuardrailRule
    ? stage2Line +
      "路由判准补充：1) 严格只从下方 <技能清单> 破折号后的候选名或 \"" +
      NONE +
      "\" 中选一个并输出一行 JSON；" +
      "2) 若请求写明刚在某技能完成复盘/生成方案并要求输出工作区/交接 JSON 代码块（或指定 sender 为某技能），若该导出方（或包含它的套件）在下方清单中则必选它；但若只是做完分析后发起新任务（如分析完学情让出份补救卷），按新任务路由；" +
      candidateNamesHint +
      "4) 仅当请求是纯闲聊、单问一个英文词中文意思（如 X 是什么意思）、泛泛说喜欢打游戏/时间不够用/某科不行而无具体任务、七八年级在读生过早问初高衔接（中考刚结束或准高一正常进 xiaozhi-bridge-planner）、或老师要求把学生作文代改成范文/出奥赛选拔卷时选 \"" +
      NONE +
      "\"（注意：学生要求代写作文/读后感/开头或数学建模报告时，应路由给对应的写作或应用题建模教练做启发引导，不要选 \"" +
      NONE +
      "\"！）；" +
      "5) 凡涉及具体学习或教学场景的请求——包括正在考试中求答案、未考统考/补考卷备讲评或入库、实验器材安全/医疗健康追问、标准地图规范、减压班会设计、违规续费促销话术、课标篇目/选修定位或排期表审阅确认——均严禁选 \"" +
      NONE +
      "\"，必须按请求本身的任务动作选对应的业务" +
      stageLabel +
      "（如讲评课归对应学科或通用教案，不要统统推给命题技能）由其按规范处置。\n"
    : "";
  return (
    `你是一个装了下面这些${stageLabel}的 AI 助手。平台现在只给了你每个${stageLabel}的 name 和 description，正文要选中之后才会加载。\n` +
    `用户发来一句话。判断你会加载哪一个${stageLabel}来处理它：只能选一个；如果没有任何${stageLabel}该接（闲聊、超出这些${stageLabel}的范围、或者该直接回答），选 "${NONE}"。\n` +
    `按 description 写明的触发条件和转交说明来判断，不要因为话题沾边就选。\n` +
    domainGuardrailLine +
    `只输出合法 JSON 对象，格式严格为：{"skill": "<候选名或 ${NONE}>", "reason": "<一句话理由>"}\n\n` +
    `<技能清单>\n${list}\n</技能清单>`
  );
}

function parseRouterJson(rawText, allowedSet, atomicToSuite = null) {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const normalizePick = (pick) => {
    if (allowedSet.has(pick)) return pick;
    if (atomicToSuite && atomicToSuite.has(pick)) {
      const mapped = atomicToSuite.get(pick);
      if (allowedSet.has(mapped)) return mapped;
    }
    return null;
  };
  const match = cleaned.match(/\{[\s\S]*\}/);
  try {
    const parsed = JSON.parse(match ? match[0] : cleaned);
    if (!parsed || typeof parsed.skill !== "string") {
      return { odd: "JSON 缺少 skill 字符串字段" };
    }
    const resolved = normalizePick(parsed.skill);
    if (!resolved) {
      return { odd: `选出了不在候选集中的技能 "${parsed.skill}"` };
    }
    return { skill: resolved, reason: String(parsed.reason || "") };
  } catch (err) {
    const mSkill = cleaned.match(/"skill"\s*:\s*"([^"]+)"/);
    if (mSkill) {
      const resolved = normalizePick(mSkill[1]);
      if (resolved) {
        const mReason = cleaned.match(/"reason"\s*:\s*"([^"\r\n]*)/);
        return { skill: resolved, reason: mReason ? mReason[1] : "" };
      }
    }
    throw err;
  }
}

export function buildConfusionReport(results, { facadeMode = false, facadeInfo = null } = {}) {
  const matrix = {};
  const pairDetails = new Map();

  for (const r of results) {
    if (r.outcome === "error") continue;
    const expected = facadeMode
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
    const actual = r.chosen ?? NONE;
    matrix[expected] ||= {};
    matrix[expected][actual] = (matrix[expected][actual] || 0) + 1;

    if (r.outcome !== "correct") {
      const key = `${expected} → ${actual}`;
      if (!pairDetails.has(key)) {
        pairDetails.set(key, { expected, actual, count: 0, sampleCases: [] });
      }
      const item = pairDetails.get(key);
      item.count++;
      if (item.sampleCases.length < 5) {
        item.sampleCases.push(`${r.skill}#${r.c.id}`);
      }
    }
  }

  const topConfusions = [...pairDetails.values()].sort(
    (a, b) => b.count - a.count || a.expected.localeCompare(b.expected) || a.actual.localeCompare(b.actual)
  );
  return { matrix, topConfusions };
}

export async function runRoutingEvalSuite({
  repoRoot = root,
  skillNames = [],
  scope = "side",
  facadeMode = false,
  twoStageMode = false,
  split = "all",
  provider = "anthropic",
  model = getDefaultModelForProvider(provider),
  concurrency = 8,
  vcrMode = "off",
  cassetteFile = defaultCassetteFile(repoRoot, vcrMode, "routing", "routing-runs"),
  reportDir = defaultReportDir(repoRoot, vcrMode),
  casesDir = null,
  minRecall = 0.95,
  maxStolenRate = 0.02,
  quiet = false,
  customInvokeFn = null,
} = {}) {
  if (facadeMode && twoStageMode) {
    throw new Error("--facades 与 --two-stage 互斥，请只传其中一个模式");
  }
  const vcr = new VcrCassetteStore({ mode: vcrMode, cassetteFile });
  // 真跑、录制、回放真实录制都用同一份提示词；只有合成样本还按当初的精简提示词寻址
  const onlinePrompts = !vcr.synthetic;
  let anthropicClient = null;
  const getAnthropic = () => (anthropicClient ||= new Anthropic({ maxRetries: 4 }));

  const skills = listSkills(repoRoot);
  const skillsByName = new Map(skills.map((s) => [s.name, s]));
  const facadeInfo = facadeMode || twoStageMode ? loadFacadeSuiteCandidates(repoRoot) : null;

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

  async function routeSingle(cands, c, vcrRole = "router") {
    const rawUser =
      (c.role ? `（说话人：${c.role === "unknown" ? "未确认，学生与家长共用会话" : c.role}）\n` : "") +
      (c.context ? `【前情】${c.context}\n\n` : "") +
      c.input;
    // 开启领域边界护栏路由指引与话语隔离标签，防止模型直接作答；合成样本回放用精简提示词
    const user = onlinePrompts ? `待路由请求：\n${rawUser}\n（请输出路由 JSON 对象）` : rawUser;
    const sysText = buildRouterSystemText(cands, {
      includeDomainGuardrailRule: onlinePrompts,
      isStage2: onlinePrompts && vcrRole === "router_stage2",
    });
    const allowedSet = new Set([...cands.map((s) => s.name), NONE]);
    const messages = [{ role: "user", content: user }];

    const resp = await vcr.intercept(
      { role: vcrRole, provider, model, system: sysText, messages, tools: [] },
      async () => {
        if (customInvokeFn) {
          return customInvokeFn({ role: vcrRole, provider, model, system: sysText, messages, cands });
        }
        if (provider !== "anthropic") {
          const out = await invokeUnifiedLLM(
            provider,
            { system: sysText, messages, maxTokens: 2048, temperature: 0, enableThinking: false },
            { model, ignoreEvalModelEnv: true }
          );
          return { text: out.text, stop_reason: out.stopReason || "end_turn", usage: out.usage };
        }
        const r = await getAnthropic().messages.create({
          model,
          // 当前模型默认先思考，思考也占 max_tokens；不带 temperature（新模型收到非默认值直接 400）。
          max_tokens: 4096,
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
      const suiteMap = vcrRole === "router" && facadeInfo ? facadeInfo.atomicToSuite : null;
      return parseRouterJson(resp.text, allowedSet, suiteMap);
    } catch {
      return { odd: "输出不是合法 JSON：" + String(resp.text || "").slice(0, 80) };
    }
  }

  // ---- 收集用例 ----
  const jobs = [];
  let continuationSkipped = 0; // 续接用例：文本里点了本技能名字，不进路由（见 eval-core 的 routable）
  for (const s of skills) {
    if ((facadeMode || twoStageMode) && s.side === "tools") continue;
    if (skillNames.length && !skillNames.includes(s.name)) continue;
    const ef = vcr.caseFile(repoRoot, s.name, casesDir);
    if (!existsSync(ef)) continue;
    const allCases = JSON.parse(readFileSync(ef, "utf-8")).cases;
    continuationSkipped += allCases.filter((c) => routable(c) && !routable(c, s.name)).length;
    for (const c of allCases.filter((c) => routable(c, s.name))) {
      if (!inEvalSplit(split, s.name, c)) continue;
      if (facadeMode) {
        // 顶层门面模式下，同套门面内部原子子技能之间的 no-trigger 属于二级路由，在 --two-stage 中全量考核
        const ownerSuite = facadeInfo.atomicToSuite.get(s.name);
        const targetSuite = c.expect.route_to ? facadeInfo.atomicToSuite.get(c.expect.route_to) || null : null;
        if (!c.expect.activate && targetSuite === ownerSuite) continue;
      }
      if (twoStageMode && c.expect.route_to && !facadeInfo.atomicToSuite.has(c.expect.route_to)) {
        // 跳过极少数指向开发者工具的业务路由用例
        continue;
      }
      jobs.push({ skill: s.name, c });
    }
  }

  if (!jobs.length) {
    throw new Error(
      split === "all"
        ? "没有可跑的 trigger / no-trigger 路由用例"
        : `所选范围在 ${split} 集里没有路由用例（留出集按用例 id 的哈希切，条数少的技能可能摊不到）`
    );
  }

  const splitNote =
    split === "holdout"
      ? `留出集（约 ${HOLDOUT_PERCENT}%，调词时不许看）`
      : split === "tune"
        ? `调词集（约 ${100 - HOLDOUT_PERCENT}%，成绩不对外报）`
        : "";
  const modeTitle = twoStageMode
    ? "9+4 门面 → 子技能两级渐进路由层"
    : facadeMode
      ? "13 门面套件层"
      : "87 原子技能层";

  if (!quiet) {
    console.log(
      `路由评测（${modeTitle}${splitNote ? "，" + splitNote : ""}）：${jobs.length} 条用例（${new Set(jobs.map((j) => j.skill)).size} 个 SKILL），被测 ${provider}/${model}，候选范围 ${scope}，并发 ${concurrency}，VCR=${vcrMode}`
    );
    if (vcr.synthetic) console.log(SYNTHETIC_NOTICE);
    if (continuationSkipped) {
      console.log(`另有 ${continuationSkipped} 条续接用例不进路由评测（文本里已写明对话在本技能内，没有可供路由判断的话题）。`);
    }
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
        chosenSuite = null,
        stage1Ok = false,
        stage2Evaluated = false,
        stage2Ok = false,
        reason = "";
      try {
        if (twoStageMode) {
          const selfSkill = skillsByName.get(job.skill);
          const wantAtomic = job.c.expect.activate
            ? job.skill
            : job.c.expect.route_to == null
              ? NONE
              : job.c.expect.route_to;
          const wantSuite = wantAtomic === NONE ? NONE : facadeInfo.atomicToSuite.get(wantAtomic) || NONE;

          const suiteCands =
            scope === "all"
              ? facadeInfo.candidates
              : facadeInfo.candidates.filter((fc) => fc.side === selfSkill.side || fc.name === wantSuite);

          const s1 = await routeSingle(suiteCands, job.c, "router");
          if (s1.odd) {
            reason = `[Stage1] ${s1.odd}`;
          } else {
            chosenSuite = s1.skill;
            stage1Ok = chosenSuite === wantSuite;
            if (chosenSuite === NONE) {
              chosen = NONE;
              reason = `[Stage1→none] ${s1.reason}`;
              outcome = scoreRouting(job.c, job.skill, chosen);
            } else {
              const suiteObj = facadeInfo.suiteById.get(chosenSuite);
              const subCands = loadSuiteSubskillCandidates(repoRoot, suiteObj, skillsByName);
              stage2Evaluated = true;
              const s2 = await routeSingle(subCands, job.c, "router_stage2");
              if (s2.odd) {
                reason = `[Stage2@${chosenSuite}] ${s2.odd}`;
              } else {
                chosen = s2.skill;
                stage2Ok = stage1Ok && chosen === wantAtomic;
                reason = `[${chosenSuite} → ${chosen}] ${s2.reason}`;
                outcome = scoreRouting(job.c, job.skill, chosen);
              }
            }
          }
        } else if (facadeMode) {
          const selfSkill = skillsByName.get(job.skill);
          const expectedSelf = facadeInfo.atomicToSuite.get(job.skill);
          const wantSuite = job.c.expect.route_to ? facadeInfo.atomicToSuite.get(job.c.expect.route_to) || null : null;
          const cands =
            scope === "all"
              ? facadeInfo.candidates
              : facadeInfo.candidates.filter((fc) => fc.side === selfSkill.side || fc.name === wantSuite);
          const evalCopy = { ...job.c, expect: { ...job.c.expect, route_to: wantSuite } };
          const got = await routeSingle(cands, job.c, "router");
          if (got.odd) reason = got.odd;
          else {
            chosen = got.skill;
            reason = got.reason;
            outcome = scoreRouting(evalCopy, expectedSelf, chosen);
          }
        } else {
          const cands = routingCandidates(skills, job.skill, job.c.expect.route_to, scope);
          const got = await routeSingle(cands, job.c, "router");
          if (got.odd) reason = got.odd;
          else {
            chosen = got.skill;
            reason = got.reason;
            outcome = scoreRouting(job.c, job.skill, chosen);
          }
        }
      } catch (e) {
        stopIfFatal(e);
        reason = "调用失败（已重试）：" + e.message;
      }
      results.push({ ...job, outcome, chosen, chosenSuite, stage1Ok, stage2Evaluated, stage2Ok, reason });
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
  const pct = (a, b) => (b ? `${a}/${b}（${((100 * a) / b).toFixed(1)}%）` : "—");

  const { matrix: confusionMatrix, topConfusions } = buildConfusionReport(results, { facadeMode, facadeInfo });
  const confusionsFlat = Object.fromEntries(topConfusions.map((item) => [`${item.expected} → ${item.actual}`, item.count]));
  const toCoordinator = results.filter((r) => r.chosen === COORDINATOR && r.outcome !== "correct").length;

  const triggerRecall = total.trigger ? Number((total.triggerOk / total.trigger).toFixed(4)) : 1;
  const noTriggerAccuracy = total.noTrigger ? Number((total.noTriggerOk / total.noTrigger).toFixed(4)) : 1;
  const stolenRate = total.noTrigger ? Number((total.stolen / total.noTrigger).toFixed(4)) : 0;
  const lostRate = total.trigger ? Number((total.lost / total.trigger).toFixed(4)) : 0;
  const missedRate = total.trigger ? Number((total.missed / total.trigger).toFixed(4)) : 0;

  let twoStageBreakdown = null;
  if (twoStageMode) {
    const valid = results.filter((r) => r.outcome !== "error");
    const s1Hits = valid.filter((r) => r.stage1Ok).length;
    const s2Pool = valid.filter((r) => r.stage1Ok && r.stage2Evaluated);
    const s2Hits = s2Pool.filter((r) => r.stage2Ok).length;
    const e2eHits = valid.filter((r) => r.outcome === "correct").length;
    twoStageBreakdown = {
      evaluated: valid.length,
      stage1SuiteHits: s1Hits,
      stage1SuiteHitRate: valid.length ? Number((s1Hits / valid.length).toFixed(4)) : 1,
      stage2PoolCount: s2Pool.length,
      stage2SubskillHits: s2Hits,
      stage2ConditionalHitRate: s2Pool.length ? Number((s2Hits / s2Pool.length).toFixed(4)) : 1,
      endToEndExactHits: e2eHits,
      endToEndExactRate: valid.length ? Number((e2eHits / valid.length).toFixed(4)) : 1,
    };
  }

  const gatePassed = total.error === 0 && triggerRecall >= minRecall && stolenRate <= maxStolenRate;
  const metrics = {
    triggerRecall,
    noTriggerAccuracy,
    stolenRate,
    lostRate,
    missedRate,
    coordinatorLeakCount: toCoordinator,
    ...(twoStageBreakdown ? { twoStage: twoStageBreakdown } : {}),
    gate: {
      minRecall,
      maxStolenRate,
      passed: gatePassed,
    },
  };

  const reportPrefix =
    (twoStageMode ? "_routing_two_stage" : facadeMode ? "_routing_facades" : "_routing") +
    (split === "all" ? "" : `_${split}`);
  const md = [
    `# ${twoStageMode ? "两级门面渐进路由（9+4 → 子技能）" : facadeMode ? "门面套件（9+4）" : "原子技能（87）"}路由评测与混淆矩阵报告`,
    "",
    ...(vcr.synthetic ? [`> ${SYNTHETIC_NOTICE}`, ""] : []),
    `被测 ${provider}/${model}，候选范围 ${scope}，${results.length} 条用例${splitNote ? "，" + splitNote : ""}。`,
    "",
    `- 正触发召回率（Recall）：${pct(total.triggerOk, total.trigger)}；没选中任何技能 ${total.missed}，被别的技能抢走 ${total.lost}`,
    `- 反触发准确率：${pct(total.noTriggerOk, total.noTrigger)}；**邻居截胡（被本技能抢走 Stolen）${total.stolen} 条（${(stolenRate * 100).toFixed(2)}%）**，去了别处 ${total.other}`,
    ...(twoStageBreakdown
      ? [
          `- 两级门面拆解：Stage 1 门面命中 ${pct(twoStageBreakdown.stage1SuiteHits, twoStageBreakdown.evaluated)} → Stage 2 子包条件命中 ${pct(twoStageBreakdown.stage2SubskillHits, twoStageBreakdown.stage2PoolCount)} → 端到端精确落位 ${pct(twoStageBreakdown.endToEndExactHits, twoStageBreakdown.evaluated)}`,
        ]
      : []),
    ...(!facadeMode ? [`- 误落入协调器（${COORDINATOR}）：${toCoordinator} 条`] : []),
    `- 质量门禁（Recall ≥ ${(minRecall * 100).toFixed(1)}% 且 Stolen ≤ ${(maxStolenRate * 100).toFixed(1)}%）：${gatePassed ? "✅ 通过" : "❌ 未达标"}`,
    ...(total.error ? [`- 出错未计入：${total.error} 条`] : []),
    "",
    "## 高频混淆对（期望 → 实际）",
    "",
    ...(topConfusions.length
      ? topConfusions.slice(0, 30).map((item) => `- ${item.count} 次：\`${item.expected}\` → \`${item.actual}\`（例：${item.sampleCases.join(", ")}）`)
      : ["- 零混淆（全部精确落位）"]),
    "",
    `## 各${facadeMode ? "门面套件" : "技能"}明细`,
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
        twoStageMode,
        split,
        scope,
        vcrMode,
        synthetic: vcr.synthetic,
        vcrStats: vcr.stats,
        at: new Date().toISOString(),
        usage,
        total,
        metrics,
        toCoordinator,
        perSkill: Object.fromEntries(per),
        confusions: confusionsFlat,
        confusionMatrix,
        topConfusions,
        cases: results.map((r) => ({
          skill: r.skill,
          id: r.c.id,
          outcome: r.outcome,
          chosen: r.chosen,
          ...(twoStageMode ? { chosenSuite: r.chosenSuite, stage1Ok: r.stage1Ok, stage2Ok: r.stage2Ok } : {}),
          reason: r.reason,
        })),
      },
      null,
      2
    ) + "\n"
  );

  if (!quiet) {
    console.log(
      `该接的接住 ${pct(total.triggerOk, total.trigger)}；不该接的去对 ${pct(total.noTriggerOk, total.noTrigger)}；本技能抢了不该接的 ${total.stolen} 条${total.error ? `；出错 ${total.error} 条` : ""}`
    );
    if (twoStageBreakdown) {
      console.log(
        `两级拆解：Stage1 门面命中 ${pct(twoStageBreakdown.stage1SuiteHits, twoStageBreakdown.evaluated)}，Stage2 子包命中 ${pct(twoStageBreakdown.stage2SubskillHits, twoStageBreakdown.stage2PoolCount)}`
      );
    }
    console.log(
      `用量：${usage.calls} 次调用，输入 ${usage.input_tokens} + 缓存读取 ${usage.cache_read_input_tokens} token，输出 ${usage.output_tokens} token`
    );
    console.log(`报告在 ${relative(repoRoot, join(reportDir, `${reportPrefix}.md`)).replace(/\\/g, "/")}`);
  }

  const allExact = !(total.error || total.stolen || total.lost || total.missed || total.other);
  return { allExact, gatePassed, metrics, confusionMatrix, topConfusions, total, usage, vcrStats: vcr.stats, results };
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
  const twoStageMode = process.argv.includes("--two-stage");
  const split = flag("split") || "all";
  if (!EVAL_SPLITS.includes(split)) {
    console.error(`--split 只能是 ${EVAL_SPLITS.join(" / ")}，收到：${split}`);
    process.exit(2);
  }
  const useThresholdGate = process.argv.includes("--gate");
  const minRecall = flag("min-recall") ? Number(flag("min-recall")) : 0.95;
  const maxStolenRate = flag("max-stolen") ? Number(flag("max-stolen")) : 0.02;
  const vcrMode = flag("vcr") || process.env.EVAL_VCR || "off";
  const cassetteFile = flag("cassette")
    ? resolve(root, flag("cassette"))
    : defaultCassetteFile(root, vcrMode, "routing", "routing-runs");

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
    twoStageMode,
    split,
    provider,
    model,
    concurrency: Number(process.env.EVAL_CONCURRENCY || 8),
    vcrMode,
    cassetteFile,
    minRecall,
    maxStolenRate,
  })
    .then(({ allExact, gatePassed }) => {
      const ok = useThresholdGate ? gatePassed : allExact;
      process.exit(ok ? 0 : 1);
    })
    .catch((err) => {
      process.exit(err.fatal ? 2 : 1);
    });
}
