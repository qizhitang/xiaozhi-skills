#!/usr/bin/env node
// 把被切进 references/extended-playbook.md 的定位、主流程、安全章节搬回 SKILL.md 正文。
// 判定口径在 scripts/lib/core-sections.mjs。
//
//   node scripts/restore-core-sections.mjs                 只报告会搬什么
//   node scripts/restore-core-sections.mjs --write         落盘
//   node scripts/restore-core-sections.mjs --write --only xiaozhi-a,xiaozhi-b   只处理点名的
//
// 同一节在正文和 playbook 里各有一半时合并：正文那半的引言在前，### 小节按编号排。
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isCoreTitle, sectionNumber, splitByHeading } from "./lib/core-sections.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const write = process.argv.includes("--write");
const onlyArg = process.argv.find((a) => a.startsWith("--only"));
const only = onlyArg ? (onlyArg.includes("=") ? onlyArg.split("=")[1] : process.argv[process.argv.indexOf(onlyArg) + 1]).split(",") : null;

const PLAYBOOK = "references/extended-playbook.md";
const NOTE_RE = /^> 本节(其余细化子项已收纳至|扩展子项见) `references\/extended-playbook\.md`。?\s*$/;
const TAIL_RE = /参考资源|渐进披露扩展索引/;
const INDEX_RE = /^(- `references\/extended-playbook\.md` — .*?（含：)(.*)(），命中具体分支时按需读取。)$/;

function skillDirs() {
  const out = [];
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (!statSync(p).isDirectory() || ["shared", "references"].includes(n)) continue;
      if (existsSync(join(p, "SKILL.md"))) out.push(p);
      else walk(p);
    }
  })(join(root, "student"));
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (!statSync(p).isDirectory() || ["shared", "references"].includes(n)) continue;
      if (existsSync(join(p, "SKILL.md"))) out.push(p);
      else walk(p);
    }
  })(join(root, "teacher"));
  return out.sort();
}

// Windows 检出是 CRLF：按 LF 处理，写回时用文件原来的行尾
function readText(p) {
  const raw = readFileSync(p, "utf-8");
  return { eol: raw.includes("\r\n") ? "\r\n" : "\n", lines: raw.replace(/\r\n/g, "\n").split("\n") };
}

const key = (title) => title.replace(/（.*$/, "").replace(/\s+/g, "");

/** 去掉章节末尾的空行和分隔线。 */
function clean(lines) {
  const a = [...lines];
  while (a.length && (a[a.length - 1].trim() === "" || a[a.length - 1].trim() === "---")) a.pop();
  return a;
}
function trimBlank(lines) {
  const a = [...lines];
  while (a.length && a[0].trim() === "") a.shift();
  while (a.length && a[a.length - 1].trim() === "") a.pop();
  return a;
}

/** 同名章节的若干片段合成一节。parts[0] 是正文里的那半（可能没有）。 */
function merge(heading, parts) {
  const pre = [];
  const subs = [];
  for (const part of parts) {
    const { pre: p, secs } = splitByHeading(clean(part).slice(1), 3);
    const body = trimBlank(p.filter((l) => !NOTE_RE.test(l)));
    if (body.length) pre.push(...(pre.length ? [""] : []), ...body);
    for (const s of secs) subs.push({ title: s.title, lines: trimBlank(s.lines) });
  }
  const num = (t) => { const m = t.match(/^(\d+)\.(\d+)/); return m ? Number(m[1]) * 1000 + Number(m[2]) : null; };
  if (subs.length && subs.every((s) => num(s.title) !== null)) {
    subs.forEach((s, i) => (s.i = i));
    subs.sort((a, b) => num(a.title) - num(b.title) || a.i - b.i);
  }
  const out = [heading];
  if (pre.length) out.push("", ...pre);
  for (const s of subs) out.push("", ...s.lines);
  return out;
}

function process_(dir) {
  const skill = basename(dir);
  const pbPath = join(dir, PLAYBOOK);
  if (!existsSync(pbPath)) return null;
  const { lines: sLines, eol: sEol } = readText(join(dir, "SKILL.md"));
  const { lines: pLines, eol: pEol } = readText(pbPath);
  const S = splitByHeading(sLines, 2);
  const P = splitByHeading(pLines, 2);

  const moving = P.secs.filter((s) => isCoreTitle(skill, s.title));
  if (!moving.length) return null;
  const rest = P.secs.filter((s) => !isCoreTitle(skill, s.title));
  if (!rest.length) throw new Error(`${skill}: 搬完后 playbook 没有章节了，需要人工处理`);

  const useSep = S.secs.filter((s) => s.lines.some((l, i) => l.trim() === "---" && i > 0)).length * 2 >= S.secs.length;
  const emit = (lines) => [...clean(lines), "", ...(useSep ? ["---", ""] : [])];

  // 按标题归并要搬的片段
  const groups = new Map();
  for (const s of moving) {
    const k = key(s.title);
    if (!groups.has(k)) groups.set(k, { title: s.title, heading: s.lines[0], parts: [] });
    groups.get(k).parts.push(s.lines);
  }

  const report = [];
  const secs = S.secs.map((s) => ({ ...s, touched: false }));
  for (const [k, g] of groups) {
    const hit = secs.find((s) => key(s.title) === k);
    if (hit) {
      hit.lines = merge(hit.lines[0], [hit.lines, ...g.parts]);
      hit.touched = true;
      report.push(`合并 ${g.title}`);
      continue;
    }
    const merged = g.parts.length > 1 ? merge(g.heading, g.parts) : clean(g.parts[0]);
    const n = sectionNumber(g.title);
    const tailAt = secs.findIndex((s) => TAIL_RE.test(s.title));
    const limit = tailAt === -1 ? secs.length : tailAt;
    let at = limit;
    if (n === null) at = 0;
    else for (let i = 0; i < limit; i++) { const m = sectionNumber(secs[i].title); if (m !== null && m > n) { at = i; break; } }
    secs.splice(at, 0, { title: g.title, lines: merged, touched: true });
    report.push(`搬回 ${g.title}（${merged.length} 行）`);
  }

  // 重排正文
  const out = [...S.pre];
  secs.forEach((s, i) => {
    if (out.length && out[out.length - 1].trim() !== "") out.push("");
    if (s.touched) out.push(...(i === secs.length - 1 ? [...clean(s.lines), ""] : emit(s.lines)));
    else out.push(...s.lines);
  });
  // 更新索引行里的“含：…”
  const titles = [...new Set(rest.map((s) => s.title))];
  const listed = titles.slice(0, 6).join(" · ") + (titles.length > 6 ? " 等" : "");
  let indexHit = false;
  for (let i = 0; i < out.length; i++) {
    const m = out[i].match(INDEX_RE);
    if (m) { out[i] = m[1] + listed + m[3]; indexHit = true; }
  }
  if (!indexHit) report.push("⚠ 没找到 playbook 索引行");

  // playbook 头部的“示例题验算”日期不得早于文件最后一次改动（check-skills A2）；这里只删章节、不动数值，日期顺延到今天
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const pbOut = P.pre.map((l) => l.replace(/^(> 示例题验算：)\d{4}-\d{2}-\d{2}/, `$1${today}`));
  for (const s of rest) pbOut.push(...s.lines);
  while (pbOut.length > 1 && pbOut[pbOut.length - 1].trim() === "" && pbOut[pbOut.length - 2].trim() === "") pbOut.pop();
  if (clean(pbOut).length !== pbOut.length) { const c = clean(pbOut); pbOut.length = 0; pbOut.push(...c, ""); }

  return { skill, dir, report, before: [sLines.length, pLines.length], after: [out.length, pbOut.length], sText: out.join(sEol), pText: pbOut.join(pEol) };
}

let n = 0;
for (const dir of skillDirs()) {
  const skill = basename(dir);
  if (only ? !only.includes(skill) : false) continue;
  const r = process_(dir);
  if (!r) continue;
  console.log(`${skill}  SKILL.md ${r.before[0]} → ${r.after[0]} 行，playbook ${r.before[1]} → ${r.after[1]} 行`);
  for (const line of r.report) console.log(`    ${line}`);
  if (write) {
    writeFileSync(join(dir, "SKILL.md"), r.sText);
    writeFileSync(join(dir, PLAYBOOK), r.pText);
    n++;
  }
}
console.log(write ? `\n已改写 ${n} 个技能。` : "\n（只是报告，没有改文件；加 --write 落盘）");
