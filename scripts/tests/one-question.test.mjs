import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CRISIS_EXEMPTION, oneQuestionProblems } from "../lib/one-question.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, "student", p, "SKILL.md"), "utf-8").replace(/\r\n/g, "\n");
// 一条写成一行，一条在代码框里分三行写
const samples = ["math/xiaozhi-math-concept-explainer", "biology/xiaozhi-biology-chart-reader"].map(read);

test("Q1：一行写法和分行写法都通过", () => {
  for (const s of samples) assert.deepEqual(oneQuestionProblems(s), []);
});

test("Q1：只有规则、没有危机豁免时报错", () => {
  for (const s of samples) assert.match(oneQuestionProblems(s.replace(CRISIS_EXEMPTION, ""))[0], /危机时不受此限/);
});

test("Q1：没有规则，或规则只写在 frontmatter 里时报错", () => {
  assert.match(oneQuestionProblems("---\nname: x\n---\n正文\n")[0], /缺/);
  assert.match(oneQuestionProblems("---\nname: x\ndescription: 每轮只问一个问题\n---\n正文\n")[0], /缺/);
});
