#!/usr/bin/env node
// M2 全库 87 技能声明式权限契约清单生成器与字节级快照对账器
// 用法：
//   node scripts/bootstrap-contract-scope.mjs           从当前经审定的 x-skill-scope.json 与技能元数据生成 schemas/skill-contract-manifest.json
//   node scripts/bootstrap-contract-scope.mjs --check   校验声明式契约清单与全部 87 个技能目录及 x-skill-scope.json 100% 同步零漂移
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

const EMBEDDED_ERROR_TRACKERS = new Map([
  ["xiaozhi-chinese-grammar-tracker", ["chinese:grammar"]],
  ["xiaozhi-chinese-reading-decoder", ["chinese:reading"]],
  ["xiaozhi-english-grammar-coach", ["english:grammar"]],
  ["xiaozhi-english-reading-decoder", ["english:reading", "english:cloze", "english:gap_filling"]],
  ["xiaozhi-history-source-analyzer", ["history"]],
  ["xiaozhi-geography-map-reader", ["geography"]],
]);

function parseBasicFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return {};
  const fm = { metadata: {} };
  let inMd = false;
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const line = lines[i];
    if (/^metadata:\s*$/.test(line)) { inMd = true; continue; }
    if (inMd && /^\S/.test(line)) inMd = false;
    if (!inMd) {
      const m = line.match(/^(name|id|min_platform_version|max_round_limit):\s*(.+)$/);
      if (m) fm[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    } else {
      const m = line.match(/^  (version|category):\s*(.+)$/);
      if (m) fm.metadata[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return fm;
}

export function buildDeclarativeContractManifest(repoRoot = root) {
  const snapPath = join(repoRoot, "scripts", "snapshots", "x-skill-scope.json");
  const snap = JSON.parse(readFileSync(snapPath, "utf-8"));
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
      const fm = parseBasicFrontmatter(raw);
      const capMatch = raw.match(/依赖能力\s*\[([^\]]*)\]/);
      const capabilities = capMatch
        ? capMatch[1].split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      const sharedDir = join(sdir, "shared");
      const sharedDocs = existsSync(sharedDir)
        ? readdirSync(sharedDir).filter((f) => f.endsWith(".md")).sort()
        : [];

      const sc = snap[name] || {};
      const dnaSnap = sc["dna-profile.schema.json"];
      const clsSnap = sc["class-teaching-workspace.schema.json"];
      const soloSnap = sc["solo-teacher-workspace.schema.json"];
      const hoSnap = sc["handover-protocol.schema.json"];

      let errorHubRole = "none";
      let errorHubSubjects = [];
      if (name === "xiaozhi-correction-notebook") {
        errorHubRole = "central_notebook";
        errorHubSubjects = ["chinese", "math", "english", "physics", "chemistry", "biology", "history", "geography"];
      } else if (name.endsWith("-error-dna")) {
        errorHubRole = "dedicated_error_dna";
        errorHubSubjects = [name.split("-")[1]];
      } else if (EMBEDDED_ERROR_TRACKERS.has(name)) {
        errorHubRole = "embedded_error_tracker";
        errorHubSubjects = EMBEDDED_ERROR_TRACKERS.get(name);
      }

      const entry = {
        track: track === "tools" ? "tool" : track,
        path: relative(repoRoot, sdir).replace(/\\/g, "/"),
        version: fm.metadata.version || "2.12.7",
        protocolCompat: `^${protocolVersion}`,
        capabilities,
        ...(fm.id
          ? {
              runtime: {
                openclaw_id: fm.id,
                min_platform_version: fm.min_platform_version || "2.0",
                max_round_limit: Number(fm.max_round_limit || 25),
              },
            }
          : {}),
        contract_scope: {
          ...(dnaSnap
            ? {
                dna_profile: {
                  paths: dnaSnap.paths || [],
                },
              }
            : {}),
          workspace: clsSnap
            ? {
                kind: "class-teaching",
                read: clsSnap.reads || [],
                write: clsSnap.writes || [],
              }
            : soloSnap
            ? {
                kind: "solo-teacher",
                read: soloSnap.reads || [],
                write: soloSnap.writes || [],
              }
            : { kind: "none", read: [], write: [] },
          ...(hoSnap
            ? {
                handover: {
                  activeTypes: hoSnap.paths || [],
                  sender: hoSnap.sender || [],
                  recipient: hoSnap.recipient || [],
                  error_hub_role: errorHubRole,
                  ...(errorHubSubjects.length ? { error_hub_subjects: errorHubSubjects } : {}),
                },
              }
            : {
                handover: {
                  activeTypes: [],
                  sender: [],
                  recipient: [],
                  error_hub_role: errorHubRole,
                },
              }),
          shared_docs: sharedDocs,
        },
      };
      skills[name] = entry;
    }
  }

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    schemaVersion: "3.0.0",
    protocolVersion,
    description: "小智伴学全库 87 个 SKILL 声明式权限契约总表（由 bootstrap-contract-scope.mjs 维护并与 x-skill-scope.json 100% 字节级对账）。",
    skillCount: Object.keys(skills).length,
    skills: Object.fromEntries(Object.entries(skills).sort(([a], [b]) => a.localeCompare(b))),
  };
}

const manifestPath = join(root, "schemas", "skill-contract-manifest.json");
if (import.meta.url === `file://${process.argv[1]}`) {
  const generated = JSON.stringify(buildDeclarativeContractManifest(root), null, 2) + "\n";
  if (checkOnly) {
    if (!existsSync(manifestPath)) {
      console.error("❌ 缺少 schemas/skill-contract-manifest.json，请运行 node scripts/bootstrap-contract-scope.mjs");
      process.exit(1);
    }
    const existing = readFileSync(manifestPath, "utf-8").replace(/\r\n/g, "\n");
    if (existing !== generated) {
      console.error("❌ schemas/skill-contract-manifest.json 与当前技能契约快照不一致，请运行 node scripts/bootstrap-contract-scope.mjs 更新");
      process.exit(1);
    }
    const parsed = JSON.parse(generated);
    console.log(`✅ 声明式权限契约清单对账通过：${parsed.skillCount} 个技能与 x-skill-scope.json 100% 一致。`);
  } else {
    writeFileSync(manifestPath, generated, "utf-8");
    const parsed = JSON.parse(generated);
    console.log(`✅ 已生成 schemas/skill-contract-manifest.json（覆盖全部 ${parsed.skillCount} 个技能）。`);
  }
}
