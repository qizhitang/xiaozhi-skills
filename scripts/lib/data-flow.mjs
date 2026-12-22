// P2 门禁用：SKILL.md 正文对“数据存不存”的说法要和实际读写一致。
//
// 2026-12-21：86 个技能结尾都写着“当次诊断小结均在当前会话内无痕完成”，其中不少会在确认后写档案或工作区，
// 等于对老师和家长说错了数据留存，被 ClawHub 扫描指出。现在只认 shared/platform-conventions.md §四 的四条原文。
import { skillBody } from "./crisis-clause.mjs";

const KINDS = { 学生端: "student", 老师端: "teacher", 只读: "readonly", 不存储: "none" };

/** 从 shared/platform-conventions.md 取出四条“数据去向”原文：{student, teacher, readonly, none}。 */
export function canonicalDataFlow(sharedText) {
  const out = {};
  for (const line of String(sharedText).split(/\r?\n/)) {
    const m = line.match(/^(学生端|老师端|只读|不存储)：(> \*\*数据去向\*\*：.+)$/);
    if (m) out[KINDS[m[1]]] = m[2].trim();
  }
  for (const k of Object.values(KINDS)) if (!out[k]) throw new Error(`shared/platform-conventions.md §四 缺“数据去向”原文：${k}`);
  return out;
}

const CLAIMS_NO_TRACE = /无痕完成|全程无痕|不留任何痕迹/;
const SILENCE_AS_CONSENT = /(?:无回复|没有回复|没回复)[^。；\n]{0,40}(?<!不)(?:并归档|归档本次|存入档案)/;

/** 返回问题列表，空数组表示通过。side：student / teacher；text 为 SKILL.md 全文。 */
export function dataFlowProblems(text, side, canonical) {
  const body = skillBody(text);
  const lines = body.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("> **数据去向**"));
  const kind = Object.keys(canonical).find((k) => lines[0] === canonical[k]);
  const problems = [];
  if (lines.length !== 1) problems.push(`应有且只有一条“数据去向”，现有 ${lines.length} 条`);
  else if (!kind) problems.push("“数据去向”与 shared/platform-conventions.md §四 的原文不一致");
  else if ((kind === "student" || kind === "teacher") && kind !== side) problems.push(`用了${kind === "student" ? "学生端" : "老师端"}的“数据去向”`);
  const scope = text.match(/^\s*contract_scope:\s*(\{.*\})\s*$/m);
  if (scope && (kind === "none" || kind === "readonly")) {
    const c = JSON.parse(scope[1]);
    const writes = [...(c.workspace?.write || []), ...(c.dna_profile?.write || []), ...(c.handover?.emit || [])];
    if (writes.length) problems.push(`声称不写入，但 contract_scope 声明了写入或交接：${writes.join("、")}`);
  }
  return problems;
}

/** 正文与 references 都不能有的说法；返回 {line, text} 或 null。 */
export function misleadingStorageClaim(text) {
  const lines = String(text).split(/\r?\n/);
  const i = lines.findIndex((l) => CLAIMS_NO_TRACE.test(l) || SILENCE_AS_CONSENT.test(l));
  return i < 0 ? null : { line: i + 1, text: lines[i].trim().slice(0, 60) };
}
