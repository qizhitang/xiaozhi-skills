import { test } from "node:test";
import assert from "node:assert/strict";
import { hasSection, sectionNumbers, sectionPointers } from "../lib/section-refs.mjs";

const skills = [{ id: "xiaozhi-teach-lesson-planner", name: "教案设计器" }, { id: "xiaozhi-teach-student-analyzer", name: "班级学情分析师" }];
const refs = (line) => sectionPointers(line, skills).map((p) => [p.skill, p.path, p.number]);

test("小节编号：中文、数字、带点、带字母的标题都认，代码块里的样板不算", () => {
  const got = sectionNumbers("# 标题\n## 五、流程\n### 5.1 时间\n## 6. 复盘\n## 七A、小学\n**4.1.1 顺序**\n```text\n## 九、样板\n```\n## 十二、附录");
  assert.deepEqual([...got], ["五", "5.1", "六", "七A", "4.1.1", "十二"]);
});

test("三级标题里的“### 4.”是小条目，不当成第四节", () => {
  const set = sectionNumbers("## 一、原则\n### 4. 语言模式\n## 6. 复盘");
  assert.equal(hasSection(set, { number: "四", raw: "四" }), false);
  assert.equal(hasSection(set, { number: "四", raw: "4" }), true);
  assert.equal(hasSection(set, { number: "六", raw: "六" }), true);
});

test("小节指引：§、第几节、一次写几节、链接写法都认", () => {
  assert.deepEqual(refs("见 SKILL.md §5.1）"), [[null, "SKILL", "5.1"]]);
  assert.deepEqual(refs("照 SKILL 第六节的五步法"), [[null, "SKILL", "六"]]);
  assert.deepEqual(refs("见 SKILL.md §五、§七与第十节。"), [[null, "SKILL", "五"], [null, "SKILL", "七"], [null, "SKILL", "十"]]);
  assert.deepEqual(refs("见 SKILL 第八、九节）"), [[null, "SKILL", "八"], [null, "SKILL", "九"]]);
  assert.deepEqual(refs("见 [`../SKILL.md`](../SKILL.md) §6、§8。"), [[null, "../SKILL", "六"], [null, "../SKILL", "八"]]);
  assert.deepEqual(refs("（SKILL.md 4.2、10.2）"), [[null, "SKILL", "4.2"], [null, "SKILL", "10.2"]]);
  assert.deepEqual(refs("按 `shared/vocab.md` §7 标注"), [[null, "shared/vocab", "七"]]);
  assert.deepEqual(refs("见 `extended-playbook.md`「七、分层输出」§7.3"), [[null, "extended-playbook", "7.3"]]);
});

test("小节指引：写明是别的技能的，按那个技能查", () => {
  assert.deepEqual(refs("见 `xiaozhi-teach-student-analyzer` 的 extended-playbook.md §4.3。"), [["xiaozhi-teach-student-analyzer", "extended-playbook", "4.3"]]);
  assert.deepEqual(refs("课时伸缩表见 lesson-planner SKILL.md §5.1"), [["xiaozhi-teach-lesson-planner", "SKILL", "5.1"]]);
  assert.deepEqual(refs("见教案设计器 SKILL.md 第五节"), [["xiaozhi-teach-lesson-planner", "SKILL", "五"]]);
});

test("不是小节的不算：第几条、第几步、版本号之外的普通句子", () => {
  assert.deepEqual(refs("（`shared/ai-item-check.md` 第 8 条）"), []);
  assert.deepEqual(refs("SKILL.md 第三步再问"), []);
  assert.deepEqual(refs("本 SKILL 不另立口径"), []);
});
