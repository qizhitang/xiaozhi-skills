import { test } from "node:test";
import assert from "node:assert/strict";
import { deadEditionRef, duplicateSections, selfPointer } from "../lib/section-dups.mjs";

test("R3：同一父级下的同名章节报错，不同父级或代码块里的不算", () => {
  assert.deepEqual(duplicateSections("## 九、协作\n### 9.1 图\n## 十、其他\n## 九、协作\n### 9.2 接口"), [{ title: "九、协作", lines: [1, 4] }]);
  assert.deepEqual(duplicateSections("## 模型A\n### 操作规范\n## 模型B\n### 操作规范"), []);
  assert.deepEqual(duplicateSections("## A\n```\n## A\n```"), []);
});

test("R3：playbook 里指向自己的索引句报错", () => {
  assert.equal(selfPointer("## 九\n\n> 本节其余细化子项已收纳至 `references/extended-playbook.md`。"), 3);
  assert.equal(selfPointer("见 `references/hs-subject-standards.md`"), 0);
});

test("R4：打不开的商业版参考报错", () => {
  assert.equal(deadEditionRef("第一行\n- 商业版扩展参考（开源基础版已省略） — 模板"), 2);
  assert.equal(deadEditionRef("正常内容"), 0);
});
