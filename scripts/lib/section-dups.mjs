// R3 / R4 门禁用：参考资料里被拆成两半的同名章节、指向自己的索引句、打不开的“商业版扩展参考”。

/** 同一父级下同级同名的标题（代码块里的不算）；返回 [{title, lines}]。 */
export function duplicateSections(text) {
  const seen = new Map();
  const path = [];
  let fence = false;
  String(text).split(/\r?\n/).forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const m = !fence && l.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) return;
    const level = m[1].length;
    while (path.length && path[path.length - 1].level >= level) path.pop();
    const key = [...path.map((p) => p.id), level + m[2]].join("\u0000");
    path.push({ level, id: level + m[2] + "@" + (i + 1) });
    seen.set(key, [...(seen.get(key) || []), i + 1]);
  });
  return [...seen].filter(([, v]) => v.length > 1).map(([k, v]) => ({ title: k.split("\u0000").pop().slice(1), lines: v }));
}

/** playbook 里“其余内容见 references/extended-playbook.md”是指向自己；返回行号或 0。 */
export function selfPointer(text) {
  return String(text).split(/\r?\n/).findIndex((l) => /(?:收纳至|其余.{0,12}见)\s*`?references\/extended-playbook\.md/.test(l)) + 1;
}

/** 随包内容里不该出现用户打不开的资料；返回行号或 0。 */
export function deadEditionRef(text) {
  return String(text).split(/\r?\n/).findIndex((l) => /商业版扩展参考|开源基础版已省略/.test(l)) + 1;
}
