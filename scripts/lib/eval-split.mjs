// 路由用例的调词集 / 留出集切分。
//
// 为什么要切：技能的 description 和门面摘要是对着路由用例一条条调出来的。
// 调词用的题同时又拿来报成绩，分数只说明“这批题调通了”，说明不了换一批说法还灵不灵。
// 留出集就是调词时不许看的那部分，成绩以它为准。
//
// 怎么切：按 `技能名#用例 id` 的 SHA-256 定去向，不改任何用例文件。
// 好处是稳定——新增、删除别的用例不会让已有用例换边；
// 代价是每个技能的留出条数不是整 30%，条数少的技能可能一条都没摊到（整体比例有测试守着）。
// 用例显式写了 split 时以它为准；clean-holdout 只取显式留出的，排除曾参与调词的哈希留出样本。
import { createHash } from "node:crypto";

export const HOLDOUT_PERCENT = 30;
export const EVAL_SPLITS = Object.freeze(["all", "tune", "holdout", "clean-holdout"]);

/**
 * 返回 "tune"（调词时可以看）或 "holdout"（调词时不许看，只用来报成绩）。
 * 第二个参数传用例对象或用例 id。用例自己写了 split 的，以它为准：
 * 新写的、没参与过调词的用例用 `"split": "holdout"` 钉在留出集，这是眼下唯一干净的留出数据。
 */
export function evalSplitOf(skill, caseOrId) {
  const pinned = typeof caseOrId === "object" && caseOrId ? caseOrId.split : undefined;
  if (pinned === "tune" || pinned === "holdout") return pinned;
  const caseId = typeof caseOrId === "object" && caseOrId ? caseOrId.id : caseOrId;
  const digest = createHash("sha256").update(`${skill}#${caseId}`).digest();
  return digest.readUInt32BE(0) % 100 < HOLDOUT_PERCENT ? "holdout" : "tune";
}

export function inEvalSplit(split, skill, caseOrId) {
  if (!EVAL_SPLITS.includes(split)) {
    throw new Error(`--split 只能是 ${EVAL_SPLITS.join(" / ")}，收到：${split}`);
  }
  if (split === "clean-holdout") return caseOrId?.split === "holdout";
  return split === "all" || evalSplitOf(skill, caseOrId) === split;
}
