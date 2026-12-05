// 哪些章节必须留在 SKILL.md 正文、不能下沉到 references/extended-playbook.md。
//
// 技能激活时只有 SKILL.md 正文一定在上下文里，references/ 要模型自己决定去读。所以定位、主流程、
// 安全与行为规则放正文；样例、模板、长表、分模块细则才下沉。check-skills 的 S2_CORE_IN_BODY
// 与 scripts/restore-core-sections.mjs 共用这里的判定。

const NUM = "〇一二三四五六七八九十";

// 按章节标题匹配，全库通用。
export const CORE_TITLE_RE = new RegExp(
  [
    // 定位与入口
    "核心使命", "核心理念", "核心原则", "核心铁律", "触发时机", "总览", "技术边界", "使用边界", "前置条件", "默认边界",
    // 主流程
    "核心流程", "核心方法", "核心联动流程", "核心输出结构", "路由规则",
    // 安全、授权与行为
    "行为准则", "行为规范", "禁止行为", "高敏", "授权", "隐私", "沟通边界", "主权", "自检", "脱敏", "更正、删除",
  ].join("|"),
);

// 标题里没有上面这些词、但就是该技能主流程的章节，逐个点名。
export const EXTRA_CORE_TITLES = {
  "xiaozhi-physics-concept-intuition": ["三步直觉建立法"],
  "xiaozhi-physics-modeling-coach": ["物理建模三步法"],
  "xiaozhi-physics-error-dna": ["五维错误分类体系"],
  "xiaozhi-math-error-dna": ["通用四维"],
  "xiaozhi-feynman-learning": ["基础工作模式：四跳验证"],
  "xiaozhi-weekly-review": ["三维度复盘框架"],
  "xiaozhi-interest-explorer": ["探索框架"],
  "xiaozhi-chinese-grammar-tracker": ["检测操作规程"],
  "xiaozhi-teach-lesson-planner": ["UbD 逆向设计三阶段"],
  "xiaozhi-teach-biology-lesson-planner": ["课堂结构：一节课的闭环"],
  "xiaozhi-teach-geography-lesson-planner": ["课堂结构：一节课的闭环"],
  "xiaozhi-teach-history-lesson-planner": ["课堂结构：一节课的闭环"],
  "xiaozhi-teach-chemistry-lesson-planner": ["三重表征课堂结构"],
};

// 这 4 个技能在 npm run evals:vcr 的离线回放磁带里。磁带按“SKILL.md 全文 + 读到的文件内容”寻址，
// 正文一改回放就不命中，要用被测模型的密钥重录（--vcr=record）。重录之前先不动它们，也先不拦。
// 搬回去的做法：node scripts/restore-core-sections.mjs --write --only <技能名>，然后重录磁带，再把名字从这里删掉。
export const PENDING_RERECORD = [
  "xiaozhi-math-problem-solving-coach",
  "xiaozhi-physics-concept-intuition",
  "xiaozhi-teach-exam-designer",
  "xiaozhi-teach-lesson-log",
];

/** 章节标题去掉“## ”后的文字 → 是否必须留在正文。〇 号章节（进入条件、默认边界）一律算。 */
export function isCoreTitle(skill, title) {
  const t = String(title).trim();
  if (/^§?\s*〇/.test(t)) return true;
  if (CORE_TITLE_RE.test(t)) return true;
  return (EXTRA_CORE_TITLES[skill] || []).some((x) => t.includes(x));
}

/** “十二、xxx”“§三 xxx”“七A、xxx”“五至八、xxx” → 章节序号；没有序号返回 null。 */
export function sectionNumber(title) {
  const m = String(title).trim().match(new RegExp(`^§?\\s*([${NUM}]+)`));
  if (!m) return null;
  const s = m[1];
  if (s === "〇") return 0;
  const i = s.indexOf("十");
  if (i === -1) return NUM.indexOf(s[0]);
  const tens = i === 0 ? 1 : NUM.indexOf(s[0]);
  const ones = s.length > i + 1 ? NUM.indexOf(s[i + 1]) : 0;
  return tens * 10 + ones;
}

/** 按某一级标题切开（跳过代码块里的 #）。返回 { pre: 行[], secs: [{ title, lines }] }，lines 含标题行。 */
export function splitByHeading(lines, level = 2) {
  const mark = "#".repeat(level) + " ";
  const pre = [];
  const secs = [];
  let cur = null;
  let fence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence && line.startsWith(mark)) {
      cur = { title: line.slice(mark.length).trim(), lines: [line] };
      secs.push(cur);
    } else (cur ? cur.lines : pre).push(line);
  }
  return { pre, secs };
}
