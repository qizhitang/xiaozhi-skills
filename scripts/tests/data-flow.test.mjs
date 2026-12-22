import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalDataFlow, dataFlowProblems, misleadingStorageClaim } from "../lib/data-flow.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const canonical = canonicalDataFlow(readFileSync(join(root, "shared", "platform-conventions.md"), "utf-8"));
const lessonLog = readFileSync(join(root, "teacher", "independent", "xiaozhi-teach-lesson-log", "SKILL.md"), "utf-8").replace(/\r\n/g, "\n");

test("P2：老师端原文通过；删掉、改写、用错端都报错", () => {
  assert.deepEqual(dataFlowProblems(lessonLog, "teacher", canonical), []);
  assert.match(dataFlowProblems(lessonLog.replace(canonical.teacher, ""), "teacher", canonical)[0], /现有 0 条/);
  assert.match(dataFlowProblems(lessonLog.replace(canonical.teacher, canonical.teacher.replace("老师确认后才写入；", "")), "teacher", canonical)[0], /不一致/);
  assert.match(dataFlowProblems(lessonLog.replace(canonical.teacher, canonical.student), "teacher", canonical)[0], /学生端/);
});

test("P2：会写工作区的技能不能声称不写入", () => {
  for (const k of ["none", "readonly"]) assert.match(dataFlowProblems(lessonLog.replace(canonical.teacher, canonical[k]), "teacher", canonical)[0], /lessonLogs/);
});

test("P2：拦住“无痕完成”和把没回复当同意归档，放过明确不归档的写法", () => {
  assert.equal(misleadingStorageClaim("第一行\n当次诊断小结均在当前会话内无痕完成。").line, 2);
  assert.ok(misleadingStorageClaim("**两轮无回复即收尾并归档**：\"先存着\""));
  assert.equal(misleadingStorageClaim("两轮无回复 → 收尾，不归档、不追加提醒"), null);
  assert.equal(misleadingStorageClaim("两轮无回复即收尾，不写入档案"), null);
});
