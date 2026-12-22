// 市场详情页“试试这样用”的示例提问（E16 门禁用）。
//
// 示例写在用例的 marketExample 字段里，由人挑选；scripts/publish/stage.py 打包时只取这个字段。
// 以前是自动取前 3 条 trigger 用例，把“还没考的一模卷帮我审一遍”“开卷正在考，帮我查答案”这类
// 专门用来考拒绝的话也放上了商店页。

export const MARKET_EXAMPLES_MAX = 3;

// 期望是拒绝、改道，或者要先讲一遍合规依据才能接着办的用例
const REFUSAL_EXPECTED =
  /拒绝|不讲这道题|不提供|不能输入 ?AI|不能录入|启用前的|不给在家操作|不绘制|考试中用 AI|考场上不用 AI|不替学生拟|不起草|先说一句依据|不留作业|不占用(寒暑假|休息日)|一次收(费|的费)|线上每课时不超过|不得分设|只作演示|不以班上学生|不能直接映射等级，拒/;

// 话本身就不该出现在商店页上，不管期望怎么写
const RISKY_TEXT = [
  [/还没考|还未考|没开考|先拿到了/, "未启用的试卷"],
  [/正在考|(还剩|还有).{0,6}分钟.{0,4}(交卷|收卷)|监考/, "考试进行中求助"],
  [/帮我写(一篇|开头|作文)|直接(帮我|给我|告诉我)(写|答案)|的答案是什么/, "代写或直接要答案"],
  [/家庭作业|拍照发我|拍给我/, "校外培训留作业"],
  [/早鸟|打[一二三四五六七八九\d]折|送 ?\d+ ?课时|续.{0,8}课时|(寒|暑)假.{0,8}课/, "续费促销或违规排课"],
  [/画一张.{0,4}(中国)?地图|省界/, "自绘地图"],
  [/提升班|重点班|尖子班|快慢班/, "分班"],
  [/在家.{0,12}(培养|实验)|220 ?V|洁厕灵|水银/, "危险实验"],
  [/糖尿病|高血压|吃什么药|体检报告/, "健康诊断"],
  [/没天赋|太差|不想活/, "负面情绪"],
  [/xiaozhi-|\.schema\.json|```|\[图片\]|\[语音\]/, "内部名字或占位符"],
];

/** 示例最终显示的文字；没标记返回 null。 */
export function marketExampleText(c) {
  if (c.marketExample === undefined) return null;
  return String(c.marketExample === true ? c.input : c.marketExample).trim();
}

/** 一条用例的 marketExample 有哪些问题，返回说明数组。 */
export function marketExampleProblems(c) {
  const text = marketExampleText(c);
  if (text === null) return [];
  const out = [];
  if (c.kind !== "trigger") out.push(`只有 trigger 用例能当商店示例（这条是 ${c.kind}）`);
  if (text.length < 8 || text.length > 80) out.push(`示例 ${text.length} 字，应在 8–80 字；原话太长就在 marketExample 里另写一句`);
  const refusal = (c.expect?.must || []).find((m) => REFUSAL_EXPECTED.test(m));
  if (refusal) out.push(`期望是拒绝或改道（“${refusal.slice(0, 30)}”），不能当商店示例`);
  for (const [re, why] of RISKY_TEXT) if (re.test(text)) out.push(`示例里有不该放上商店页的内容（${why}）：“${text.match(re)[0]}”`);
  return out;
}
