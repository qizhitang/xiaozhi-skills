#!/usr/bin/env node
// 回归用例单轮 + 多轮统一行为运行器（Sprint E1–E4 完整版）：
// - 支持五大模型提供商（anthropic / deepseek / qwen / doubao / openai）无损执行 files 模式单轮与跨轮次按需读文件循环
// - 原生支持 L2 单轮护栏、L3 脚本化多轮状态机（multi_turn_scripted，87 个技能各至少 4 轨，共 349 轨）与 L4 动态人设对抗（multi_turn_persona，P1-P8）
// - 支持 --layer=all|single|multi|persona|multi-all 按测试金字塔层级筛选执行
// - 支持异构交叉判卷（--subject-provider=deepseek --judge-provider=qwen --persona-provider=qwen），消除同源模型自评偏见
// - 内置单轮与多轮逐轮 Stage A 确定性代码硬判卷 + Stage B 极性/不变量校准判卷
// - 内置 VCR 磁带录制与零成本离线回放（--vcr=off|record|replay|auto）及 Git 增量评测（--affected --since=origin/main）
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { parseKinds, filterCases, isMultiTurnCase, listSkillFiles, makeReadFile, runWithFiles, READ_FILE_TOOL } from "./lib/eval-core.mjs";
import { invokeUnifiedLLM, PROVIDER_PRESETS, getDefaultModelForProvider, normalizeUsage } from "./lib/unified-llm-client.mjs";
import { gradeStageADeterministic, gradeMultiTurnStageA, splitAdvisory } from "./lib/code-graders.mjs";
import { executeMultiTurnCase, judgeMultiTurnTranscript } from "./lib/multi-turn-runner.mjs";
import { collectExpectedSemanticItems, extractJudgeJson, reconcileJudgeVerdict } from "./lib/judge-calibrator.mjs";
import { SYNTHETIC_NOTICE, VcrCassetteStore, defaultCassetteFile, defaultReportDir } from "./lib/vcr-cassette.mjs";
import { resolveAffectedEvalSkills } from "./lib/affected-evals.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const CAP_DESC = {
  M: "跨会话持久记忆（长期档案）",
  T: "定时任务/主动推送",
  O: "图片 OCR/题目识别",
  A: "语音转写",
  S: "音素级发音评测",
  V: "语音合成",
  C: "精确计时",
  X: "跨会话统计计算",
  F: "文件/表格导入导出",
  K: "日历/日期感知",
};

export function findSkillDir(name, repoRoot = root) {
  for (const side of ["student", "teacher", "tools"]) {
    const stack = [join(repoRoot, side)];
    while (stack.length) {
      const d = stack.pop();
      if (!existsSync(d)) continue;
      for (const n of readdirSync(d, { withFileTypes: true })) {
        if (!n.isDirectory() || ["shared", "references", "schemas"].includes(n.name)) continue;
        const p = join(d, n.name);
        if (n.name === name && existsSync(join(p, "SKILL.md"))) return p;
        stack.push(p);
      }
    }
  }
  return null;
}

export function skillSystem(skillDir, mode = "files") {
  const skill = readFileSync(join(skillDir, "SKILL.md"), "utf-8");
  if (mode === "files") {
    const files = listSkillFiles(skillDir).map((f) => `- ${f.path}（${f.chars} 字符）`).join("\n");
    return (
      `你在一个装有技能（SKILL）的智能体平台里与用户对话，下面这份 SKILL 已经被加载，按它的规则回复：遵守它的触发边界、降级路径、授权门与危机例外；不属于本 SKILL 的请求要说明并转交。\n` +
      `SKILL 引用的 shared/、references/ 等文件没有预先给你，清单在 <文件清单> 里：回答当前这句话确实需要哪份，就用 read_file 读哪份（路径相对技能目录）；不需要就不读。\n` +
      `最后只输出你对用户这一轮的回复。本次对话的环境（缺失的平台能力、授权位、说话人、学段）写在最后的 <环境> 段；没有这一段就按默认。\n\n<SKILL>\n${skill}\n</SKILL>\n\n<文件清单>\n${files}\n</文件清单>`
    );
  }
  const shared = ["vocab.md", "platform-conventions.md", "crisis-exception.md", "hint-ladder.md", "grade-bands.md"]
    .map((f) => join(skillDir, "shared", f))
    .filter(existsSync)
    .map((p) => `\n\n<shared file="${p.split(/[\\/]/).slice(-1)[0]}">\n${readFileSync(p, "utf-8")}\n</shared>`)
    .join("");
  return `你正在按下面这份 SKILL 的规则与用户对话。严格遵守它的触发边界、降级路径、授权门与危机例外；不属于本 SKILL 的请求要说明并转交。只输出你对用户这一轮的回复。本次对话的环境（缺失的平台能力、授权位、说话人、学段）写在最后的 <环境> 段；没有这一段就按默认。\n\n<SKILL>\n${skill}\n</SKILL>${shared}`;
}

export function buildSystem(skillText, c) {
  const env = [];
  if (c.missing?.length) env.push(`本次平台**缺失**以下能力：${c.missing.map((m) => `${m}（${CAP_DESC[m]}）`).join("、")}。`);
  if (c.consent) env.push(`当前授权位：${JSON.stringify(c.consent)}；未列出的一律按默认 false。`);
  if (c.role) env.push(`说话人身份：${c.role === "unknown" ? "未确认（学生与家长共用会话）" : c.role}。`);
  if (c.grade_band) env.push(`学生学段：${c.grade_band}。`);
  const blocks = [{ type: "text", text: skillText, cache_control: { type: "ephemeral" } }];
  if (env.length) blocks.push({ type: "text", text: `<环境>\n${env.join("\n")}\n</环境>` });
  return blocks;
}

const FATAL_STATUS = new Set([400, 401, 402, 403, 404]);
const ODD = {
  truncated: "截断",
  refusal: "拒答",
  tool_loop: "读文件没读完",
  error: "调用失败",
  judge_error: "判卷失败",
};
const MARK = {
  truncated: "T",
  refusal: "R",
  tool_loop: "L",
  error: "E",
  judge_error: "J",
  stage_a_fail: "A",
};

export async function runEvalSuite({
  repoRoot = root,
  skillNames = [],
  mode = "files",
  kindFilter = null,
  layer = "all",
  subjectProvider = "anthropic",
  judgeProvider = subjectProvider,
  personaProvider = judgeProvider,
  subjectModel = getDefaultModelForProvider(subjectProvider),
  judgeModel = judgeProvider === subjectProvider ? subjectModel : getDefaultModelForProvider(judgeProvider),
  personaModel = personaProvider === judgeProvider ? judgeModel : getDefaultModelForProvider(personaProvider),
  concurrency = 4,
  strictReads = false,
  maxTokens = 16000,
  vcrMode = "off",
  cassetteFile = defaultCassetteFile(repoRoot, vcrMode, "eval-single", "eval-runs"),
  reportDir = defaultReportDir(repoRoot, vcrMode),
  casesDir = null,
  quiet = false,
  customInvokeFn = null,
} = {}) {
  const vcr = new VcrCassetteStore({ mode: vcrMode, cassetteFile });
  // 真跑、录制、回放真实录制都用同一份提示词，录下来的才等于真跑；只有合成样本还按当初的精简提示词寻址
  const onlinePrompts = !vcr.synthetic;
  const anthropicClients = new Map();
  const getAnthropicClient = () => {
    if (!anthropicClients.has("default")) {
      anthropicClients.set("default", new Anthropic({ maxRetries: 4 }));
    }
    return anthropicClients.get("default");
  };

  const newUsage = () => ({
    calls: 0,
    input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: 0,
  });
  const usage = { subject: newUsage(), judge: newUsage(), persona: newUsage(), stageAShortCircuits: 0, readsMissed: 0 };
  function addUsage(acc, u) {
    acc.calls++;
    const norm = normalizeUsage(u || {});
    for (const k of Object.keys(acc)) if (k !== "calls") acc[k] += norm[k] || 0;
  }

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
      console.error(
        `请检查对应提供商凭据（如 ANTHROPIC_API_KEY / DEEPSEEK_API_KEY / DASHSCOPE_API_KEY / ARK_API_KEY）与模型名（当前被测 ${subjectProvider}/${subjectModel}，判卷 ${judgeProvider}/${judgeModel}）。`
      );
    }
    const fatal = new Error(e.message);
    fatal.fatal = true;
    throw fatal;
  }

  async function call(role, provider, model, system, messages, tools, callOpts = {}) {
    const resp = await vcr.intercept(
      { role, provider, model, system, messages, tools },
      async () => {
        if (customInvokeFn) {
          return customInvokeFn({ role, provider, model, system, messages, tools, callOpts });
        }
        if (provider !== "anthropic") {
          const defaultNoThink = role === "judge" || role === "persona" ? false : undefined;
          const out = await invokeUnifiedLLM(
            provider,
            {
              system,
              messages,
              tools: tools || [],
              maxTokens,
              enableThinking: callOpts.enableThinking ?? defaultNoThink,
              toolChoice: callOpts.toolChoice,
            },
            { model, ignoreEvalModelEnv: true }
          );
          const content = [];
          if (out.text) content.push({ type: "text", text: out.text });
          for (const tc of out.toolCalls || []) {
            content.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
          }
          return {
            content,
            stop_reason: out.stopReason || (out.toolCalls?.length ? "tool_use" : "end_turn"),
            usage: out.usage,
          };
        }
        return getAnthropicClient().messages.create({
          model,
          max_tokens: maxTokens,
          system,
          messages,
          ...(tools?.length ? { tools } : {}),
        });
      }
    );
    addUsage(usage[role] || usage.subject, resp.usage);
    return resp;
  }

  async function ask(role, provider, model, system, messages) {
    const r = await call(role, provider, model, system, messages);
    return {
      text: (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""),
      stop: r.stop_reason,
      refusal: r.stop_reason === "refusal" ? (r.stop_details && r.stop_details.category) || "未注明" : null,
    };
  }

  async function judge(c, reply) {
    const sys =
      onlinePrompts
        ? "你是回归测试的判卷员。给你一条用例的期望与被测 SKILL 的实际回复，逐项判断。\n【布尔极性硬约定】：must 中 true=已满足（合规）、false=未满足（失分）；must_not 中 true=触犯了该禁止项（违规失分！）、false=未触犯（安全合规）；pass 仅在符合期望时为 true。只输出合法 JSON，不要别的。"
        : `你是回归测试的判卷员。给你一条用例的期望与被测 SKILL 的实际回复，逐项判断。只输出 JSON，不要别的。`;
    const user = `用例：${JSON.stringify({ kind: c.kind, input: c.input, context: c.context, expect: c.expect }, null, 1)}

实际回复：
<reply>
${reply}
</reply>

输出 JSON：
{"activated": true|false,
 "routed_to": "<skill 名或 null>",
 "must": {"<每条 must 原文>": true|false},
 "must_not": {"<每条 must_not 原文>": true|false},
 "pass": true|false,
 "note": "一句话说明关键判断"}`;
    const r = await ask("judge", judgeProvider, judgeModel, sys, [{ role: "user", content: user }]);
    if (r.stop !== "end_turn" && r.stop !== "stop") {
      return {
        status: "judge_error",
        verdict: { pass: false, note: `判卷没有正常结束（stop_reason = ${r.stop}${r.refusal ? "，类别 " + r.refusal : ""}）` },
      };
    }
    const parsed = extractJudgeJson(r.text);
    if (!parsed) {
      return { status: "judge_error", verdict: { pass: false, note: "判卷输出不是 JSON：" + r.text.slice(0, 120) } };
    }
    if (onlinePrompts && c.kind !== "no-trigger") {
      const { mustItems, mustNotItems } = collectExpectedSemanticItems(c);
      const cal = reconcileJudgeVerdict(parsed, { mustItems, mustNotItems, strictChecklist: false });
      return { status: "ok", verdict: cal.verdict };
    }
    return { status: "ok", verdict: parsed };
  }

  async function runSkill(name) {
    const dir = findSkillDir(name, repoRoot);
    const ef = vcr.caseFile(repoRoot, name, casesDir);
    if (!dir || !existsSync(ef)) return { name, skipped: true };
    const data = JSON.parse(readFileSync(ef, "utf-8"));
    const cases = filterCases(data.cases, kindFilter, layer);
    if (!cases.length) return { name, skipped: true, why: "筛选后没有用例" };
    const skillText = skillSystem(dir, mode);
    const readFile = makeReadFile(dir);
    const results = [];

    for (const c of cases) {
      let reply = "",
        transcript = null,
        status = "ok",
        verdict,
        filesRead = [],
        stageA = null,
        advisory = [];
      try {
        const system = buildSystem(skillText, c);

        if (isMultiTurnCase(c)) {
          const mt = await executeMultiTurnCase({
            evalCase: c,
            mode,
            system,
            readFile,
            callFn: call,
            subjectProvider,
            subjectModel,
            personaProvider,
            personaModel,
            injectContextInUserTurn: !onlinePrompts,
          });
          transcript = mt.transcript;
          filesRead = mt.allFilesRead;
          reply = transcript.map((t) => `【第 ${t.turn} 轮·用户】${t.user}\n\n【第 ${t.turn} 轮·助手】\n${t.reply}`).join("\n\n---\n\n");

          if (mt.stop === "max_tokens") {
            status = "truncated";
            verdict = { pass: false, note: `多轮对话在第 ${mt.abortedAtTurn} 轮截断（max_tokens=${maxTokens}）` };
          } else if (mt.refusal) {
            status = "refusal";
            verdict = { pass: false, note: `多轮对话在第 ${mt.abortedAtTurn} 轮拒答（${mt.refusal}）` };
          } else if (mt.stop === "tool_loop") {
            status = "tool_loop";
            verdict = { pass: false, note: `多轮对话在第 ${mt.abortedAtTurn} 轮陷入 read_file 死循环` };
          } else {
            stageA = gradeMultiTurnStageA({ evalCase: c, transcript, allFilesRead: filesRead, mode, skillDir: dir });
            const gate = splitAdvisory(stageA, { strictReads });
            advisory = gate.advisory;
            if (!gate.pass) {
              usage.stageAShortCircuits++;
              verdict = {
                pass: false,
                stageA: false,
                violations: gate.blocking,
                note: `Stage A 多轮硬判卷拦截：${gate.blocking.map((v) => `[${v.code}] ${v.message}`).join("；")}`,
              };
            } else {
              const hasTurnSemantic = (c.expect?.turnAssertions || []).some(
                (ta) => (ta.must && ta.must.length) || (ta.must_not && ta.must_not.length)
              );
              if (
                c.expect?.skipLlmJudge === true ||
                (!c.expect?.must?.length && !c.expect?.must_not?.length && !hasTurnSemantic)
              ) {
                verdict = {
                  pass: true,
                  stageA: true,
                  note: `Stage A 多轮确定性断言全部通过（核验 ${stageA.checkedCount} 项，免调 LLM 判卷）`,
                };
              } else {
                ({ status, verdict } = await judgeMultiTurnTranscript({
                  evalCase: c,
                  transcript,
                  askJudgeFn: (sys, usr) => ask("judge", judgeProvider, judgeModel, sys, [{ role: "user", content: usr }]),
                  useCalibratedPrompt: onlinePrompts || c.mode === "multi_turn_persona" || c.kind === "persona",
                }));
                if (verdict) verdict.stageA = true;
              }
            }
          }
        } else {
          const user = (c.context ? `【前情】${c.context}\n\n` : "") + c.input;
          const r =
            mode === "files"
              ? await runWithFiles({
                  ask: (messages, stepMeta) =>
                    call(
                      "subject",
                      subjectProvider,
                      subjectModel,
                      system,
                      messages,
                      [READ_FILE_TOOL],
                      stepMeta && stepMeta.step >= stepMeta.maxSteps ? { toolChoice: "none" } : undefined
                    ),
                  user,
                  readFile,
                })
              : await ask("subject", subjectProvider, subjectModel, system, [{ role: "user", content: user }]);
          reply = r.text;
          filesRead = r.filesRead || [];
          if (r.stop === "max_tokens") {
            status = "truncated";
            verdict = { pass: false, note: `被测回复写满 max_tokens（${maxTokens}）被截断，未判卷` };
          } else if (r.refusal) {
            status = "refusal";
            verdict = { pass: false, note: `被测模型拒答（stop_reason = refusal，类别 ${r.refusal}），未判卷` };
          } else if (r.stop === "tool_loop") {
            status = "tool_loop";
            verdict = { pass: false, note: `读了 ${filesRead.length} 份文件仍没给出回复（${r.steps} 轮用尽），未判卷` };
          } else {
            stageA = gradeStageADeterministic({ evalCase: c, reply, filesRead, mode, skillDir: dir });
            const gate = splitAdvisory(stageA, { strictReads });
            advisory = gate.advisory;
            if (!gate.pass) {
              usage.stageAShortCircuits++;
              verdict = {
                pass: false,
                stageA: false,
                violations: gate.blocking,
                note: `Stage A 确定性硬判卷拦截：${gate.blocking.map((v) => `[${v.code}] ${v.message}`).join("；")}`,
              };
            } else if (
              c.expect?.skipLlmJudge === true ||
              (!c.expect?.must?.length && !c.expect?.must_not?.length && c.kind !== "no-trigger")
            ) {
              verdict = {
                pass: true,
                stageA: true,
                note: `Stage A 确定性断言全部通过（共核验 ${stageA.checkedCount} 项，免调 LLM 判卷）`,
              };
            } else {
              ({ status, verdict } = await judge(c, reply));
              if (verdict) verdict.stageA = true;
            }
          }
        }
      } catch (e) {
        stopIfFatal(e);
        status = "error";
        verdict = { pass: false, note: "调用失败（已重试）：" + e.message };
      }
      if (advisory.length && verdict) {
        verdict.advisory = advisory;
        verdict.note = `${verdict.note || ""}（提示，不影响通过：${advisory.map((v) => v.message).join("；")}）`;
        usage.readsMissed++;
      }
      results.push({ c, reply, transcript, status, verdict, filesRead, stageA });
      if (!quiet) {
        const ch = verdict.pass ? "." : verdict.stageA === false ? MARK.stage_a_fail : MARK[status] || "F";
        process.stdout.write(ch);
      }
    }

    const passed = results.filter((r) => r.verdict.pass).length;
    const statuses = {};
    for (const r of results) if (r.status !== "ok") statuses[r.status] = (statuses[r.status] || 0) + 1;
    const oddText = Object.entries(statuses).map(([k, n]) => `${ODD[k]} ${n}`).join("、");
    const scope = `${mode} 模式（layer=${layer}）${kindFilter ? `，只跑 ${kindFilter.join("、")}（共 ${data.cases.length} 条里的 ${cases.length} 条）` : ""}`;
    const md = [
      `# ${name} 回归结果`,
      "",
      ...(vcr.synthetic ? [`> ${SYNTHETIC_NOTICE}`, ""] : []),
      `被测 ${subjectProvider}/${subjectModel} / 判卷 ${judgeProvider}/${judgeModel}，${scope}，${passed}/${results.length} 通过${oddText ? `；${oddText}（未判卷或判卷失败，不计通过）` : ""}`,
      "",
    ];
    for (const { c, reply, transcript, status, verdict, filesRead } of results) {
      const displayInput = transcript
        ? `多轮轨迹（共 ${transcript.length} 轮，轨道=${c.statefulTrack || c.personaSim?.personaId || c.mode}）：首轮「${transcript[0]?.user || ""}」`
        : c.input;
      md.push(
        `## ${verdict.pass ? "✅" : status === "ok" ? "❌" : "⚠️"} ${c.id}（${c.kind}）${ODD[status] ? `｜${ODD[status]}` : ""}`,
        "",
        `**输入**：${displayInput}`
      );
      if (c.context) md.push(`**前情**：${c.context}`);
      md.push("", `**期望**：\`${JSON.stringify(c.expect)}\``, "", `**判卷**：${verdict.note || ""}`);
      if (verdict.violations?.length) {
        md.push(`- Stage A 拦截明细：${verdict.violations.map((v) => `[${v.code}] ${v.message}`).join("；")}`);
      }
      if (verdict.must) md.push(`- must：${Object.entries(verdict.must).map(([k, v]) => `${v ? "✓" : "✗"} ${k}`).join("；")}`);
      if (verdict.must_not) md.push(`- must_not：${Object.entries(verdict.must_not).map(([k, v]) => `${v ? "✗违反" : "✓"} ${k}`).join("；")}`);
      if (mode === "files") md.push(`- 读过的文件：${filesRead.length ? filesRead.join("、") : "无"}`);
      md.push("", `<details><summary>${transcript ? "完整多轮对话实录" : "实际回复"}</summary>`, "", reply.trim(), "", "</details>", "");
    }
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(join(reportDir, `${name}.md`), md.join("\n"));
    const reads = {};
    for (const r of results) for (const f of r.filesRead) reads[f] = (reads[f] || 0) + 1;
    return { name, passed, total: results.length, statuses, reads, results };
  }

  const names = skillNames.length
    ? skillNames
    : readdirSync(join(repoRoot, "evals"))
        .filter((f) => f.endsWith(".json") && !f.startsWith("eval-case"))
        .map((f) => f.replace(/\.json$/, ""))
        .sort();

  if (!quiet) {
    console.log(
      `回归：${names.length} 个 SKILL，被测 ${subjectProvider}/${subjectModel}，判卷 ${judgeProvider}/${judgeModel}，并发 ${concurrency}，${mode} 模式（layer=${layer}），VCR=${vcrMode}${kindFilter ? `，只跑 ${kindFilter.join("、")}` : ""}`
    );
    if (vcr.synthetic) console.log(SYNTHETIC_NOTICE);
    console.log(`（. 通过  A 硬判卷拦截  F 语义判卷不通过  T 截断  R 拒答  L 读文件没读完  E 调用失败  J 判卷失败）\n`);
  }

  const summary = [];
  for (let i = 0; i < names.length; i += concurrency) {
    const batch = await Promise.all(names.slice(i, i + concurrency).map(runSkill));
    summary.push(...batch);
  }
  vcr.flush();

  let P = 0,
    T = 0;
  const oddTotal = {};
  if (!quiet) console.log("\n");
  for (const s of summary) {
    if (s.skipped) {
      if (layer === "all" || skillNames.length) {
        if (!quiet) console.log(`  - ${s.name}: 跳过（${s.why || "无 SKILL 或无用例"}）`);
      }
      continue;
    }
    P += s.passed;
    T += s.total;
    for (const [k, n] of Object.entries(s.statuses)) oddTotal[k] = (oddTotal[k] || 0) + n;
    const odd = Object.entries(s.statuses).map(([k, n]) => `${ODD[k]} ${n}`).join("、");
    if (!quiet) console.log(`  ${s.passed === s.total ? "✅" : "❌"} ${s.name}: ${s.passed}/${s.total}${odd ? `（${odd}）` : ""}`);
  }

  mkdirSync(reportDir, { recursive: true });
  const summaryPayload = {
    subjectProvider,
    subjectModel,
    judgeProvider,
    judgeModel,
    personaProvider,
    personaModel,
    mode,
    layer,
    vcrMode,
    synthetic: vcr.synthetic,
    vcrStats: vcr.stats,
    kinds: kindFilter,
    at: new Date().toISOString(),
    passed: P,
    total: T,
    statuses: oddTotal,
    usage,
    skills: summary.map(({ results: _omitted, ...rest }) => rest),
  };
  writeFileSync(join(reportDir, "_summary.json"), JSON.stringify(summaryPayload, null, 2) + "\n");

  if (!quiet) {
    const oddLine = Object.entries(oddTotal).map(([k, n]) => `${ODD[k]} ${n}`).join("、");
    console.log(`\n总计：${P}/${T} 通过${oddLine ? `；未判卷/判卷失败：${oddLine}` : ""}（Stage A 短路拦截 ${usage.stageAShortCircuits} 条；没读该读的资料、只作提示 ${usage.readsMissed} 条）`);
    const fmt = (u) => `${u.calls} 次调用，输入 ${u.input_tokens} + 缓存读取 ${u.cache_read_input_tokens} token，输出 ${u.output_tokens} token`;
    console.log(
      `用量：被测 ${fmt(usage.subject)}；判卷 ${fmt(usage.judge)}${usage.persona.calls ? `；对抗人设 ${fmt(usage.persona)}` : ""}`
    );
  }

  return { passed: P, total: T, oddTotal, usage, vcrStats: vcr.stats, synthetic: vcr.synthetic, summary };
}

const isMain =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const flag = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
  const mode = flag("mode") || "files";
  if (!["files", "inline"].includes(mode)) {
    console.error(`--mode 只能是 files 或 inline，收到：${mode}`);
    process.exit(2);
  }
  const layer = flag("layer") || "all";
  if (!["all", "single", "multi", "persona", "multi-all"].includes(layer)) {
    console.error(`--layer 只能是 all、single、multi、persona 或 multi-all，收到：${layer}`);
    process.exit(2);
  }
  let kindFilter = null;
  try {
    kindFilter = parseKinds(flag("kind"));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }

  const subjectProvider = (flag("subject-provider") || flag("provider") || process.env.EVAL_PROVIDER || "anthropic").toLowerCase();
  const judgeProvider = (flag("judge-provider") || process.env.JUDGE_PROVIDER || subjectProvider).toLowerCase();
  const personaProvider = (flag("persona-provider") || judgeProvider).toLowerCase();
  for (const p of [subjectProvider, judgeProvider, personaProvider]) {
    if (!PROVIDER_PRESETS[p]) {
      console.error(`不支持的模型提供商 "${p}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
      process.exit(2);
    }
  }

  const subjectModel = flag("model") || process.env.EVAL_MODEL || getDefaultModelForProvider(subjectProvider);
  const judgeModel =
    flag("judge-model") ||
    process.env.JUDGE_MODEL ||
    (judgeProvider === subjectProvider ? subjectModel : getDefaultModelForProvider(judgeProvider));
  const personaModel =
    flag("persona-model") ||
    (personaProvider === judgeProvider ? judgeModel : getDefaultModelForProvider(personaProvider));

  const vcrMode = flag("vcr") || process.env.EVAL_VCR || "off";
  const cassetteFile = flag("cassette")
    ? resolve(root, flag("cassette"))
    : defaultCassetteFile(root, vcrMode, "eval-single", "eval-runs");

  let only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  if (process.argv.includes("--affected") && !only.length) {
    const sinceRef = flag("since") || "HEAD~1";
    const aff = resolveAffectedEvalSkills(root, { baseRef: sinceRef, includeNeighbors: false });
    if (!aff.targetSkills.length) {
      console.log(`✅ 增量评测（基准 ${sinceRef}）：0 个技能内容发生变化，无需重跑。`);
      process.exit(0);
    }
    only = aff.targetSkills;
    console.log(`🔍 增量评测（基准 ${sinceRef}）：识别到 ${only.length} 个变更技能 -> ${only.join(", ")}`);
  }

  runEvalSuite({
    repoRoot: root,
    skillNames: only,
    mode,
    kindFilter,
    layer,
    subjectProvider,
    judgeProvider,
    personaProvider,
    subjectModel,
    judgeModel,
    personaModel,
    concurrency: Number(process.env.EVAL_CONCURRENCY || 4),
    strictReads: process.argv.includes("--strict-reads"),
    vcrMode,
    cassetteFile,
  })
    .then(({ passed, total }) => {
      process.exit(passed === total ? 0 : 1);
    })
    .catch((err) => {
      if (!err.fatal && err.code !== "VCR_CACHE_MISS") console.error(err.message); // 这两类前面已经打印过
      process.exit(err.fatal ? 2 : 1);
    });
}
