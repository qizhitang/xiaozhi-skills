#!/usr/bin/env node
// 校验全库 JSON Schema 自身有效性 + examples/ 下示例数据 + 关键枚举与 shared/vocab.md 一致。
// 用法：npm run check:schemas
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_VERSION = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")).version;
const schemas = [
  "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json",
  "student/general/xiaozhi-skill-coordinator/schemas/handover-protocol.schema.json",
  "teacher/independent/schemas/solo-teacher-workspace.schema.json",
  "teacher/general/schemas/class-teaching-workspace.schema.json",
];
const ERROR_DIM = ["概念模糊", "计算失误", "读题失误", "方法用错"];
const WEAK = ["待处理", "初步弱项", "突破中", "顽固弱项", "已攻克"];
const MASTERY = ["会复述", "会解释", "真正掌握"];

let failed = false;
const fail = (m) => { failed = true; console.error("❌ " + m); };
const ok = (m) => console.log("✅ " + m);

for (const rel of schemas) {
  const p = join(root, rel);
  if (!existsSync(p)) { fail(`schema 不存在：${rel}`); continue; }
  const schema = JSON.parse(readFileSync(p, "utf-8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  let validate;
  try { validate = ajv.compile(schema); ok(`schema 有效：${rel}`); }
  catch (e) { fail(`schema 编译失败：${rel} → ${e.message}`); continue; }

  const exDir = join(dirname(p), "examples");
  if (existsSync(exDir)) {
    for (const f of readdirSync(exDir).filter((x) => x.endsWith(".json"))) {
      const data = JSON.parse(readFileSync(join(exDir, f), "utf-8"));
      if (validate(data)) ok(`示例通过：${relative(root, join(exDir, f))}`);
      else fail(`示例不合规：${relative(root, join(exDir, f))}\n${JSON.stringify(validate.errors, null, 2)}`);
    }
  }
  // 枚举一致性（与 shared/vocab.md）
  const text = JSON.stringify(schema);
  const has = (arr) => text.includes(JSON.stringify(arr));
  if (rel.includes("dna-profile")) {
    if (!has(ERROR_DIM)) fail("dna-profile：errorDimension 枚举与 vocab §1 不一致");
    if (!has(WEAK)) fail("dna-profile：weaknessStatus 枚举与 vocab §4 不一致");
    if (!has(MASTERY)) fail("dna-profile：masteryLevel 枚举与 vocab §6 不一致");
    for (const bad of ["概念理解错误", "审题习惯问题", "策略选择错误"]) if (text.includes(bad)) fail(`dna-profile 仍含废弃词：${bad}`);
    for (const k of ["consentGivenBy", "ageBand", "parentSharingConsent", "emotionSharingWithParent", "teacherWritebackConsent"]) if (!text.includes(`"${k}"`)) fail(`dna-profile 缺授权位：${k}`);
    for (const k of ["subjectExtensions", "extensions", "safetyRecord"]) if (!schema.properties[k]) fail(`dna-profile 缺顶层扩展：${k}`);
  }
  // 协议版本兼容性校验（支持单值 enum 或 v3.0 协议范围 pattern）
  if (rel.includes("dna-profile")) {
    const svDef = schema.properties.meta.properties.schemaVersion;
    const svOk = Array.isArray(svDef.enum)
      ? svDef.enum.includes(REPO_VERSION)
      : (typeof svDef.pattern === "string" && new RegExp(svDef.pattern).test(REPO_VERSION) && !new RegExp(svDef.pattern).test("1.0.0"));
    if (!svOk) fail(`dna-profile：schemaVersion 未兼容当前版本 ${REPO_VERSION}`);
    else ok(`dna-profile schemaVersion 兼容校验通过：${REPO_VERSION}`);
  }
  if (rel.includes("handover")) {
    const n = schema.properties.sender.enum.length;
    if (n < 57) fail(`handover：sender 枚举仅 ${n} 个，应覆盖全库 SKILL`);
    if (!has(ERROR_DIM)) fail("handover：basicDimension 枚举与 vocab §1 不一致");
    if (!schema.properties.handoverType.enum.includes("deep_analysis_writeback")) fail("handover：缺 deep_analysis_writeback");
    if (!schema.properties.handoverType.enum.includes("reminder_enqueue")) fail("handover：缺 reminder_enqueue");
    const pvDef = schema.properties.protocolVersion;
    const pvOk = Array.isArray(pvDef.enum)
      ? pvDef.enum.includes(REPO_VERSION)
      : (typeof pvDef.pattern === "string" && new RegExp(pvDef.pattern).test(REPO_VERSION) && !new RegExp(pvDef.pattern).test("1.0.0"));
    if (!pvOk) fail(`handover：protocolVersion 未兼容当前版本 ${REPO_VERSION}`);
    else ok(`handover protocolVersion 兼容校验通过：${REPO_VERSION}`);
  }
  if (rel.includes("solo-teacher")) {
    const st = schema.$defs.homeworkFollowup.properties.status.enum;
    if (st.includes("overdue")) fail("solo-teacher：status 不应含 overdue，逾期由 overdueDays 派生");
    if (!schema.$defs.homeworkFollowup.properties.overdueDays) fail("solo-teacher：缺 overdueDays");
    if (!schema.$defs.lessonLog.properties.date) fail("solo-teacher：lessonLog 缺 date");
    if (!schema.$defs.coursePackage.properties.expiryDate) fail("solo-teacher：coursePackage 缺 expiryDate");
    if (!schema.$defs.lessonEvent.properties.status.enum.includes("trial")) fail("solo-teacher：lessonEvent.status 缺 trial");
    if (!schema.$defs.studentCard.properties.guardianCommunicationPreference.enum) fail("solo-teacher：guardianCommunicationPreference 必须为 enum");
  }
}

// 跨 schema：solo-teacher 与 dna-profile 的 SKILL 名集合应与目录一致
const skillDirs = [];
for (const side of ["student", "teacher"]) for (const cat of readdirSync(join(root, side))) {
  const cp = join(root, side, cat);
  if (!existsSync(join(cp))) continue;
  for (const d of readdirSync(cp)) if (existsSync(join(cp, d, "SKILL.md"))) skillDirs.push(d);
}
const hs = JSON.parse(readFileSync(join(root, schemas[1]), "utf-8"));
const missing = skillDirs.filter((d) => !hs.properties.sender.enum.includes(d));
if (missing.length) fail("handover sender 枚举缺少目录中的 SKILL：" + missing.join(", "));
else ok(`handover sender/recipient 覆盖全部 ${skillDirs.length} 个 SKILL`);


// 校验 v3.0 L3 区域考情插拔包（schemas/region-pack.schema.json + region-packs/*.xzpack.json）
const rpSchemaPath = join(root, "schemas/region-pack.schema.json");
const rpDir = join(root, "region-packs");
if (existsSync(rpSchemaPath) && existsSync(rpDir)) {
  const ajvRp = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajvRp);
  const validateRp = ajvRp.compile(JSON.parse(readFileSync(rpSchemaPath, "utf-8")));
  for (const f of readdirSync(rpDir).filter((x) => x.endsWith(".xzpack.json"))) {
    const packData = JSON.parse(readFileSync(join(rpDir, f), "utf-8"));
    if (validateRp(packData)) ok(`区域考情包合规：region-packs/${f}`);
    else fail(`区域考情包不合规：region-packs/${f}\n${JSON.stringify(validateRp.errors, null, 2)}`);
  }
}


// 校验全库 87 个 SKILL.md 头部符合 schemas/skill-frontmatter.schema.json，且区域考情包单槽位 <= 400 Token
{
  const fmSchemaPath = join(root, "schemas/skill-frontmatter.schema.json");
  if (existsSync(fmSchemaPath)) {
    const ajvFm = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajvFm);
    const validateFm = ajvFm.compile(JSON.parse(readFileSync(fmSchemaPath, "utf-8")));
    let fmCount = 0;
    const parseFm = (text) => {
      const lines = text.split(/\r?\n/);
      if (lines[0]?.trim() !== "---") return null;
      const fm = {}; let i = 1;
      const coerce = (v) => {
        if (v.startsWith("{") && v.endsWith("}")) { try { return JSON.parse(v); } catch {} }
        if (v.startsWith("[") && v.endsWith("]")) return v.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
        const c = v.replace(/^["']|["']$/g, "");
        return /^\d+$/.test(c) && !v.startsWith('"') && !v.startsWith("'") ? Number(c) : c;
      };
      while (i < lines.length && lines[i].trim() !== "---") {
        const m = lines[i].match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
        if (!m) { i++; continue; }
        const [, key, rawVal] = m; const val = rawVal.trim();
        if (/^[>|]-?$/.test(val)) {
          const buf = []; i++;
          while (i < lines.length && (lines[i].startsWith("  ") || lines[i].trim() === "") && lines[i].trim() !== "---") { buf.push(lines[i].trim()); i++; }
          fm[key] = buf.join(val.startsWith(">") ? "" : "\n"); continue;
        }
        if (val === "" && key === "metadata") {
          const md = {}; i++;
          while (i < lines.length && /^  \S/.test(lines[i])) {
            const mm = lines[i].match(/^  ([A-Za-z_][\w-]*):\s*(.*)$/); if (!mm) { i++; continue; }
            const v2 = mm[2].trim();
            if (v2 === "") { const l2 = []; i++; while (i < lines.length && /^    -\s+/.test(lines[i])) { l2.push(lines[i].replace(/^\s+-\s+/, "").trim()); i++; } md[mm[1]] = l2; continue; }
            md[mm[1]] = coerce(v2); i++;
          }
          fm.metadata = md; continue;
        }
        if (val === "") { const list = []; i++; while (i < lines.length && /^\s+-\s+/.test(lines[i])) { list.push(lines[i].replace(/^\s+-\s+/, "").trim()); i++; } fm[key] = list; continue; }
        fm[key] = coerce(val); i++;
      }
      return fm;
    };
    for (const side of ["student", "teacher", "tools"]) {
      const base = join(root, side); if (!existsSync(base)) continue;
      (function walk(d) {
        for (const n of readdirSync(d)) {
          const p = join(d, n);
          if (!existsSync(p) || ["shared", "references", "schemas", "evals"].includes(n)) continue;
          const sk = join(p, "SKILL.md");
          if (existsSync(sk)) {
            const fmObj = parseFm(readFileSync(sk, "utf-8"));
            if (validateFm(fmObj)) fmCount++;
            else fail(`skill-frontmatter 不合规：${n}\n${JSON.stringify(validateFm.errors, null, 2)}`);
          } else {
            try { if (readdirSync(p)) walk(p); } catch {}
          }
        }
      })(base);
    }
    ok(`skill-frontmatter 强契约校验通过：全部 ${fmCount} 个 SKILL`);
  }
  if (existsSync(rpDir)) {
    for (const f of readdirSync(rpDir).filter((x) => x.endsWith(".xzpack.json"))) {
      const packData = JSON.parse(readFileSync(join(rpDir, f), "utf-8"));
      for (const [subj, sdata] of Object.entries(packData.subjects || {})) {
        for (const [slot, text] of Object.entries(sdata.skillInjectionSlots || {})) {
          let cjk = 0, ascii = 0;
          for (const ch of String(text)) { if (ch.charCodeAt(0) > 127) cjk++; else ascii++; }
          const est = Math.ceil(cjk * 1.2 + ascii / 3.8);
          if (est > 400) fail(`区域考情包槽位超 400 Token 预算：${f} -> ${subj}.${slot} (${est} tokens)`);
        }
      }
    }
  }
}

if (failed) { console.error("\nschema 校验未通过。"); process.exit(1); }
console.log("\n🎉 schema 校验全部通过");
