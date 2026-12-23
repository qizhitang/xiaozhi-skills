// 小节指引：“见 SKILL.md §5.1”“见 extended-playbook.md 第六节”这类写法，所指文件里要真有这一节。
// 小节从正文搬到手册后，别的文件里的旧指引很容易漏改；文件路径没错，引用检查看不出来。
const CN = "〇一二三四五六七八九十";
const NUM = "[〇零一二三四五六七八九十]+[A-Z]?|\\d+(?:\\.\\d+)*[A-Z]?";
const toCn = (n) => n <= 10 ? CN[n] : n < 20 ? `十${CN[n - 10]}` : `${CN[Math.floor(n / 10)]}十${n % 10 ? CN[n % 10] : ""}`;
// §6 与“第六节”、## 6. 与 ## 六、是同一个编号；5.1 这类带点的原样比
const norm = (x) => /^\d+$/.test(x) && +x < 100 ? toCn(+x) : x.replace(/零/g, "〇");

const HEADING = new RegExp(`^(#{1,6})\\s+(?:§|第)?\\s*(${NUM})(?:附)?(?=[、.．节\\s（:：])`);
const BOLD_HEADING = /^\*\*(\d+(?:\.\d+)+)\s/;

/** 这个小节在不在：number 是统一后的编号，raw 是原文写法 */
export const hasSection = (set, { number, raw }) => set.has(number) || (/^\d+$/.test(raw) && set.has(raw));

/** 文件里有哪些小节编号（代码块里的标题是样板，不算） */
export function sectionNumbers(text) {
  const set = new Set(); let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:>\s*)?```/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const h = line.match(HEADING), b = line.match(BOLD_HEADING);
    // 三级及以下的“### 4.”是小条目，不是“第四节”：保留数字原样，只有写成 §4 才对得上
    if (h) set.add(h[1].length > 2 && /^\d+$/.test(h[2]) ? h[2] : norm(h[2]));
    else if (b) set.add(norm(b[1]));
  }
  return set;
}

// “第 8 条”“第三步”“第 2 题”不是小节：写成“第”的必须跟“节”（“第八、九节”也算），写成 § 的不用
const ONE = `(?:§\\s*(?:${NUM})(?:\\s*节)?|第\\s*(?:${NUM})(?:\\s*[、，,/与和及到至—–-]\\s*第?\\s*(?:${NUM}))*\\s*节|\\d+(?:\\.\\d+)+)`;
const SEP = "\\s*[、，,/与和及到至—–-]?\\s*";
const POINTER = new RegExp(`(?:([\\w./-]*?)([\\w-]+)\\.md|\\bSKILL)\`?(?:\\]\\([^)]*\\))?\\s*(?:「[^」]*」)?\\s*的?\\s*(${ONE}(?:${SEP}${ONE})*)`, "g");
const EACH = new RegExp(`(?:§|第)?\\s*(${NUM})`, "g");

/**
 * 一行里的小节指引。
 * skills：[{ id, name }]，用来认“xiaozhi-x 的 SKILL.md §4.3”“教案设计器 SKILL.md §5.1”指的是哪个技能；没写技能名的算本技能。
 * 返回 [{ skill: id|null, path: "SKILL" 或写到的路径（不含 .md）, number, raw, text }]
 */
export function sectionPointers(line, skills = []) {
  const out = [];
  for (const m of line.matchAll(POINTER)) {
    const before = line.slice(0, m.index).replace(/[\s`*（(「的]+$/, "");
    const id = before.match(/((?:xiaozhi-)?[a-z]+(?:-[a-z]+)+)$/)?.[1];
    const skill = skills.find((s) => id && [id, `xiaozhi-${id}`, `xiaozhi-teach-${id}`].includes(s.id)) || skills.find((s) => s.name && before.endsWith(s.name));
    const path = m[2] ? `${m[1] || ""}${m[2]}` : "SKILL";
    for (const [, x] of m[3].matchAll(EACH)) out.push({ skill: skill?.id || null, path, number: norm(x), raw: x, text: m[0].trim() });
  }
  return out;
}
