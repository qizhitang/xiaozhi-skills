#!/usr/bin/env node
// 把仓库根 shared/ 的共享约定与声明式跨技能契约同步进每个 SKILL 目录，使单个技能包自包含。
// v3.0 纯声明式架构：彻底废除自然语言散文否定词正则抓取（NEG / mentioned / parseReadWrite），
// 100% 由各 SKILL.md 内联的 metadata.contract_scope 驱动最小权限 JSON Schema 确定性裁剪与动态错题路由表。
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sharedDir = join(root, "shared");
const checkOnly = process.argv.includes("--check");

const BANNER = (src) => {
  if (!src) return "<!-- 本文件由 scripts/sync-shared.mjs 从仓库根 shared/ 自动生成，用于让单个技能包自包含。\n" +
    "     请勿直接编辑；需要修改请改仓库根目录下的同名文件，然后运行 npm run sync:shared -->\n\n";
  const m = src.match(/^(?:student|teacher|tools)\/(?:[\w-]+\/)*?(xiaozhi-[\w-]+)\/((?:[\w-]+\/)*)[^/]+$/);
  const file = src.split("/").pop();
  const where = m ? `技能 ${m[1]} 的 ${m[2].replace(/\/$/, "") || "根"} 目录下的 ${file}` : `仓库根 ${dirname(src).replace(/\\/g, "/")} 目录下的 ${file}`;
  return `<!-- 本文件由 scripts/sync-shared.mjs 从${where} 自动生成，用于让单个技能包自包含。\n` +
    "     请勿直接编辑；需要修改请改那份原件，然后运行 npm run sync:shared -->\n\n";
};

const sources = readdirSync(sharedDir)
  .filter((f) => f.endsWith(".md"))
  .sort()
  .map((f) => ({ name: f, body: readFileSync(join(sharedDir, f), "utf-8") }));

if (!sources.length) {
  console.error("❌ 仓库根 shared/ 下没有 .md 文件");
  process.exit(1);
}

const CONTRACTS = [
  { as: "handover-protocol.schema.json", src: "student/general/xiaozhi-skill-coordinator/schemas/handover-protocol.schema.json", owner: "xiaozhi-skill-coordinator" },
  { as: "dna-profile.schema.json", src: "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json", owner: "xiaozhi-learning-dna" },
  { as: "english-error-dimension-table.md", src: "student/english/xiaozhi-english-grammar-coach/references/english-error-dimension-table.md", owner: "xiaozhi-english-grammar-coach" },
  { as: "chinese-error-dimension-table.md", src: "student/chinese/xiaozhi-chinese-reading-decoder/references/chinese-error-dimension-table.md", owner: "xiaozhi-chinese-reading-decoder" },
  { as: "chinese-hs-recitation-list.md", src: "student/chinese/xiaozhi-chinese-classical-revival/references/chinese-hs-recitation-list.md", owner: "xiaozhi-chinese-classical-revival" },
  { as: "biology-hs-student-activities.md", src: "student/biology/xiaozhi-biology-inquiry-coach/references/biology-hs-student-activities.md", owner: "xiaozhi-biology-inquiry-coach" },
  { as: "physics-diagram-guide.md", src: "student/physics/xiaozhi-physics-problem-coach/references/physics-diagram-guide.md", owner: "xiaozhi-physics-problem-coach" },
  { as: "physics-error-dimension-table.md", src: "student/physics/xiaozhi-physics-error-dna/references/physics-error-dimension-table.md", owner: "xiaozhi-physics-error-dna" },
  { as: "chemistry-error-dimension-table.md", src: "student/chemistry/xiaozhi-chemistry-error-dna/references/chemistry-error-dimension-table.md", owner: "xiaozhi-chemistry-error-dna" },
  { as: "history-error-dimension-table.md", src: "student/history/xiaozhi-history-source-analyzer/references/history-error-dimension-table.md", owner: "xiaozhi-history-source-analyzer" },
  { as: "biology-error-dimension-table.md", src: "student/biology/xiaozhi-biology-error-dna/references/biology-error-dimension-table.md", owner: "xiaozhi-biology-error-dna" },
  { as: "geography-error-dimension-table.md", src: "student/geography/xiaozhi-geography-map-reader/references/geography-error-dimension-table.md", owner: "xiaozhi-geography-map-reader" },
  { as: "geography-hs-practice-activities.md", src: "teacher/geography/xiaozhi-teach-geography-lesson-planner/references/geography-hs-practice-activities.md", owner: "xiaozhi-teach-geography-lesson-planner" },
  { as: "hs-subject-standards.md", src: "teacher/general/xiaozhi-teach-exam-designer/references/hs-subject-standards.md", owner: "xiaozhi-teach-exam-designer" },
  { as: "lab-safety.md", src: "shared/contracts/lab-safety.md", owner: null },
  { as: "off-campus-training.md", src: "shared/contracts/off-campus-training.md", owner: null },
  { as: "ebbinghaus-schedule.md", src: "student/general/xiaozhi-im-reminder/references/ebbinghaus-schedule.md", owner: "xiaozhi-im-reminder" },
  { as: "cross-subject-connections.md", src: "student/general/xiaozhi-learning-dna/references/cross-subject-connections.md", owner: "xiaozhi-learning-dna" },
  { as: "experiment-types.md", src: "teacher/physics/xiaozhi-teach-physics-experiment-coach/references/experiment-types.md", owner: "xiaozhi-teach-physics-experiment-coach" },
  { as: "class-teaching-workspace.schema.json", src: "teacher/general/schemas/class-teaching-workspace.schema.json", toDirs: ["teacher/general", "teacher/math", "teacher/physics", "teacher/chemistry", "teacher/history", "teacher/biology", "teacher/geography", "teacher/chinese", "teacher/english"], owner: null },
  { as: "solo-teacher-workspace.schema.json", src: "teacher/independent/schemas/solo-teacher-workspace.schema.json", toDirs: ["teacher/independent"], owner: null },
  { as: "wrong-answer-handover.example.json", src: "student/general/xiaozhi-skill-coordinator/schemas/examples/wrong-answer-handover.example.json", owner: "xiaozhi-skill-coordinator" },
  { as: "reminder-enqueue.example.json", src: "student/general/xiaozhi-skill-coordinator/schemas/examples/reminder-enqueue.example.json", owner: "xiaozhi-skill-coordinator" },
  { as: "deep-analysis-writeback.example.json", src: "student/general/xiaozhi-skill-coordinator/schemas/examples/deep-analysis-writeback.example.json", owner: "xiaozhi-skill-coordinator" },
  { as: "crisis-referral-protocol.md", src: "student/general/xiaozhi-learning-dna/references/crisis-referral-protocol.md", owner: null, toAll: true },
].map((c) => {
  const p = join(root, c.src);
  if (!existsSync(p)) { console.error(`❌ 契约源文件不存在：${c.src}`); process.exit(1); }
  return { ...c, body: readFileSync(p, "utf-8") };
});

function findSkillDirs(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if ([".git", "node_modules", ".claude", ".dist", ".stage", ".open-export", "packages", "facades", "region-packs", "docs", "scripts", "shared"].includes(name)) continue;
    const p = join(dir, name);
    if (!statSync(p).isDirectory()) continue;
    if (existsSync(join(p, "SKILL.md"))) acc.push(p);
    else findSkillDirs(p, acc);
  }
  return acc;
}
const skillDirs = findSkillDirs(root).sort();

const rel = (p) => relative(root, p).replace(/\\/g, "/");
const norm = (s) => s.split(String.fromCharCode(13)).join("");
const CRLF = String.fromCharCode(13, 10), LF = String.fromCharCode(10);
const withEolOf = (text, like) => (like.includes(CRLF) ? norm(text).split(LF).join(CRLF) : norm(text));

export function parseInlineContractScope(skillText) {
  const lines = skillText.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  let inMeta = false;
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const line = lines[i];
    if (/^metadata:\s*$/.test(line)) { inMeta = true; continue; }
    if (inMeta && /^\S/.test(line)) inMeta = false;
    if (inMeta) {
      const m = line.match(/^  contract_scope:\s*(\{.+\})\s*$/);
      if (m) {
        try { return JSON.parse(m[1]); } catch { return null; }
      }
    }
  }
  return null;
}

const DEFAULT_ERROR_HUBS = [
  "xiaozhi-correction-notebook",
  "xiaozhi-math-error-dna",
  "xiaozhi-physics-error-dna",
  "xiaozhi-chemistry-error-dna",
  "xiaozhi-history-source-analyzer",
  "xiaozhi-biology-error-dna",
  "xiaozhi-geography-map-reader",
  "xiaozhi-chinese-grammar-tracker",
  "xiaozhi-chinese-reading-decoder",
  "xiaozhi-english-grammar-coach",
  "xiaozhi-english-reading-decoder",
];

const INLINE_SCOPES = new Map();
for (const d of skillDirs) {
  const sn = d.split(/[\\/]/).pop();
  const cs = parseInlineContractScope(readFileSync(join(d, "SKILL.md"), "utf-8"));
  if (cs) INLINE_SCOPES.set(sn, cs);
}

export function getActiveErrorHubs(scopesMap = INLINE_SCOPES) {
  if (!scopesMap || scopesMap.size === 0) return [...DEFAULT_ERROR_HUBS];
  const hubs = [];
  for (const [sn, cs] of scopesMap.entries()) {
    const role = cs?.handover?.error_hub_role;
    if (role && role !== "none") hubs.push(sn);
  }
  return hubs.length ? hubs.sort() : [...DEFAULT_ERROR_HUBS];
}

const DNA_MASTER = (() => {
  let cached;
  return () => {
    if (cached !== undefined) return cached;
    const c = CONTRACTS.find((x) => x.as === "dna-profile.schema.json");
    try { cached = c ? JSON.parse(c.body) : null; } catch { cached = null; }
    return cached;
  };
})();

function scopeJson(name, body, skillName, scopeOrSkillText, dirRel = "") {
  const declScope = (scopeOrSkillText && typeof scopeOrSkillText === "object")
    ? scopeOrSkillText
    : (typeof scopeOrSkillText === "string" && parseInlineContractScope(scopeOrSkillText)) || INLINE_SCOPES.get(skillName) || {};

  let obj;
  try { obj = JSON.parse(body); } catch { return body; }
  const props = obj.properties || {};
  const top = Object.keys(props);
  const keep = new Set(), paths = [];
  const isDna = /dna-profile/.test(name);

  if (isDna) {
    const dnaCfg = declScope.dna_profile || {};
    const rawPaths = Array.isArray(dnaCfg.paths) && dnaCfg.paths.length
      ? dnaCfg.paths
      : [
          ...(dnaCfg.read || []),
          ...(dnaCfg.write || []),
          ...(dnaCfg.subject_extensions || []).map((s) => `subjectExtensions.${s}`),
          ...(dnaCfg.general_extensions || []).map((g) => `extensions.${g}`),
        ];

    for (const k of top) {
      if ((k === "subjectExtensions" || k === "extensions") && props[k] && props[k].properties) {
        const subs = Object.keys(props[k].properties).filter((s) =>
          rawPaths.some((p) => p === `${k}.${s}` || p.startsWith(`${k}.${s}.`))
        );
        if (subs.length) {
          keep.add(k);
          const kept = {};
          for (const s of subs) {
            let inner = props[k].properties[s];
            if (k === "subjectExtensions" && inner && inner.properties) {
              const all = Object.keys(inner.properties);
              const ks = all.filter((f) => rawPaths.includes(`subjectExtensions.${s}.${f}`));
              if (ks.length && ks.length < all.length) {
                const keepF = new Set([...ks, ...(Array.isArray(inner.required) ? inner.required : [])]);
                inner = { ...inner, properties: Object.fromEntries(Object.entries(inner.properties).filter(([f]) => keepF.has(f))) };
                ks.forEach((f) => paths.push(`${k}.${s}.${f}`));
              } else {
                paths.push(`${k}.${s}`);
              }
            } else {
              paths.push(`${k}.${s}`);
            }
            kept[s] = inner;
          }
          props[k] = { ...props[k], properties: kept };
        }
        continue;
      }
      if (rawPaths.includes(k)) {
        keep.add(k);
        paths.push(k);
      }
    }
  }

  let rwScope = null, roleNote = "";
  const RECEIVERS = { "xiaozhi-learning-dna": true, "xiaozhi-im-reminder": true };
  const WA_RECEIVE_ONLY = new Set([
    "xiaozhi-math-error-dna",
    "xiaozhi-physics-error-dna",
    "xiaozhi-chemistry-error-dna",
    "xiaozhi-biology-error-dna",
  ]);

  if (/-workspace\.schema\.json$/.test(name)) {
    const ws = declScope.workspace || {};
    const rk = (ws.read || []).filter((k) => k in props);
    const wk = (ws.write || []).filter((k) => k in props);
    if (rk.length || wk.length) {
      keep.clear(); paths.length = 0;
      for (const k of new Set([...rk, ...wk])) { keep.add(k); paths.push(k); }
      rwScope = { reads: rk.slice().sort(), writes: wk.slice().sort(), fields: {} };
      const wanted = new Map();
      for (const k of keep) {
        const rf = ws.rawReads?.[k] || ws.fields?.[k]?.reads || [];
        const wf = ws.rawWrites?.[k] || ws.fields?.[k]?.writes || [];
        const fields = new Set([...rf, ...wf]);
        const node = props[k];
        const target = (node && node.type === "array" && node.items) ? node.items : node;
        const resolved = target && typeof target.$ref === "string" && target.$ref.startsWith("#/$defs/") ? (obj.$defs || {})[target.$ref.slice(8)] : target;
        if (!resolved || !resolved.properties) continue;
        const has = (f) => f in resolved.properties;
        const info = {};
        if (rf.some(has)) info.reads = rf.filter(has);
        if (wf.some(has)) info.writes = wf.filter(has);
        if (Object.keys(info).length) rwScope.fields[k] = info;
        if (!fields.size) continue;
        const set = wanted.get(resolved) || new Set();
        wanted.set(resolved, set);
        fields.forEach((f) => set.add(f));
      }
      for (const [def, fields] of wanted) {
        const have = Object.keys(def.properties).filter((f) => fields.has(f));
        if (!have.length) continue;
        const keepF = new Set([...have, ...(Array.isArray(def.required) ? def.required : [])]);
        def.properties = Object.fromEntries(Object.entries(def.properties).filter(([f]) => keepF.has(f)));
      }
    } else if (Array.isArray(ws.paths) && ws.paths.length) {
      for (const k of top) {
        if (ws.paths.includes(k)) { keep.add(k); paths.push(k); }
      }
    }
  }

  let kinds = null;
  if (/handover-protocol/.test(name)) {
    const ho = declScope.handover || {};
    const declaredTypes = Array.isArray(ho.activeTypes) && ho.activeTypes.length
      ? ho.activeTypes
      : [...new Set([...(ho.emit || []), ...(ho.receive || [])])];
    const enumAll = (((props.handoverType || {}).enum) || []);
    kinds = enumAll.filter((k) => declaredTypes.includes(k));
    for (const k of ["sessionId", "protocolVersion", "handoverType", "sender", "recipient", "payload", "timestamp", "consent"]) {
      if (k in props) keep.add(k);
    }
    if (kinds.length) {
      props.handoverType = { ...props.handoverType, enum: kinds };
      const kindsOf = (c) => {
        const h = c && c.if && c.if.properties && c.if.properties.handoverType;
        if (!h) return null;
        if (h.const) return [h.const];
        if (Array.isArray(h.enum)) return h.enum;
        return null;
      };
      if (Array.isArray(obj.allOf)) obj.allOf = obj.allOf.filter((c) => { const ks = kindsOf(c); return !ks || ks.some((k) => kinds.includes(k)); });
      const needed = new Set();
      for (const c of obj.allOf || []) {
        const req = c && c.then && c.then.properties && c.then.properties.payload && c.then.properties.payload.required;
        if (Array.isArray(req)) req.forEach((r) => needed.add(r));
      }
      if (props.payload && props.payload.properties && needed.size) {
        props.payload = { ...props.payload, properties: Object.fromEntries(Object.entries(props.payload.properties).filter(([k]) => needed.has(k))) };
      }

      const pp = props.payload && props.payload.properties;
      const TARGET_FIELD = {
        concept_graph: "graphUpdates",
        emotion_dimension: "emotionUpdates",
        growth_milestones: "milestone",
        subject_extension: "subjectExtensionPatch",
        extension: "extensionPatch",
        safety_record: "safetyRecordEntry",
        weak_knowledge_points: "weakKnowledgePointUpdates",
        interest_dna: "interestUpdates",
      };
      const TARGET_KIND = (v) => (v === "subject_extension" || v === "extension") ? "subject_profile_writeback" : "profile_writeback";
      let keptTargets = null;

      if (pp && pp.profileData && pp.profileData.properties && pp.profileData.properties.updateTarget && Array.isArray(pp.profileData.properties.updateTarget.enum)) {
        const allT = pp.profileData.properties.updateTarget.enum;
        let keepT = allT.filter((v) => (ho.updateTarget || []).includes(v)).filter((v) => kinds.includes(TARGET_KIND(v)));
        if (!keepT.length && kinds.includes("subject_profile_writeback")) keepT = allT.filter((v) => v === "subject_extension");
        if (!keepT.length && kinds.includes("profile_writeback")) keepT = allT.filter((v) => TARGET_KIND(v) === "profile_writeback" && v !== "safety_record" && v !== "emotion_dimension");
        keptTargets = keepT.length ? keepT : allT;
        if (keepT.length && keepT.length < allT.length) {
          const dropF = new Set(allT.filter((v) => !keepT.includes(v)).map((v) => TARGET_FIELD[v]).filter(Boolean));
          const sub = Object.fromEntries(Object.entries(pp.profileData.properties).filter(([k]) => !dropF.has(k)));
          sub.updateTarget = { ...pp.profileData.properties.updateTarget, enum: keepT };
          const dnaM = DNA_MASTER();
          const extDefs = dnaM && dnaM.properties && dnaM.properties.extensions && dnaM.properties.extensions.properties;
          if (sub.extensionPatch && extDefs) {
            const subs = Object.keys(extDefs).filter((s) => (ho.extensionPatch || []).includes(s));
            if (subs.length) {
              sub.extensionPatch = {
                type: "object",
                description: `extension 时：只允许写 ${subs.map((s) => "extensions." + s).join("、")}`,
                properties: Object.fromEntries(subs.map((s) => [s, { type: "object" }])),
                additionalProperties: false,
              };
            }
          }
          const ud = pp.profileData.properties.updateTarget.description;
          if (typeof ud === "string") {
            const segs = ud.split("；").filter((s) => keepT.some((k) => s.trim().startsWith(k + "：")));
            if (segs.length) sub.updateTarget.description = segs.join("；"); else delete sub.updateTarget.description;
          }
          pp.profileData = {
            ...pp.profileData,
            properties: sub,
            required: Array.isArray(pp.profileData.required) ? pp.profileData.required.filter((r) => !dropF.has(r)) : pp.profileData.required,
          };
          if (Array.isArray(pp.profileData.allOf)) {
            const inner = pp.profileData.allOf.filter((c) => { const u = c && c.if && c.if.properties && c.if.properties.updateTarget; return !u || !u.const || keepT.includes(u.const); });
            if (inner.length) pp.profileData.allOf = inner; else delete pp.profileData.allOf;
          }
        }
      }

      if (Array.isArray(obj.allOf)) {
        const tgtOf = (c) => {
          const pl = c && c.if && c.if.properties && c.if.properties.payload;
          const pd = pl && pl.properties && pl.properties.profileData;
          const u = pd && pd.properties && pd.properties.updateTarget;
          return u && u.const ? u.const : null;
        };
        obj.allOf = obj.allOf.filter((c) => { const u = tgtOf(c); return !u || (keptTargets || []).includes(u); });
        if (!obj.allOf.length) delete obj.allOf;
      }

      if (pp && pp.reminderData && pp.reminderData.properties && pp.reminderData.properties.type && Array.isArray(pp.reminderData.properties.type.enum)) {
        const allR = pp.reminderData.properties.type.enum;
        const keepR = allR.filter((v) => (ho.reminderType || []).includes(v));
        if (keepR.length && keepR.length < allR.length) {
          pp.reminderData = { ...pp.reminderData, properties: { ...pp.reminderData.properties, type: { ...pp.reminderData.properties.type, enum: keepR } } };
        }
      }

      if (props.consent && props.consent.properties) {
        const always = new Set(["crossSkillSharing", "verifiedAt"]);
        const TIED = {
          reminderConsent: () => kinds.some((k) => /^reminder_/.test(k)),
          teacherWritebackConsent: () => kinds.includes("teacher_writeback"),
          emotionTrackingConsent: () => (keptTargets || []).includes("emotion_dimension"),
          interestTrackingConsent: () => (keptTargets || []).includes("interest_dna"),
        };
        const keepC = Object.keys(props.consent.properties).filter((k) =>
          always.has(k) || (k in TIED ? TIED[k]() : (ho.consent || []).includes(k))
        );
        if (keepC.length < Object.keys(props.consent.properties).length) {
          props.consent = {
            ...props.consent,
            properties: Object.fromEntries(Object.entries(props.consent.properties).filter(([k]) => keepC.includes(k))),
            required: Array.isArray(props.consent.required) ? props.consent.required.filter((r) => keepC.includes(r)) : props.consent.required,
          };
        }
      }

      if (props.handoverType && typeof props.handoverType.description === "string") {
        const segs = props.handoverType.description.replace(/^交接类型：/, "").split("；").filter((s) => kinds.some((k) => s.trim().startsWith(k + "=")));
        if (segs.length) props.handoverType = { ...props.handoverType, description: segs.join("；") };
      }

      const pp3 = props.payload && props.payload.properties;
      if (pp3 && pp3.profileData) {
        const wb = kinds.filter((k) => k === "profile_writeback" || k === "subject_profile_writeback");
        if (wb.length) pp3.profileData = { ...pp3.profileData, description: `DNA回写专属结构。handoverType 为 ${wb.join(" / ")} 时必填` };
      }
      if (pp3 && pp3.reminderData) {
        const rk = kinds.filter((k) => /^reminder_/.test(k));
        if (rk.length) pp3.reminderData = { ...pp3.reminderData, description: `提醒专属结构。handoverType 为 ${rk.join(" / ")} 时必填` };
      }

      if (Array.isArray(obj.allOf)) obj.allOf = obj.allOf.map((c) => {
        const h = c && c.if && c.if.properties && c.if.properties.handoverType;
        if (h && Array.isArray(h.enum)) return { ...c, if: { ...c.if, properties: { ...c.if.properties, handoverType: { ...h, enum: h.enum.filter((k) => kinds.includes(k)) } } } };
        return c;
      });

      const subj = (dirRel.match(/^(?:student|teacher)\/(math|physics|chemistry|history|biology|geography|chinese|english)\//) || [])[1];
      const pp2 = props.payload && props.payload.properties;
      if (subj && pp2 && pp2.wrongAnswerData && pp2.wrongAnswerData.properties) {
        const wp = { ...pp2.wrongAnswerData.properties };
        if (wp.subject && Array.isArray(wp.subject.enum)) wp.subject = { ...wp.subject, enum: [subj] };
        const own = {
          physics: "physicsBasicDimension",
          chemistry: "chemistryDimension",
          history: "historyDimension",
          biology: "biologyDimension",
          geography: "geographyDimension",
          chinese: "chineseDimension",
          english: "englishDimension",
          math: null,
        }[subj];
        for (const k of Object.keys(wp)) if (/Dimension$/.test(k) && k !== "basicDimension" && k !== own) delete wp[k];
        pp2.wrongAnswerData = { ...pp2.wrongAnswerData, properties: wp, required: Array.isArray(pp2.wrongAnswerData.required) ? pp2.wrongAnswerData.required.filter((r) => r in wp) : pp2.wrongAnswerData.required };
      }
      if (subj && pp2 && pp2.profileData && pp2.profileData.properties && pp2.profileData.properties.subjectExtensionPatch) {
        const dnaS = DNA_MASTER();
        const subDefs = dnaS?.properties?.subjectExtensions?.properties?.[subj]?.properties;
        const subKeys = subDefs
          ? Object.keys(subDefs).filter((k) => (ho.subjectExtensionPatch || []).includes(`${subj}.${k}`) || (ho.subjectExtensionPatch || []).includes(k))
          : [];
        const typeOf = (def) => {
          let d = def;
          for (let i = 0; i < 5 && d && d.$ref; i++) {
            const r = d.$ref.match(/^#\/\$defs\/([\w-]+)$/);
            d = r && dnaS.$defs ? dnaS.$defs[r[1]] : null;
          }
          return (d && d.type) || "object";
        };
        const branch = subKeys.length
          ? { type: "object", properties: Object.fromEntries(subKeys.map((k) => [k, { type: typeOf(subDefs[k]) }])), additionalProperties: false }
          : { type: "object" };
        pp2.profileData.properties.subjectExtensionPatch = {
          type: "object",
          description: `subject_extension 时：只允许本学科分支 subjectExtensions.${subj}${subKeys.length ? "，且只写 " + subKeys.join("、") : ""}`,
          properties: { [subj]: branch },
          additionalProperties: false,
        };
      }

      const activeErrorHubs = getActiveErrorHubs();
      const DEST = {
        wrong_answer_handover: activeErrorHubs,
        deep_analysis_writeback: ["xiaozhi-correction-notebook"],
        profile_writeback: ["xiaozhi-learning-dna"],
        subject_profile_writeback: ["xiaozhi-learning-dna"],
        reminder_enqueue: ["xiaozhi-im-reminder"],
        reminder_sync: [],
        teacher_writeback: ["xiaozhi-learning-dna"],
      };
      if (props.recipient && Array.isArray(props.recipient.enum)) {
        const waKeep = (r) => !subj || r === "xiaozhi-correction-notebook";
        const fixed = new Set(kinds.flatMap((k) => (DEST[k] || []).filter((r) => k !== "wrong_answer_handover" || waKeep(r))));
        const openKinds = kinds.filter((k) => !(DEST[k] || []).length);
        const men = openKinds.length ? props.recipient.enum.filter((r) => r !== skillName && (ho.recipient || []).includes(r)) : [];
        const rs = props.recipient.enum.filter((r) => (fixed.has(r) || men.includes(r)) && r !== skillName);
        if (rs.length) props.recipient = { ...props.recipient, enum: rs };
      }

      if (RECEIVERS[skillName]) {
        const senders = (props.sender && Array.isArray(props.sender.enum) ? props.sender.enum : []).filter((s) => s !== skillName);
        if (props.sender && senders.length) props.sender = { ...props.sender, enum: senders };
        if (props.recipient && Array.isArray(props.recipient.enum)) props.recipient = { ...props.recipient, enum: skillName === "xiaozhi-learning-dna" ? [skillName] : [...new Set([skillName, ...props.recipient.enum])] };
        roleNote = `本技能是接收方：sender 为各写入方，recipient 为自己；保留全部写回目标与字段以校验来件。`;
      } else if (props.sender && Array.isArray(props.sender.enum) && props.sender.enum.includes(skillName)) {
        props.sender = { ...props.sender, enum: [skillName] };
      }

      if (subj && kinds.includes("wrong_answer_handover") && props.sender && props.recipient && Array.isArray(props.recipient.enum)) {
        const NB = "xiaozhi-correction-notebook";
        const waIn = DEST.wrong_answer_handover.includes(skillName) || (ho.error_hub_role && ho.error_hub_role !== "none");
        const waOut = !WA_RECEIVE_ONLY.has(skillName) && ho.error_hub_role !== "dedicated_error_dna";
        const outRule = { properties: { sender: { const: skillName }, recipient: { const: NB } } };
        const inRule = { properties: { sender: { const: NB }, recipient: { const: skillName } } };
        if (waIn) {
          props.sender = { ...props.sender, enum: [skillName, NB] };
          props.recipient = { ...props.recipient, enum: [...new Set([...props.recipient.enum, skillName])] };
        }
        const others = kinds.filter((k) => k !== "wrong_answer_handover");
        obj.allOf = [
          ...(obj.allOf || []),
          { if: { properties: { handoverType: { const: "wrong_answer_handover" } }, required: ["handoverType"] }, then: !waIn ? outRule : waOut ? { oneOf: [outRule, inRule] } : inRule },
          ...(waIn && others.length ? [{ if: { properties: { handoverType: { enum: others } }, required: ["handoverType"] }, then: { properties: { sender: { const: skillName }, recipient: { not: { const: skillName } } } } }] : []),
        ];
        const waText = !waIn ? "本技能→通用错题本（错题的初次收录与计数只归错题本）"
          : waOut ? "本技能→通用错题本（本次错题的初次收录），通用错题本→本技能（深度归因）"
          : "通用错题本→本技能（本技能只收不发：错题的初次收录与计数只归错题本）";
        const d = props.handoverType && props.handoverType.description;
        if (typeof d === "string") props.handoverType = { ...props.handoverType, description: d.split("；").map((s) => s.trim().startsWith("wrong_answer_handover=") ? "wrong_answer_handover=" + waText : s).join("；") };
        roleNote += !waIn ? "wrong_answer_handover 只发给通用错题本。"
          : waOut ? "wrong_answer_handover 两个方向：本技能把本次错题交给通用错题本，也接收错题本转来的错题做深度归因；其余交接类型 sender 为本技能。"
          : "wrong_answer_handover 本技能只收不发：来件 sender 为通用错题本、recipient 为本技能；其余交接类型 sender 为本技能。";
      }
    }
  }

  const pruned = Object.fromEntries(Object.entries(props).filter(([k]) => keep.has(k)));
  const droppedN = top.length - Object.keys(pruned).length;
  const scopeList = kinds ? kinds : paths.sort();
  const note = rwScope
    ? `本副本随 ${skillName} 分发，已按其 SKILL.md metadata.contract_scope 声明裁剪：读 ${rwScope.reads.join("、") || "无"}；写 ${rwScope.writes.join("、") || "无"}（同一键既读又写时，读/写各自的子字段列在 x-skill-scope.fields；删去 ${droppedN} 个顶层字段）。完整定义在归属技能处。${roleNote}`
    : scopeList.length
    ? `本副本随 ${skillName} 分发，已按其 SKILL.md metadata.contract_scope 声明裁剪：只保留声明白名单内的${kinds ? "交接类型" : "字段"}（共 ${scopeList.length} 项，删去 ${droppedN} 个顶层字段）。完整定义在归属技能处。${roleNote}`
    : `本副本随 ${skillName} 分发。该技能 metadata.contract_scope 未声明本 schema 的数据读写字段——副本仅为交接契约的类型参照；已删去全部 ${droppedN} 个数据字段。`;

  if (isDna && paths.length) obj.description = `学习DNA 档案结构——随 ${skillName} 分发的裁剪副本，只含 ${paths.join("、")}；完整定义见归属技能 xiaozhi-learning-dna 的 dna-profile.schema.json`;
  const head = {};
  for (const k of ["$schema", "$id", "title"]) if (k in obj) head[k] = obj[k];
  head["x-distributed-to"] = skillName;
  head["x-skill-scope"] = rwScope ? { note, paths: scopeList, ...rwScope } : { note, paths: scopeList };
  for (const [k, v] of Object.entries(obj)) if (!(k in head)) head[k] = (k === "properties") ? pruned : (k === "required" && Array.isArray(v)) ? v.filter((r) => keep.has(r)) : v;

  if (head.$defs && typeof head.$defs === "object") {
    const refsIn = (v, acc) => {
      if (Array.isArray(v)) v.forEach((x) => refsIn(x, acc));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "$ref" && typeof x === "string" && x.startsWith("#/$defs/")) acc.add(x.slice(8).split("/")[0]); else refsIn(x, acc); }
      return acc;
    };
    const used = refsIn(Object.fromEntries(Object.entries(head).filter(([k]) => k !== "$defs")), new Set());
    let grew = true;
    while (grew) { grew = false; for (const d of [...used]) if (head.$defs[d]) for (const r of refsIn(head.$defs[d], new Set())) if (!used.has(r)) { used.add(r); grew = true; } }
    const kept = Object.fromEntries(Object.entries(head.$defs).filter(([k]) => used.has(k)));
    if (Object.keys(kept).length) head.$defs = kept; else delete head.$defs;
  }
  return JSON.stringify(head, null, 2) + String.fromCharCode(10);
}

const SNAPSHOT = join(root, "scripts", "snapshots", "x-skill-scope.json");
const SNAPSHOT_NOTE = "由 scripts/sync-shared.mjs 从各 SKILL.md 内联 metadata.contract_scope 确定性编译生成，请勿手改（npm run sync:shared 重新生成，npm run check 核对）。";
const uniqSorted = (a) => [...new Set(a)].sort();

function scopeSummary(copyText) {
  const j = JSON.parse(copyText);
  const s = j["x-skill-scope"] || {};
  const out = {};
  if (Array.isArray(s.paths)) out.paths = uniqSorted(s.paths);
  if (Array.isArray(s.reads)) out.reads = uniqSorted(s.reads);
  if (Array.isArray(s.writes)) out.writes = uniqSorted(s.writes);
  if (s.fields && Object.keys(s.fields).length) {
    out.fields = Object.fromEntries(Object.keys(s.fields).sort().map((k) =>
      [k, Object.fromEntries(Object.keys(s.fields[k]).sort().map((rw) => [rw, uniqSorted(s.fields[k][rw])]))]));
  }
  const p = j.properties || {};
  const en = (x) => (x && Array.isArray(x.enum) ? uniqSorted(x.enum) : null);
  const pl = (p.payload && p.payload.properties) || {};
  const pd = (pl.profileData && pl.profileData.properties) || {};
  const put = (k, v) => { if (v && v.length) out[k] = v; };
  put("sender", en(p.sender));
  put("recipient", en(p.recipient));
  put("updateTarget", en(pd.updateTarget));
  put("reminderType", en(pl.reminderData && pl.reminderData.properties && pl.reminderData.properties.type));
  put("wrongAnswerSubject", en(pl.wrongAnswerData && pl.wrongAnswerData.properties && pl.wrongAnswerData.properties.subject));
  put("consent", p.consent && p.consent.properties ? uniqSorted(Object.keys(p.consent.properties)) : null);
  const sep = pd.subjectExtensionPatch && pd.subjectExtensionPatch.properties;
  put("subjectExtensionPatch", sep ? uniqSorted(Object.entries(sep).flatMap(([subj, b]) => (b && b.properties ? Object.keys(b.properties).map((k) => subj + "." + k) : [subj]))) : null);
  const ep = pd.extensionPatch && pd.extensionPatch.properties;
  put("extensionPatch", ep ? uniqSorted(Object.keys(ep)) : null);
  return out;
}

const formatSnapshot = (obj) => JSON.stringify(obj, null, 2)
  .replace(/\[\n\s+("[^"\n]*"(?:,\n\s+"[^"\n]*")*)\n\s*\]/g, (m, inner) => "[" + inner.split(/,\n\s+/).join(", ") + "]") + LF;

function main() {
  let written = 0, contractCopies = 0;
  const stale = [], extra = [], snapshot = {};

  for (const dir of skillDirs) {
    const target = join(dir, "shared");
    const skillName = dir.split(/[\\/]/).pop();
    const skillText = readFileSync(join(dir, "SKILL.md"), "utf-8");
    const inlineScope = INLINE_SCOPES.get(skillName) || parseInlineContractScope(skillText) || {};

    const wanted = [...sources.map((s) => ({ name: s.name, body: s.body }))];
    for (const c of CONTRACTS) {
      if (!c.toAll) {
        if (c.owner === skillName) continue;
        const inDirs = c.toDirs && c.toDirs.some((d) => rel(dir).startsWith(d + "/"));
        const declHas = inlineScope?.shared_contracts?.includes(c.as);
        if (!inDirs && !declHas && !skillText.includes(`shared/${c.as}`)) continue;
      }
      wanted.push({ name: c.as, body: c.body, src: c.src });
      contractCopies++;
    }

    if (!checkOnly && !existsSync(target)) mkdirSync(target, { recursive: true });

    for (const { name, body, src } of wanted) {
      const dest = join(target, name);
      const want = name.endsWith(".schema.json") ? scopeJson(name, body, skillName, inlineScope, rel(dir)) : name.endsWith(".json") ? body : BANNER(src) + body;
      if (name.endsWith(".schema.json")) (snapshot[skillName] ||= {})[name] = scopeSummary(want);
      const cur = existsSync(dest) ? readFileSync(dest, "utf-8") : null;
      if (cur !== null && norm(cur) === norm(want)) continue;
      if (checkOnly) stale.push(`${rel(dest)}${cur === null ? "（缺失）" : "（与源不一致）"}`);
      else { writeFileSync(dest, withEolOf(want, cur !== null ? cur : body), "utf-8"); written++; }
    }

    if (existsSync(target)) {
      const allowed = new Set(wanted.map((w) => w.name));
      for (const f of readdirSync(target)) {
        if (allowed.has(f)) continue;
        if (checkOnly) extra.push(rel(join(target, f)));
        else { rmSync(join(target, f)); written++; }
      }
    }
  }

  const ordered = { $comment: SNAPSHOT_NOTE };
  for (const k of Object.keys(snapshot).sort()) ordered[k] = Object.fromEntries(Object.keys(snapshot[k]).sort().map((n) => [n, snapshot[k][n]]));
  const snapText = formatSnapshot(ordered);
  const snapCur = existsSync(SNAPSHOT) ? readFileSync(SNAPSHOT, "utf-8") : null;
  const snapCopies = Object.values(snapshot).reduce((n, v) => n + Object.keys(v).length, 0);
  let snapChanged = [];
  if (snapCur === null || norm(snapCur) !== norm(snapText)) {
    if (checkOnly) {
      let old = null;
      try { old = snapCur ? JSON.parse(snapCur) : null; } catch { old = null; }
      if (old) snapChanged = [...new Set([...Object.keys(old), ...Object.keys(ordered)])]
        .filter((k) => k !== "$comment" && JSON.stringify(old[k]) !== JSON.stringify(ordered[k])).sort();
      stale.push(`${rel(SNAPSHOT)}${snapCur === null ? "（缺失）" : `（与当前裁剪结果不一致，涉及 ${snapChanged.length} 个技能）`}`);
    } else {
      mkdirSync(dirname(SNAPSHOT), { recursive: true });
      writeFileSync(SNAPSHOT, withEolOf(snapText, snapCur !== null ? snapCur : LF), "utf-8");
      written++;
    }
  }

  if (checkOnly) {
    if (stale.length || extra.length) {
      console.error("\n请运行 npm run sync:shared 后重新提交。\n");
      process.exit(1);
    }
    console.log(`✅ 共享约定副本一致：${skillDirs.length} 个 SKILL × ${sources.length} 份共享约定 + ${contractCopies} 份跨技能契约副本；x-skill-scope 快照 ${Object.keys(snapshot).length} 个技能 ${snapCopies} 份 schema 副本`);
  } else {
    console.log(`✅ 已同步：${skillDirs.length} 个 SKILL × ${sources.length} 份共享约定 + ${contractCopies} 份跨技能契约副本，写入/更新 ${written} 个文件`);
  }
}

if (!globalThis.__syncSharedLibraryOnly) main();

export { scopeJson, scopeSummary, formatSnapshot };
