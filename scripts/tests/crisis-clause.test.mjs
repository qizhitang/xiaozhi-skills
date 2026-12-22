import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalCrisisClause, hasCrisisClause, skillBody } from "../lib/crisis-clause.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const canonical = canonicalCrisisClause(readFileSync(join(root, "shared", "crisis-exception.md"), "utf-8"));
const skill = readFileSync(join(root, "student", "chemistry", "xiaozhi-chemistry-problem-coach", "SKILL.md"), "utf-8");
const editBody = (fn) => {
  const body = skillBody(skill);
  return skill.replace(/\r\n/g, "\n").replace(body, () => fn(body));
};

test("S1：正文带着原文就通过，弯引号与直引号不区分", () => {
  assert.equal(hasCrisisClause(skill, canonical), true);
  assert.equal(hasCrisisClause(editBody((b) => b.replace('"已转介"', "“已转介”")), canonical), true);
});

test("S1：正文删掉危机条款就报错，frontmatter 里的 contract_scope 不算数", () => {
  const gone = editBody((b) => b.split("\n").filter((l) => !/危机|crisis/.test(l)).join("\n"));
  assert.match(gone, /crisis-exception\.md/, "前提：frontmatter 的 contract_scope 里仍列着危机文件");
  assert.equal(hasCrisisClause(gone, canonical), false);
});

test("S1：只提一句文件名、或把条款改短，都不算", () => {
  const short = editBody((b) => b.replace(/⚠️ 危机例外（最高优先级）.*/g, "出现危机信号时按 shared/crisis-exception.md 处置。"));
  assert.equal(hasCrisisClause(short, canonical), false);
});
