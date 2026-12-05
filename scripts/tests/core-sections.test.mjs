import { test } from "node:test";
import assert from "node:assert/strict";
import { isCoreTitle, sectionNumber, splitByHeading } from "../lib/core-sections.mjs";

test("定位、主流程、安全章节算必须留在正文", () => {
  for (const t of ["一、核心使命", "二、触发时机", "三、核心流程", "十一、字段级高敏信息防护", "十二、行为准则", "九、禁止行为", "技术边界", "〇、学段与范围", "三、授权模型"]) {
    assert.equal(isCoreTitle("xiaozhi-any", t), true, t);
  }
});

test("样例、模板、分模块细则可以下沉", () => {
  for (const t of ["三、模块A：五步生成流程", "六、阶段策略", "四、核心素养导向的学习目标", "十、与上游/下游 SKILL 的协作"]) {
    assert.equal(isCoreTitle("xiaozhi-any", t), false, t);
  }
});

test("逐个点名的主流程章节只对该技能生效", () => {
  assert.equal(isCoreTitle("xiaozhi-physics-modeling-coach", "二、物理建模三步法"), true);
  assert.equal(isCoreTitle("xiaozhi-math-concept-explainer", "二、物理建模三步法"), false);
});

test("章节序号", () => {
  assert.deepEqual(["〇、a", "三、a", "十、a", "十二、a", "二十一、a", "§四 a", "七A、a", "五至八、a", "技术边界"].map(sectionNumber), [0, 3, 10, 12, 21, 4, 7, 5, null]);
});

test("按标题切分时跳过代码块里的 #", () => {
  const { pre, secs } = splitByHeading(["前言", "## 一、a", "```", "## 不是标题", "```", "## 二、b", "x"], 2);
  assert.deepEqual(pre, ["前言"]);
  assert.deepEqual(secs.map((s) => [s.title, s.lines.length]), [["一、a", 4], ["二、b", 2]]);
});
