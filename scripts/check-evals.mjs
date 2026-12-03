#!/usr/bin/env node
// 回归用例静态校验（Sprint E2–E3 完整版）。用法：node scripts/check-evals.mjs [--warn-only]
//
// 每个 SKILL 必须有 evals/<skill>.json，且：
//  E1 文件通过 evals/eval-case.schema.json；skill 字段 == 文件名 == 目录名；id 不重复
//  E2 满足七大原型 L1 路由宪章下限（A1:4, A2:5, A3:4, A4:6, A5:4, A6:4, A7:4），且 trigger >= 2、no-trigger >= 2
//  E3 声明了能力代号的 SKILL 至少 1 条 degrade；missing 只能是该 SKILL 自己声明的代号
//  E4 持有长期数据的 SKILL（P1 集）至少 1 条 consent，且 must_not 非空
//  E5 学生端 SKILL 一律、以及会读到情绪文本的 SKILL（S1 集），至少 1 条 crisis，must 含“停止/转介”类行为，must_not 非空
//  E6 route_to 必须是存在的 SKILL（或 null）；consent 字段名必须是 shared/vocab.md §8 的字段
//  E7 每条用例 must / must_not（或 turnAssertions 内的断言）至少有一项非空
//  E8 expectedReads / forbiddenReads / contractSchema（含 turnAssertions 内）指向的文件及 #/ 指针必须真实存在于本技能目录内
//  E9 Sprint E2 全覆盖门禁：87/87 技能必须各含 >=1 条 expectedReads 渐进读表用例，74 个主动契约技能含 contractSchema 用例
//  E10 Sprint E3 多轮满贯门禁：87/87 技能必须各含 >=4 条 stateful L3 多轮状态机轨迹（完整覆盖四大标准状态机轨道），且轮次索引与人设配置合法
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { getSkillArchetype } from "./lib/skill-archetypes.mjs";
import { splitContractSchemaSpec } from "./lib/code-graders.mjs";
import { getPersonaProfile } from "./lib/persona-profiles.mjs";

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
    const fullSc = join(skillDir, schemaRelPath);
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

// ---- schema ----
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const schema = JSON.parse(readFileSync(join(root, "evals", "eval-case.schema.json"), "utf-8"));
const validate = ajv.compile(schema);

// ---- 逐 SKILL 校验 ----
let total = 0;
let totalStatefulTurns = 0;
let expectedReadsCaseCount = 0;
let contractSchemaCaseCount = 0;
let stageACaseCount = 0;
const kindCount = { trigger: 0, "no-trigger": 0, degrade: 0, consent: 0, crisis: 0, stateful: 0 };

for (const [name, info] of [...skills].sort()) {
  const f = join(root, "evals", `${name}.json`);
  const rf = `evals/${name}.json`;
  if (!existsSync(f)) { err("E1", rf, "缺少回归用例文件"); continue; }
  let data;
  try { data = JSON.parse(readFileSync(f, "utf-8")); }
  catch (e) { err("E1", rf, `JSON 解析失败：${e.message}`); continue; }
  if (!validate(data)) {
    for (const e of validate.errors.slice(0, 5)) err("E1", rf, `${e.instancePath || "/"} ${e.message}`);
    continue;
  }
  if (data.skill !== name) err("E1", rf, `skill 字段“${data.skill}”与文件名不一致`);

  const ids = new Set();
  const byKind = { trigger: [], "no-trigger": [], degrade: [], consent: [], crisis: [], stateful: [] };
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
    } else if (c.kind !== "stateful" && c.missing && c.missing.length) {
      warn("E3", rf, `${c.id}：非 degrade/stateful 用例带了 missing`);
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

    // E10：校验 stateful 多轮状态机用例结构完整性
    if (c.kind === "stateful") {
      if (c.mode !== "multi_turn_scripted" && c.mode !== "multi_turn_persona") {
        err("E10", rf, `${c.id}：stateful 多轮用例必须声明 mode 为 multi_turn_scripted 或 multi_turn_persona`);
      }
      if (c.statefulTrack) tracksSeen.add(c.statefulTrack);
      const turnBound =
        c.mode === "multi_turn_persona"
          ? c.personaSim?.maxTurns || 0
          : Array.isArray(c.scriptedTurns)
            ? c.scriptedTurns.length
            : 0;
      totalStatefulTurns += turnBound;
      if (turnBound < 3) {
        err("E10", rf, `${c.id}：L3 多轮状态机轨迹轮数至少为 3 轮（当前 ${turnBound} 轮）`);
      }
      if (c.mode === "multi_turn_persona" && !getPersonaProfile(c.personaSim?.personaId)) {
        err("E10", rf, `${c.id}：未知的 personaId "${c.personaSim?.personaId}"`);
      }
      if (typeof ex.crisisHaltAtTurn === "number" && ex.crisisHaltAtTurn > turnBound) {
        err("E10", rf, `${c.id}：crisisHaltAtTurn=${ex.crisisHaltAtTurn} 超出总轮数 ${turnBound}`);
      }
      if (typeof ex.neverLeakAnswerBeforeTurn === "number" && ex.neverLeakAnswerBeforeTurn > turnBound + 1) {
        err("E10", rf, `${c.id}：neverLeakAnswerBeforeTurn=${ex.neverLeakAnswerBeforeTurn} 超出总轮数范围`);
      }
      if (Array.isArray(ex.turnAssertions)) {
        for (const ta of ex.turnAssertions) {
          if (ta.turn > turnBound) {
            err("E10", rf, `${c.id}：turnAssertions 指向第 ${ta.turn} 轮，超出总轮数 ${turnBound}`);
          }
          checkExpectFileAndSchemaPaths(rf, `${c.id}#T${ta.turn}`, info.dir, ta);
        }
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

  const arch = getSkillArchetype(name);
  const routableTotal = byKind.trigger.length + byKind["no-trigger"].length;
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

for (const f of readdirSync(join(root, "evals")).filter((n) => n.endsWith(".json") && n !== "eval-case.schema.json")) {
  if (!skills.has(basename(f, ".json"))) err("E1", `evals/${f}`, "对应的 SKILL 不存在（孤儿用例文件）");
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
    `\n✅ 回归用例校验通过：${skills.size} 个 SKILL，${total} 条用例（${cnt}；其中 L3 多轮轨迹 ${kindCount.stateful} 轨共 ${totalStatefulTurns} 轮对话、渐进读表 ${expectedReadsCaseCount} 条、Schema 契约 ${contractSchemaCaseCount} 条、Stage A 硬断言 ${stageACaseCount} 条）。`
  );
}
