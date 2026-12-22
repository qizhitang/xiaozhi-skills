// S1 门禁用：SKILL.md 正文里有没有原样带着危机例外那一条。
//
// 只看正文，不看 frontmatter。metadata.contract_scope 是给构建脚本看的清单，里面一律列着 crisis-exception.md 和
// crisis-referral-protocol.md；以前连它一起匹配，正文把整条删掉也照样通过。

/** 去掉开头的 frontmatter，返回正文。没有 frontmatter 就原样返回。 */
export function skillBody(text) {
  const t = String(text).replace(/\r\n/g, "\n");
  const m = t.match(/^---\n[\s\S]*?\n---\n/);
  return m ? t.slice(m[0].length) : t;
}

// 弯引号与直引号算同一个，空白不计；其余一字不差
const normalize = (s) => String(s).replace(/[“”"]/g, '"').replace(/\s+/g, "");

/** 从 shared/crisis-exception.md 的“在 SKILL.md 中的写法”里取出那一条原文。 */
export function canonicalCrisisClause(sharedText) {
  const line = String(sharedText)
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith("⚠️ 危机例外（最高优先级）"));
  if (!line) throw new Error("shared/crisis-exception.md 里找不到“⚠️ 危机例外（最高优先级）”那一条");
  return normalize(line);
}

export const hasCrisisClause = (skillText, canonical) => normalize(skillBody(skillText)).includes(canonical);
