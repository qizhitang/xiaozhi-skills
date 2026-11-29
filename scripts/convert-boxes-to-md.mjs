#!/usr/bin/env node
// M4 上下文经济学：ASCII 框线统计与纯二维框线表 -> 标准 Markdown 表格无损转换工具
// 用法：
//   node scripts/convert-boxes-to-md.mjs --stats              统计全库 SKILL.md 与 references/*.md 中的框线字符开销与可转换二维表数量
//   node scripts/convert-boxes-to-md.mjs --convert <file...>  将指定文件中的纯二维 ┌──┬──┐ 表格转换为紧凑 Markdown 表（保留含箭头流程图不动）
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BOX_CHARS_RE = /[─━═│┃║┌┐└┘├┤┬┴┼┏┓┗┛┣┫┳┻╋╔╗╚╝╠╣╦╩╬]/g;

export function convertPureBoxBlockToMarkdown(blockLines) {
  const trimmed = blockLines.map((l) => l.trim()).filter(Boolean);
  if (trimmed.length < 4) return null;
  if (!/^┌[─┬]+┐$/.test(trimmed[0]) || !/^└[─┴]+┘$/.test(trimmed[trimmed.length - 1])) {
    return null;
  }
  // 含有流程图箭头或框外注释的块保持原样，不强转二维表
  if (trimmed.some((l) => /[↓↑←→↘↙]/.test(l) || (!/^[┌├└│]/.test(l)))) {
    return null;
  }

  const logicalRows = [];
  let currentCells = null;

  for (let i = 1; i < trimmed.length - 1; i++) {
    const line = trimmed[i];
    if (/^├[─┼┬┴]+┤$/.test(line)) {
      if (currentCells) {
        logicalRows.push(currentCells.map((c) => c.trim()));
        currentCells = null;
      }
      continue;
    }
    if (!line.startsWith("│") || !line.endsWith("│")) return null;
    const rawCells = line.slice(1, -1).split("│").map((c) => c.trim());
    if (!currentCells) {
      currentCells = rawCells;
    } else if (currentCells.length === rawCells.length) {
      currentCells = currentCells.map((prev, idx) => (rawCells[idx] ? `${prev} ${rawCells[idx]}`.trim() : prev));
    } else {
      return null;
    }
  }
  if (currentCells) logicalRows.push(currentCells.map((c) => c.trim()));
  if (logicalRows.length < 2) return null;
  const colCount = logicalRows[0].length;
  if (colCount < 2 || logicalRows.some((r) => r.length !== colCount)) return null;

  const esc = (s) => s.replace(/\|/g, "\\|");
  const md = [
    `| ${logicalRows[0].map(esc).join(" | ")} |`,
    `| ${logicalRows[0].map(() => "---").join(" | ")} |`,
    ...logicalRows.slice(1).map((r) => `| ${r.map(esc).join(" | ")} |`),
  ];
  return md.join("\n");
}

export function convertMarkdownFileBoxes(markdownText) {
  let convertedBlocks = 0;
  const out = markdownText.replace(/```(?:text)?\n([\s\S]*?)\n```/g, (full, inner) => {
    const mdTable = convertPureBoxBlockToMarkdown(inner.split(/\r?\n/));
    if (!mdTable) return full;
    convertedBlocks++;
    return mdTable;
  });
  return { text: out, convertedBlocks };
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes("--stats")) {
    const files = ["student", "teacher", "tools"].flatMap((s) => walkMd(join(root, s)));
    let totalBoxChars = 0;
    let convertibleTables = 0;
    for (const f of files) {
      const txt = readFileSync(f, "utf-8");
      totalBoxChars += (txt.match(BOX_CHARS_RE) || []).length;
      convertibleTables += convertMarkdownFileBoxes(txt).convertedBlocks;
    }
    console.log(JSON.stringify({ scannedFiles: files.length, totalBoxChars, convertible2dTables: convertibleTables }, null, 2));
  } else if (args.includes("--convert")) {
    const targets = args.filter((a) => !a.startsWith("--"));
    let total = 0;
    for (const relPath of targets) {
      const full = resolve(root, relPath);
      const res = convertMarkdownFileBoxes(readFileSync(full, "utf-8"));
      if (res.convertedBlocks > 0) {
        writeFileSync(full, res.text, "utf-8");
        total += res.convertedBlocks;
      }
    }
    console.log(`✅ 已将 ${targets.length} 个文件中的 ${total} 张纯二维 ASCII 框线表转换为紧凑 Markdown 表格。`);
  }
}
