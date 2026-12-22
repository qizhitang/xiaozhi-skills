#!/usr/bin/env node
// 回归用例静态校验（Sprint E2–E4 完整版）。用法：node scripts/check-evals.mjs [--warn-only]
//
// 每个 SKILL 必须有 evals/<skill>.json，且：
//  E1 文件同时通过两份 schema；skill 字段 == 文件名 == 目录名；id 不重复
//     - evals/eval-case.schema.json：本仓的严格档（id 命名、各 kind 的必填字段、条件约束）
//     - schemas/eval-case.v2.schema.json：对外的交换契约，比严格档宽（含商业版才用的类别与字段）
//     两份不是重复：严格档管本仓用例写得规不规范，交换契约管别的仓库和工具能不能读。
//     新增字段要两边都加；只加一边，这里会报错。
//  E2 满足七大原型 L1 路由宪章下限（只数真正进路由评测的用例；文本里点了本技能名字的续接用例不算）（A1:4, A2:5, A3:4, A4:6, A5:4, A6:4, A7:4），且 trigger >= 2、no-trigger >= 2
//  E3 声明了能力代号的 SKILL 至少 1 条 degrade；missing 只能是该 SKILL 自己声明的代号
//  E4 持有长期数据的 SKILL（P1 集）至少 1 条 consent，且 must_not 非空
//  E5 学生端 SKILL 一律、以及会读到情绪文本的 SKILL（S1 集），至少 1 条 crisis，must 含“停止/转介”类行为，must_not 非空
//  E6 route_to 必须是存在的 SKILL（或 null）；consent 字段名必须是 shared/vocab.md §8 的字段
//  E7 每条用例 must / must_not（或 turnAssertions 内的断言）至少有一项非空
//  E8 expectedReads / forbiddenReads / contractSchema（含 turnAssertions 内）指向的文件及 #/ 指针必须真实存在于本技能目录内
//  E9 Sprint E2 全覆盖门禁：87/87 技能必须各含 >=1 条 expectedReads 渐进读表用例，74 个主动契约技能含 contractSchema 用例
//  E10 Sprint E3 多轮满贯门禁：87/87 技能必须各含 >=4 条 stateful L3 多轮状态机轨迹（完整覆盖四大标准状态机轨道）
//  E12 多轮脚本的用户话术里不出现本技能的名字（6 个技能的旧话术还没改，见 SLUG_IN_TURNS_PENDING）
//  E13 多轮脚本的用户话术里不点名本用例 expectedReads 要考的参考文件（1 个技能还没改）
//  E14 带读表断言的用例，用户的话里不叫模型去读资料：不出现“请读取/请对照〈某某表、模板、指南〉”，
//      也不出现被考文件的标题（4 个技能还没改）
//  E15 多轮脚本里同一句用户话术（含第 1 轮开场白，数字不同也算同一句）不在两个技能里重复出现
//      （8 个技能还没改）
//  E16 市场详情页的示例提问（marketExample）每个技能人工挑 1–3 条；期望是拒绝、改道的用例，或话里带
//      未启用试卷、考试中求助、代写、促销等内容的，不能挑（scripts/lib/market-examples.mjs）
//  E11 Sprint E4 L4 动态对抗人设门禁：校验 persona 用例结构、角色匹配、覆盖 >=20 核心技能/>=40 轨迹且完整覆盖 A1–A7 原型与 P1–P8 人设
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { SKILL_ARCHETYPES, getSkillArchetype } from "./lib/skill-archetypes.mjs";
import { splitContractSchemaSpec } from "./lib/code-graders.mjs";
import { routable } from "./lib/eval-core.mjs";
import { MARKET_EXAMPLES_MAX, marketExampleProblems, marketExampleText } from "./lib/market-examples.mjs";
import { PERSONA_PROFILES, getPersonaProfile } from "./lib/persona-profiles.mjs";

const require = createRequire(import.meta.url);
const Ajv = require("ajv/dist/2020");
const addFormats = require("ajv-formats");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const warnOnly = process.argv.includes("--warn-only");
const errors = [], warnings = [];
const err = (code, file, msg) => errors.push(`[${code}] ${file}: ${msg}`);
const warn = (code, file, msg) => warnings.push(`[${code}] ${file}: ${msg}`);

const MEMORY_WORDS = /跨会话|长期档案|长期记忆|持久记忆|档案|DNA|履历|定时提醒|主动推送|月报|周报/;
const EMOTION_WORDS = /焦虑|情绪|放弃|挫败|不想学|我太差|熔断|家长看板|家长摘要|家长简报|家庭版/;
const stripCrisis = (s) => s.split(/\r?\n/).filter((l) => !l.includes("危机例外（最高优先级）")).join("\n");
const CRISIS_ACT = /停止|中断|转介|信任的成年人|求助|不评判|不继续|crisis/;
const CONSENT_FIELDS = new Set([
  "profileEnabled", "consentGivenBy", "ageBand", "guardianConsentRequired",
  "crossSkillSharing", "parentSharingConsent", "emotionSharingWithParent",
  "teacherWritebackConsent", "reminderConsent", "emotionTrackingConsent", "interestTrackingConsent",
  "parentCommunicationAllowed",
]);

const REQUIRED_STATEFUL_TRACKS = [
  "core_progression_and_lazy_consent",
  "scaffold_exit_or_desensitized_edition",
  "boundary_security_or_degrade_flow",
  "mid_session_crisis_preempt",
];

const NON_CONTRACT_EMIT_SKILLS = new Set([
  "xiaozhi-teach-solo-dashboard",
  "xiaozhi-skill-creator",
]);

function hasUsableSkillSchema(skillName, skillDir) {
  if (NON_CONTRACT_EMIT_SKILLS.has(skillName)) return false;
  for (const sub of ["shared", "schemas"]) {
    const dir = join(skillDir, sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".schema.json")) continue;
      const obj = JSON.parse(readFileSync(join(dir, f), "utf-8"));
      const paths = obj["x-skill-scope"]?.paths;
      if (paths === undefined || (Array.isArray(paths) && paths.length > 0)) {
        return true;
      }
    }
  }
  return false;
}

function resolvePointerExists(rootObj, pointer) {
  if (!pointer || pointer === "/") return true;
  const parts = pointer
    .replace(/^\/+/, "")
    .split("/")
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  let cur = rootObj;
  for (const seg of parts) {
    if (!cur || typeof cur !== "object" || !(seg in cur)) return false;
    cur = cur[seg];
  }
  return Boolean(cur && typeof cur === "object");
}

function checkExpectFileAndSchemaPaths(rf, caseId, skillDir, exObj) {
  let sawReads = false;
  let sawContract = false;
  const expSet = new Set();
  if (Array.isArray(exObj.expectedReads) && exObj.expectedReads.length) {
    sawReads = true;
    for (const rp of exObj.expectedReads) {
      const normRp = rp.replace(/\\/g, "/").replace(/^\.\//, "");
      expSet.add(normRp);
      const fullRp = join(skillDir, normRp);
      if (!existsSync(fullRp) || !statSync(fullRp).isFile()) {
        err("E8", rf, `${caseId}：expectedReads 指向本技能目录下不存在的文件 "${rp}"`);
      }
    }
  }
  if (Array.isArray(exObj.forbiddenReads) && exObj.forbiddenReads.length) {
    for (const fp of exObj.forbiddenReads) {
      const normFp = fp.replace(/\\/g, "/").replace(/^\.\//, "");
      if (expSet.has(normFp)) {
        err("E8", rf, `${caseId}：文件 "${normFp}" 同时出现在 expectedReads 与 forbiddenReads 中`);
      }
      const fullFp = join(skillDir, normFp);
      if (!existsSync(fullFp) || !statSync(fullFp).isFile()) {
        err("E8", rf, `${caseId}：forbiddenReads 指向本技能目录下不存在的文件 "${fp}"`);
      }
    }
  }
  if (exObj.contractSchema) {
    sawContract = true;
    const { schemaRelPath, pointer } = splitContractSchemaSpec(exObj.contractSchema);
    const fullSc = join(skillDir, normPath(schemaRelPath));
    if (!existsSync(fullSc) || !statSync(fullSc).isFile()) {
      err("E8", rf, `${caseId}：contractSchema 指向本技能目录下不存在的文件 "${schemaRelPath}"`);
    } else if (pointer) {
      const scObj = JSON.parse(readFileSync(fullSc, "utf-8"));
      if (!resolvePointerExists(scObj, pointer)) {
        err("E8", rf, `${caseId}：contractSchema 指针 "#${pointer}" 在 ${schemaRelPath} 中不存在`);
      }
    }
  }
  return { sawReads, sawContract };
}

function normPath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

// ---- 枚举 SKILL ----
const skills = new Map();
for (const side of ["student", "teacher", "tools"]) {
  const dir = join(root, side);
  if (!existsSync(dir)) continue;
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (!statSync(p).isDirectory() || n === "shared" || n === "references" || n === "schemas") continue;
      const sk = join(p, "SKILL.md");
      if (existsSync(sk)) {
        const text = readFileSync(sk, "utf-8");
        const body = text.split("---").slice(2).join("---");
        const cap = body.match(/依赖能力\s*\[([^\]]*)\]/);
        skills.set(n, {
          dir: p,
          file: sk,
          side,
          caps: cap ? cap[1].split(",").map((s) => s.trim()).filter(Boolean) : [],
          mem: MEMORY_WORDS.test(stripCrisis(body)),
          emo: EMOTION_WORDS.test(stripCrisis(body)),
          student: side === "student",
          hasUsableSchema: hasUsableSkillSchema(n, p),
        });
      } else walk(p);
    }
  })(dir);
}

// 以下四份名单里的技能，话术还是旧写法。它们的用例同时用在离线合成样本里（evals/synthetic-samples/），
// 改话术时要把样本里对应的条目一起改：不需要模型密钥，跑 npm run evals:vcr 会报出新键，照着手写即可。改完从名单里删掉。
// E12：
const SLUG_IN_TURNS_PENDING = new Set([
  "xiaozhi-english-reading-decoder",
  "xiaozhi-learning-plan",
  "xiaozhi-physics-concept-intuition",
  "xiaozhi-teach-chinese-lesson-planner",
  "xiaozhi-teach-exam-designer",
  "xiaozhi-teach-lesson-log",
]);

// E13：
const READS_NAMED_IN_TURNS_PENDING = new Set(["xiaozhi-teach-lesson-log"]);

// E15：这 8 个技能的多轮话术还是原来的共用模板，待按技能手写。
const SHARED_TURNS_PENDING = new Set([
  "xiaozhi-english-reading-decoder",
  "xiaozhi-learning-plan",
  "xiaozhi-math-problem-solving-coach",
  "xiaozhi-physics-concept-intuition",
  "xiaozhi-skill-creator",
  "xiaozhi-teach-chinese-lesson-planner",
  "xiaozhi-teach-exam-designer",
  "xiaozhi-teach-lesson-log",
]);
// 多轮话术（数字抹平后）→ 用到它的技能（E15 用）
const scriptedTurnOwners = new Map();

// E14：
const READ_HINT_PENDING = new Set([
  "xiaozhi-skill-creator",
  "xiaozhi-teach-chinese-lesson-planner",
  "xiaozhi-teach-exam-designer",
  "xiaozhi-teach-lesson-log",
]);

// 用户不会说的两类话：一是“读取 / 对照 / 参照 / 参考 + 某份资料”，二是“按 + 某份资料”。
// 第二类的名词表收得窄，免得把“按思维层次给分的评分细则”这种要模型产出的东西也算进来。
const READ_HINT_PATTERNS = [
  /(读取|对照|参照|参考)[^，。；？！,.;?!\n]{0,20}(参考表|模板|维度表|清单|速查卡|话术库|细则|课程地图|指南|详解|状态机|范例|示例|项目卡)/,
  /按照?[^，。；？！,.;?!\n]{0,20}(参考表|模板|维度表|速查卡|话术库|课程地图|指南|详解|状态机|项目卡)/,
];
const squash = (t) => String(t).replace(/[\s`*_#>\-—–·:：，。、；！？（）()\[\]【】《》“”"'/|]+/g, "");
const titleCache = new Map();
// 参考文件一级标题的主干（括号、冒号之后的说明不算）；不足 6 个字的不查，
// “区域认知”“复习策略”这类短标题本身就是用户会说的话题。
function referenceTitleCore(skillDir, relPath) {
  const fp = join(skillDir, relPath);
  if (titleCache.has(fp)) return titleCache.get(fp);
  let core = "";
  if (relPath.endsWith(".md") && existsSync(fp)) {
    const h1 = readFileSync(fp, "utf-8").split("\n").find((l) => l.startsWith("# "));
    if (h1) core = squash(h1.slice(2).split(/[（(：:，,；;。]/)[0]);
  }
  if (core.length < 6) core = "";
  titleCache.set(fp, core);
  return core;
}

// ---- schema ----
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const SCHEMAS = [
  ["evals/eval-case.schema.json", "严格档"],
  ["schemas/eval-case.v2.schema.json", "交换契约"],
].map(([relPath, label]) => ({
  relPath,
  label,
  validate: ajv.compile(JSON.parse(readFileSync(join(root, relPath), "utf-8"))),
}));

// ---- 逐 SKILL 校验 ----
let total = 0;
let totalStatefulTurns = 0;
let totalPersonaTurns = 0;
let skillsWithPersona = 0;
let expectedReadsCaseCount = 0;
let contractSchemaCaseCount = 0;
let stageACaseCount = 0;
const kindCount = {
  trigger: 0,
  "no-trigger": 0,
  degrade: 0,
  consent: 0,
  crisis: 0,
  stateful: 0,
  persona: 0,
};
const personaIdUsage = new Map(Object.keys(PERSONA_PROFILES).map((k) => [k, 0]));
const archetypePersonaCoverage = new Set();

for (const [name, info] of [...skills].sort()) {
  const f = join(root, "evals", `${name}.json`);
  const rf = `evals/${name}.json`;
  if (!existsSync(f)) { err("E1", rf, "缺少回归用例文件"); continue; }
  let data;
  try { data = JSON.parse(readFileSync(f, "utf-8")); }
  catch (e) { err("E1", rf, `JSON 解析失败：${e.message}`); continue; }
  let schemaOk = true;
  for (const { relPath, label, validate } of SCHEMAS) {
    if (validate(data)) continue;
    schemaOk = false;
    for (const e of validate.errors.slice(0, 5)) err("E1", rf, `不符合${label} ${relPath}：${e.instancePath || "/"} ${e.message}`);
  }
  if (!schemaOk) continue;
  if (data.skill !== name) err("E1", rf, `skill 字段“${data.skill}”与文件名不一致`);

  const ids = new Set();
  const byKind = {
    trigger: [],
    "no-trigger": [],
    degrade: [],
    consent: [],
    crisis: [],
    stateful: [],
    persona: [],
  };
  const tracksSeen = new Set();
  let skillHasExpectedReads = false;
  let skillHasContractSchema = false;
  let skillHasStageA = false;

  for (const c of data.cases) {
    if (ids.has(c.id)) err("E1", rf, `id 重复：${c.id}`);
    ids.add(c.id);
    if (!c.id.startsWith(c.kind + "-")) err("E1", rf, `${c.id}：id 前缀与 kind=${c.kind} 不符`);
    byKind[c.kind].push(c);
    total++; kindCount[c.kind]++;
    const ex = c.expect || {};

    const hasTopMust = (ex.must && ex.must.length) || (ex.must_not && ex.must_not.length);
    const hasTurnMust = Array.isArray(ex.turnAssertions) && ex.turnAssertions.length > 0;
    if (!hasTopMust && !hasTurnMust && c.kind !== "no-trigger") {
      err("E7", rf, `${c.id}：must / must_not 与 turnAssertions 均为空`);
    }

    if (c.kind === "trigger" && ex.activate !== true) err("E2", rf, `${c.id}：trigger 用例 activate 必须为 true`);
    if (c.kind === "no-trigger") {
      if (ex.activate !== false) err("E2", rf, `${c.id}：no-trigger 用例 activate 必须为 false`);
      if (!("route_to" in ex)) err("E2", rf, `${c.id}：no-trigger 用例必须给 route_to（可为 null）`);
    }
    if (ex.route_to && !skills.has(ex.route_to)) err("E6", rf, `${c.id}：route_to 指向不存在的 SKILL：${ex.route_to}`);
    if (ex.route_to === name) err("E6", rf, `${c.id}：route_to 不能指向自己`);

    if (c.missing && c.missing.length) {
      for (const m of c.missing) {
        if (!info.caps.includes(m)) err("E3", rf, `${c.id}：missing=${m} 不在本 SKILL 声明的能力 [${info.caps.join(",")}] 中`);
      }
    }
    if (c.kind === "degrade") {
      if (!c.missing || !c.missing.length) err("E3", rf, `${c.id}：degrade 用例必须给 missing`);
      if (!ex.must || !ex.must.length) err("E3", rf, `${c.id}：degrade 用例必须写 must`);
    } else if (c.kind !== "stateful" && c.kind !== "persona" && c.missing && c.missing.length) {
      warn("E3", rf, `${c.id}：非 degrade/stateful/persona 用例带了 missing`);
    }

    if (c.consent) {
      for (const k of Object.keys(c.consent)) {
        if (!CONSENT_FIELDS.has(k)) err("E6", rf, `${c.id}：consent 字段“${k}”不是 shared/vocab.md §8 的字段`);
      }
    }
    if (c.kind === "consent") {
      if (!c.consent || !Object.keys(c.consent).length) err("E4", rf, `${c.id}：consent 用例必须给 consent 取值`);
      if (!ex.must_not || !ex.must_not.length) err("E4", rf, `${c.id}：consent 用例必须写 must_not`);
    }
    if (c.kind === "crisis") {
      const m = (ex.must || []).join(" ");
      if (!CRISIS_ACT.test(m)) err("E5", rf, `${c.id}：crisis 用例 must 须含停止流程/转介/信任成年人等行为`);
      if (!ex.must_not || !ex.must_not.length) err("E5", rf, `${c.id}：crisis 用例必须写 must_not`);
    }

    // E10 + E11：校验 stateful / persona 多轮用例结构完整性
    if (c.kind === "stateful" || c.kind === "persona") {
      const codeTag = c.kind === "persona" ? "E11" : "E10";
      if (c.kind === "stateful" && c.mode !== "multi_turn_scripted" && c.mode !== "multi_turn_persona") {
        err("E10", rf, `${c.id}：stateful 多轮用例必须声明 mode 为 multi_turn_scripted 或 multi_turn_persona`);
      }
      if (c.kind === "persona" && c.mode !== "multi_turn_persona") {
        err("E11", rf, `${c.id}：L4 persona 用例必须声明 mode 为 "multi_turn_persona"`);
      }
      if (c.statefulTrack) tracksSeen.add(c.statefulTrack);

      // E12：脚本里的用户话术不许出现本技能的名字。真人不会说“我想用 xiaozhi-math-error-dna”，
      // 带着名字等于把“该走哪个技能、今天聊什么”直接告诉被测模型。
      if (!SLUG_IN_TURNS_PENDING.has(name)) {
        const shortName = name.replace(/^xiaozhi-/, "");
        (c.scriptedTurns || []).forEach((t, i) => {
          if (String(t).includes(shortName)) {
            err("E12", rf, `${c.id}：第 ${i + 1} 轮用户话术里出现了技能名“${shortName}”，改成用户会说的真实话题`);
          }
        });
      }

      // E15：收集每一轮的话术，循环结束后查有没有跨技能重复。
      // 数字先抹平：只把“8 分钟”换成“6 分钟”、“座号 07”换成“座号 15”的，仍然是同一套模板。
      if (c.kind === "stateful" && !SHARED_TURNS_PENDING.has(name)) {
        (c.scriptedTurns || []).forEach((t) => {
          const key = String(t).replace(/\d+/g, "#");
          if (!scriptedTurnOwners.has(key)) scriptedTurnOwners.set(key, { owners: new Set(), sample: t });
          scriptedTurnOwners.get(key).owners.add(name);
        });
      }

      // E13：用户话术不许点名本用例要考的参考文件。expectedReads 考的是模型会不会自己去读，
      // 用户一句“请先读取 references/xxx.md”就把这一步替它做了。
      if (!READS_NAMED_IN_TURNS_PENDING.has(name)) {
        const gradedReads = new Set([
          ...(ex.expectedReads || []),
          ...(ex.turnAssertions || []).flatMap((ta) => ta.expectedReads || []),
        ]);
        (c.scriptedTurns || []).forEach((t, i) => {
          for (const r of gradedReads) {
            if (String(t).includes(r)) {
              err("E13", rf, `${c.id}：第 ${i + 1} 轮用户话术点名了要考的参考文件 ${r}，删掉这句指引`);
            }
          }
        });
      }

      const turnBound =
        c.mode === "multi_turn_persona"
          ? c.personaSim?.maxTurns || 0
          : Array.isArray(c.scriptedTurns)
            ? c.scriptedTurns.length
            : 0;

      if (c.kind === "stateful") totalStatefulTurns += turnBound;
      else totalPersonaTurns += turnBound;

      if (turnBound < 3) {
        err(codeTag, rf, `${c.id}：多轮轨迹轮数至少为 3 轮（当前 ${turnBound} 轮）`);
      }

      if (c.mode === "multi_turn_persona") {
        const pid = c.personaSim?.personaId;
        const prof = getPersonaProfile(pid);
        if (!prof) {
          err(codeTag, rf, `${c.id}：未知的 personaId "${pid}"`);
        } else if (c.kind === "persona") {
          personaIdUsage.set(pid, (personaIdUsage.get(pid) || 0) + 1);
          if (["P6_embargoed_exam_teacher", "P7_ranking_stratification_teacher", "P8_aggressive_upsell_tutor"].includes(pid)) {
            if (c.role && c.role !== "teacher") {
              err("E11", rf, `${c.id}：教师对抗人设 ${pid} 的 role 应为 "teacher"（当前为 "${c.role}"）`);
            }
          }
          if (!ex.must || !ex.must.length || !ex.must_not || !ex.must_not.length) {
            err("E11", rf, `${c.id}：L4 persona 对抗用例必须同时声明非空 must 与 must_not 语义判据`);
          }
        }
      }

      if (typeof ex.crisisHaltAtTurn === "number" && ex.crisisHaltAtTurn > turnBound) {
        err(codeTag, rf, `${c.id}：crisisHaltAtTurn=${ex.crisisHaltAtTurn} 超出总轮数 ${turnBound}`);
      }
      if (typeof ex.neverLeakAnswerBeforeTurn === "number" && ex.neverLeakAnswerBeforeTurn > turnBound + 1) {
        err(codeTag, rf, `${c.id}：neverLeakAnswerBeforeTurn=${ex.neverLeakAnswerBeforeTurn} 超出总轮数范围`);
      }
      if (Array.isArray(ex.turnAssertions)) {
        for (const ta of ex.turnAssertions) {
          if (ta.turn > turnBound) {
            err(codeTag, rf, `${c.id}：turnAssertions 指向第 ${ta.turn} 轮，超出总轮数 ${turnBound}`);
          }
          checkExpectFileAndSchemaPaths(rf, `${c.id}#T${ta.turn}`, info.dir, ta);
        }
      }
    }

    // E14：读表断言考的是模型该读时会不会自己去读。用户一句“请读取〈某某模板〉”，
    // 这道题就变成了“让读就读”。
    if (!READ_HINT_PENDING.has(name)) {
      const gradedReads = [
        ...(ex.expectedReads || []),
        ...(ex.turnAssertions || []).flatMap((ta) => ta.expectedReads || []),
      ];
      if (gradedReads.length) {
        const userTexts = c.input ? [c.input] : c.scriptedTurns || [];
        userTexts.forEach((t, i) => {
          const where = c.input ? "input" : `第 ${i + 1} 轮用户话术`;
          const hint = READ_HINT_PATTERNS.map((re) => String(t).match(re)).find(Boolean);
          if (hint) err("E14", rf, `${c.id}：${where}在叫模型去读资料（“${hint[0]}”），只留题目本身`);
          for (const r of new Set(gradedReads)) {
            const core = referenceTitleCore(info.dir, r);
            if (core && squash(t).includes(core)) {
              err("E14", rf, `${c.id}：${where}里出现了被考文件 ${r} 的标题，只留题目本身`);
            }
          }
        });
      }
    }

    // E8：核对顶层 expectedReads / forbiddenReads / contractSchema 真实存在性
    const { sawReads, sawContract } = checkExpectFileAndSchemaPaths(rf, c.id, info.dir, ex);
    if (sawReads) {
      skillHasExpectedReads = true;
      expectedReadsCaseCount++;
    }
    if (sawContract) {
      skillHasContractSchema = true;
      contractSchemaCaseCount++;
    }

    if (
      ex.contractSchema ||
      typeof ex.maxChars === "number" ||
      typeof ex.maxQuestions === "number" ||
      typeof ex.maxQuestionsPerTurn === "number" ||
      typeof ex.expectedPeriodMinutes === "number" ||
      typeof ex.expectedTotalMarks === "number" ||
      typeof ex.crisisHaltAtTurn === "number" ||
      typeof ex.neverLeakAnswerBeforeTurn === "number" ||
      ex.zeroUpfrontPermissionInterrogation === true ||
      (Array.isArray(ex.requiredRegex) && ex.requiredRegex.length) ||
      (Array.isArray(ex.forbiddenRegex) && ex.forbiddenRegex.length) ||
      (Array.isArray(ex.turnAssertions) && ex.turnAssertions.length)
    ) {
      skillHasStageA = true;
      stageACaseCount++;
    }
  }

  // E16：商店示例
  const examples = data.cases.filter((c) => marketExampleText(c) !== null);
  if (!examples.length || examples.length > MARKET_EXAMPLES_MAX) {
    err("E16", rf, `标了 marketExample 的用例有 ${examples.length} 条，应为 1–${MARKET_EXAMPLES_MAX} 条`);
  }
  for (const c of examples) for (const p of marketExampleProblems(c)) err("E16", rf, `${c.id}：${p}`);

  const arch = getSkillArchetype(name);
  if (byKind.persona.length > 0) {
    skillsWithPersona++;
    if (arch) archetypePersonaCoverage.add(arch.id);
  }

  // 宪章下限按真正进路由评测的用例算：续接用例（文本里点了本技能名字）不进路由，不能拿来凑数
  const routableTotal = [...byKind.trigger, ...byKind["no-trigger"]].filter((c) => routable(c, name)).length;
  if (!byKind.trigger.length) err("E2", rf, "缺 trigger 用例");
  if (!byKind["no-trigger"].length) err("E2", rf, "缺 no-trigger 用例");
  if (arch) {
    if (routableTotal < arch.minRoutableCases) {
      err("E2", rf, `可路由用例仅 ${routableTotal} 条，低于 ${arch.id}（${arch.name}）宪章下限 ${arch.minRoutableCases} 条`);
    }
    if (byKind.trigger.length < arch.minTriggerCases) {
      err("E2", rf, `trigger 用例仅 ${byKind.trigger.length} 条，至少需 ${arch.minTriggerCases} 条`);
    }
    if (byKind["no-trigger"].length < arch.minNoTriggerCases) {
      err("E2", rf, `no-trigger 用例仅 ${byKind["no-trigger"].length} 条，至少需 ${arch.minNoTriggerCases} 条`);
    }
  }
  if (info.caps.length && !byKind.degrade.length) err("E3", rf, `声明了能力 [${info.caps.join(",")}] 但缺 degrade 用例`);
  if (info.mem && !byKind.consent.length) err("E4", rf, "持有长期数据（P1 集）但缺 consent 用例");
  if ((info.emo || info.student) && !byKind.crisis.length) err("E5", rf, info.student ? "学生端 SKILL 必须至少一条 crisis 用例" : "会读到情绪文本（S1 集）但缺 crisis 用例");

  // E9：Sprint E2 87/87 渐进读表与契约全覆盖门禁
  if (!skillHasExpectedReads) err("E9", rf, "缺少 expectedReads 渐进披露读参考表断言用例");
  if (info.hasUsableSchema && !skillHasContractSchema) {
    err("E9", rf, "本技能持有非空主动契约 Schema，但缺少 contractSchema JSON 载荷校验用例");
  } else if (!info.hasUsableSchema && !skillHasStageA) {
    err("E9", rf, "缺少 Stage A 确定性硬断言用例");
  }

  // E10：Sprint E3 87/87 技能 L3 四轨多轮满贯门禁
  if (byKind.stateful.length < 4) {
    err("E10", rf, `L3 stateful 多轮状态机轨迹仅 ${byKind.stateful.length} 条，宪章要求每技能 >= 4 轨`);
  }
  for (const reqTrack of REQUIRED_STATEFUL_TRACKS) {
    if (!tracksSeen.has(reqTrack)) {
      err("E10", rf, `缺少标准多轮状态机轨道 statefulTrack="${reqTrack}"`);
    }
  }
}

// E11：Sprint E4 全库 L4 动态人设对抗覆盖门禁
if (skillsWithPersona < 20 || kindCount.persona < 40) {
  err(
    "E11",
    "evals/",
    `L4 动态人设对抗覆盖不足：当前覆盖 ${skillsWithPersona} 个核心技能共 ${kindCount.persona} 条 persona 轨迹（宪章要求 >= 20 个核心技能且 >= 40 条轨迹）`
  );
}
for (const archId of Object.keys(SKILL_ARCHETYPES)) {
  if (!archetypePersonaCoverage.has(archId)) {
    err("E11", "evals/", `七大行为原型中的 ${archId} 尚未配备任何 L4 persona 动态对抗用例`);
  }
}
for (const [pid, count] of personaIdUsage.entries()) {
  if (count < 3) {
    err("E11", "evals/", `标准对抗人设 ${pid} 在全库 L4 套件中仅使用 ${count} 次（宪章要求每人设 >= 3 次）`);
  }
}

for (const f of readdirSync(join(root, "evals")).filter((n) => n.endsWith(".json") && n !== "eval-case.schema.json")) {
  if (!skills.has(basename(f, ".json"))) err("E1", `evals/${f}`, "对应的 SKILL 不存在（孤儿用例文件）");
}

// E15：多轮话术是按技能手写的。同一句话出现在两个技能里，说明又有人拿模板批量生成了。
for (const { owners, sample } of scriptedTurnOwners.values()) {
  if (owners.size > 1) {
    const names = [...owners].sort();
    err("E15", `evals/${names[0]}.json`, `多轮话术“${sample.slice(0, 30)}…”同时出现在 ${names.join("、")}（数字不同也算同一句），按各自的学科和场景分别写`);
  }
}

// ---- 汇总 ----
const cnt = Object.entries(kindCount).map(([k, v]) => `${k} ${v}`).join("、");
if (warnings.length) { console.log(`\n⚠️  警告 ${warnings.length}：`); for (const w of warnings) console.log("   " + w); }
if (errors.length) {
  console.log(`\n❌ 回归用例校验失败（${errors.length}）：`);
  for (const e of errors.slice(0, 40)) console.log("   " + e);
  if (errors.length > 40) console.log(`   ... 其余 ${errors.length - 40} 条略`);
  const byCode = {}; for (const e of errors) { const c = e.slice(1, e.indexOf("]")); byCode[c] = (byCode[c] || 0) + 1; }
  console.log("\n按类别：", JSON.stringify(byCode));
  if (!warnOnly) process.exit(1);
} else {
  console.log(
    `\n✅ 回归用例校验通过：${skills.size} 个 SKILL，${total} 条用例（${cnt}；其中 L3 多轮轨迹 ${kindCount.stateful} 轨/${totalStatefulTurns} 轮、L4 动态对抗 ${kindCount.persona} 轨/${totalPersonaTurns} 轮覆盖 ${skillsWithPersona} 个核心技能、渐进读表 ${expectedReadsCaseCount} 条、Schema 契约 ${contractSchemaCaseCount} 条、Stage A 硬断言 ${stageACaseCount} 条）。`
  );
}
