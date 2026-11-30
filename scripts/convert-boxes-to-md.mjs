#!/usr/bin/env node
// M4 上下文经济学：ASCII 框线统计、纯二维框线表 -> Markdown 表、以及纯单列装饰提示词方框 -> Markdown 引用块 (`>`) 分段无损转换器
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BOX_CHARS_RE = /[─━═│┃║┌┐└┘├┤┬┴┼┏┓┗┛┣┫┳┻╋╔╗╚╝╠╣╦╩╬]/g;

export function convertPureBoxBlockToMarkdown(blockLines) {
  const trimmed = blockLines.map((l) => l.trim()).filter(Boolean);
  if (trimmed.length < 4) return null;
  if (!/^┌[─┬]+┐$/.test(trimmed[0]) || !/^└[─┴]+┘$/.test(trimmed[trimmed.length - 1])) return null;
  if (trimmed.some((l) => /[↓↑←→↘↙↗↖]/.test(l) || (!/^[┌├└│]/.test(l)))) return null;

  const logicalRows = [];
  let currentCells = null;
  for (let i = 1; i < trimmed.length - 1; i++) {
    const line = trimmed[i];
    if (/^├[─┼┬┴]+┤$/.test(line)) {
      if (currentCells) { logicalRows.push(currentCells.map((c) => c.trim())); currentCells = null; }
      continue;
    }
    if (!line.startsWith("│") || !line.endsWith("│")) return null;
    const rawCells = line.slice(1, -1).split("│").map((c) => c.trim());
    if (!currentCells) currentCells = rawCells;
    else if (currentCells.length === rawCells.length) currentCells = currentCells.map((prev, idx) => (rawCells[idx] ? `${prev} ${rawCells[idx]}`.trim() : prev));
    else return null;
  }
  if (currentCells) logicalRows.push(currentCells.map((c) => c.trim()));
  if (logicalRows.length < 2) return null;
  const colCount = logicalRows[0].length;
  if (colCount < 2 || logicalRows.some((r) => r.length !== colCount)) return null;

  const esc = (s) => s.replace(/\|/g, "\\|");
  return [
    `| ${logicalRows[0].map(esc).join(" | ")} |`,
    `| ${logicalRows[0].map(() => "---").join(" | ")} |`,
    ...logicalRows.slice(1).map((r) => `| ${r.map(esc).join(" | ")} |`),
  ].join("\n");
}

export function convertSingleColumnBoxToBlockquote(blockLines) {
  const trimmed = blockLines.map((l) => l.trim()).filter(Boolean);
  if (trimmed.length < 3) return null;
  if (!/^[┌┏╔][^│┃║]+[┐┓╗]$/.test(trimmed[0]) || !/^[└┗╚][─━═]+[┘┛╝]$/.test(trimmed[trimmed.length - 1])) return null;
  if (/[┬┴┼]/.test(trimmed[0]) || /[┬┴┼]/.test(trimmed[trimmed.length - 1])) return null;
  if (trimmed.some((l) => /[↓↑←→↘↙↗↖▼▲]/.test(l))) return null;

  const outLines = [];
  const topTitle = trimmed[0].slice(1, -1).replace(/[─━═]/g, "").trim();
  if (topTitle) outLines.push(`> **${topTitle}**`);

  for (let i = 1; i < trimmed.length - 1; i++) {
    const line = trimmed[i];
    if (/^[├┣╠][─━═]+[┤┫╣]$/.test(line)) { outLines.push(">"); continue; }
    if (!/^[│┃║].*[│┃║]$/.test(line)) return null;
    const inner = line.slice(1, -1);
    if (/[│┃║]/.test(inner)) return null;
    const strippedSep = inner.replace(/[─━═┄┈\-]{4,}/g, "").trim();
    if (!strippedSep && /[─━═┄┈\-]{4,}/.test(inner)) { outLines.push(">"); continue; }
    const clean = inner.trim();
    outLines.push(clean ? `> ${clean}` : ">");
  }
  return outLines.length ? outLines.join("\n") : null;
}

function convertFencedInnerSegments(inner, { includeSingleColumn = false } = {}) {
  if (/[↓↑←→↘↙↗↖▼▲]/.test(inner)) return null;
  const rawLines = inner.split(/\r?\n/);
  const segments = [];
  let i = 0;

  while (i < rawLines.length) {
    const t = rawLines[i].trim();
    if (/^[┌┏╔]/.test(t) && rawLines[i].search(/\S/) <= 2) {
      let end = -1, depth = 0;
      for (let j = i; j < rawLines.length; j++) {
        const tj = rawLines[j].trim();
        if (/^[┌┏╔]/.test(tj)) depth++;
        if (/^[└┗╚]/.test(tj)) { depth--; if (depth === 0) { end = j; break; } }
      }
      if (end > i) { segments.push({ kind: "box", lines: rawLines.slice(i, end + 1) }); i = end + 1; continue; }
    }
    if (segments.length && segments[segments.length - 1].kind === "text") segments[segments.length - 1].lines.push(rawLines[i]);
    else segments.push({ kind: "text", lines: [rawLines[i]] });
    i++;
  }

  let tables = 0, cards = 0;
  const convertedParts = [];
  for (const seg of segments) {
    if (seg.kind === "box") {
      const mdTable = convertPureBoxBlockToMarkdown(seg.lines);
      if (mdTable) { tables++; convertedParts.push({ converted: true, text: mdTable }); continue; }
      if (includeSingleColumn) {
        const bq = convertSingleColumnBoxToBlockquote(seg.lines);
        if (bq) { cards++; convertedParts.push({ converted: true, text: bq }); continue; }
      }
      convertedParts.push({ converted: false, lines: seg.lines });
    } else {
      convertedParts.push({ converted: false, lines: seg.lines });
    }
  }

  if (tables === 0 && cards === 0) return null;

  const outChunks = [];
  let pendingRaw = [];
  const flushRaw = () => {
    while (pendingRaw.length && !pendingRaw[0].trim()) pendingRaw.shift();
    while (pendingRaw.length && !pendingRaw[pendingRaw.length - 1].trim()) pendingRaw.pop();
    if (!pendingRaw.length) return;
    const joined = pendingRaw.join("\n");
    if (!BOX_CHARS_RE.test(joined) && pendingRaw.every((l) => !l.startsWith("```"))) outChunks.push(joined);
    else outChunks.push("```text\n" + joined + "\n```");
    pendingRaw = [];
  };

  for (const part of convertedParts) {
    if (part.converted) { flushRaw(); outChunks.push(part.text); }
    else pendingRaw.push(...part.lines);
  }
  flushRaw();

  return { replacement: outChunks.join("\n\n"), tables, cards };
}

export function convertMarkdownFileBoxes(markdownText, { includeSingleColumn = false } = {}) {
  let convertedBlocks = 0, convertedSingleCards = 0;
  const out = markdownText.replace(/```(?:text)?[ \t]*\n([\s\S]*?)\n```/g, (full, inner) => {
    const segRes = convertFencedInnerSegments(inner, { includeSingleColumn });
    if (!segRes) return full;
    convertedBlocks += segRes.tables;
    convertedSingleCards += segRes.cards;
    return segRes.replacement;
  });
  return { text: out, convertedBlocks, convertedSingleCards };
}

function walkMd(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    if ([".git", "node_modules", ".claude", ".dist", ".stage", ".open-export", "shared"].includes(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walkMd(p, acc);
    else if (p.endsWith(".md")) acc.push(p);
  }
  return acc;
}

// Compare real paths: `import.meta.url === "file://" + argv[1]` never matches on Windows (file:///E:/... vs E:\...)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const includeSingle = args.includes("--single-cards");
  if (args.includes("--stats")) {
    const files = ["student", "teacher", "tools"].flatMap((s) => walkMd(join(root, s)));
    let totalBoxChars = 0, skillMdBoxChars = 0, convertibleTables = 0, convertibleCards = 0;
    for (const f of files) {
      const txt = readFileSync(f, "utf-8");
      const cnt = (txt.match(BOX_CHARS_RE) || []).length;
      totalBoxChars += cnt;
      if (basename(f) === "SKILL.md") skillMdBoxChars += cnt;
      const r = convertMarkdownFileBoxes(txt, { includeSingleColumn: true });
      convertibleTables += r.convertedBlocks;
      convertibleCards += r.convertedSingleCards;
    }
    console.log(JSON.stringify({ scannedFiles: files.length, totalBoxChars, skillMdBoxChars, convertible2dTables: convertibleTables, convertibleSingleCards: convertibleCards }, null, 2));
  } else if (args.includes("--convert")) {
    const targets = args.filter((a) => !a.startsWith("--"));
    let totalTables = 0, totalCards = 0;
    for (const relPath of targets) {
      const full = resolve(root, relPath);
      const res = convertMarkdownFileBoxes(readFileSync(full, "utf-8"), { includeSingleColumn: includeSingle });
      if (res.convertedBlocks > 0 || res.convertedSingleCards > 0) {
        writeFileSync(full, res.text, "utf-8");
        totalTables += res.convertedBlocks;
        totalCards += res.convertedSingleCards;
      }
    }
    console.log(`✅ 已转换 ${targets.length} 个文件中的 ${totalTables} 张二维框表与 ${totalCards} 张单列 ASCII 卡片。`);
  }
}
