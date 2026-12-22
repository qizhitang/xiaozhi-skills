#!/usr/bin/env node
// M2 全库 87 技能声明式权限契约总表汇编器与对账器（直接从各 SKILL.md 内联 metadata.contract_scope & metadata.runtime 汇总）
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, realpathSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

function parseInlineMetadata(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { metadata: {} };
  const md = {};
  let inMd = false;
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const line = lines[i];
    if (/^metadata:\s*$/.test(line)) { inMd = true; continue; }
    if (inMd && /^\S/.test(line)) inMd = false;
    if (inMd) {
      const m = line.match(/^  ([A-Za-z_][\w-]*):\s*(.+)$/);
      if (!m) continue;
      const [, k, rawVal] = m;
      const v = rawVal.trim();
      if (v.startsWith("{") && v.endsWith("}")) {
        try { md[k] = JSON.parse(v); continue; } catch {}
      }
      md[k] = v.replace(/^["']|["']$/g, "");
    }
  }
  return { metadata: md };
}

export function buildDeclarativeContractManifest(repoRoot = root) {
  const protocolVersion = readFileSync(join(repoRoot, "PROTOCOL_VERSION"), "utf-8").trim();
  const skills = {};

  for (const track of ["student", "teacher", "tools"]) {
    const base = join(repoRoot, track);
    if (!existsSync(base)) continue;
    const found = [];
    (function walk(d) {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (!statSync(p).isDirectory() || ["shared", "references", "schemas", "evals"].includes(n)) continue;
        if (existsSync(join(p, "SKILL.md"))) found.push(p);
        else walk(p);
      }
    })(base);
    found.sort();

    for (const sdir of found) {
      const name = sdir.split(/[\\/]/).pop();
      const raw = readFileSync(join(sdir, "SKILL.md"), "utf-8");
      const { metadata } = parseInlineMetadata(raw);
      if (!metadata.contract_scope) throw new Error(`${name} 缺少内联 metadata.contract_scope`);
      const capMatch = raw.match(/依赖能力\s*\[([^\]]*)\]/);
      const capabilities = capMatch ? capMatch[1].split(",").map((s) => s.trim()).filter(Boolean) : [];

      skills[name] = {
        track: track === "tools" ? "tool" : track,
        path: relative(repoRoot, sdir).replace(/\\/g, "/"),
        version: metadata.version || "2.12.7",
        protocolCompat: metadata.protocol_compat || `^${protocolVersion}`,
        capabilities,
        ...(metadata.runtime ? { runtime: metadata.runtime } : {}),
        contract_scope: metadata.contract_scope,
      };
    }
  }

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    schemaVersion: "3.0.0",
    protocolVersion,
    description: "小智伴学全库 87 个 SKILL 内联声明式权限契约汇总镜像（由各 SKILL.md metadata.contract_scope 自动汇编生成）。",
    skillCount: Object.keys(skills).length,
    skills: Object.fromEntries(Object.entries(skills).sort(([a], [b]) => a.localeCompare(b))),
  };
}

const manifestPath = join(root, "schemas", "skill-contract-manifest.json");
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const generated = JSON.stringify(buildDeclarativeContractManifest(root), null, 2) + "\n";
  if (checkOnly) {
    if (!existsSync(manifestPath)) { console.error("❌ 缺少 schemas/skill-contract-manifest.json"); process.exit(1); }
    const existing = readFileSync(manifestPath, "utf-8").replace(/\r\n/g, "\n");
    if (existing !== generated) {
      console.error("❌ schemas/skill-contract-manifest.json 与各 SKILL.md 内联 metadata（contract_scope、version）不一致，运行 node scripts/bootstrap-contract-scope.mjs 重新生成");
      process.exit(1);
    }
    const parsed = JSON.parse(generated);
    console.log(`✅ 内联声明式契约汇总清单对账通过：全部 ${parsed.skillCount} 个技能 SKILL.md 与总表 100% 一致。`);
  } else {
    writeFileSync(manifestPath, generated, "utf-8");
    const parsed = JSON.parse(generated);
    console.log(`✅ 已从 87 个 SKILL.md 内联契约同步生成 schemas/skill-contract-manifest.json（覆盖全部 ${parsed.skillCount} 个技能）。`);
  }
}
