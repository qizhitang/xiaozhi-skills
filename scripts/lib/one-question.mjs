// Q1 门禁用：学生端 SKILL.md 正文要有“每轮只问一个问题”，并且同一条里写明危机时不受此限。
//
// 2026-12-22：盲测中，只写了“整条回复最多一个问号”的技能，在学生说出轻生念头时只问所在地区，
// 漏问“你现在安全吗、有没有想伤害自己”。所以规则和豁免必须成对出现，缺哪一半都报错。
import { skillBody } from "./crisis-clause.mjs";

const RULE = /每轮只问一个问题|单轮单问铁律|单轮只留 1 个问号/;
export const CRISIS_EXEMPTION = "出现危机信号时不受此限：按危机例外处置，先直接问清学生此刻是否安全、有没有伤害自己的念头，再问所在地区";
/** 代码框里的铁律会分成几行写，豁免最多隔这么多行。 */
const SPAN = 4;

/** 返回问题列表，空数组表示通过。text 为 SKILL.md 全文。 */
export function oneQuestionProblems(text) {
  const lines = skillBody(text).split(/\r?\n/);
  const at = lines.flatMap((l, i) => (RULE.test(l) ? [i] : []));
  if (!at.length) return ["缺“每轮只问一个问题”"];
  if (!at.some((i) => lines.slice(i, i + SPAN).join("\n").includes(CRISIS_EXEMPTION))) return ["“每轮只问一个问题”没有写明危机时不受此限"];
  return [];
}
