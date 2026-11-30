#!/usr/bin/env node
// L3 区域考情与机构校本插拔包打包与签名归档器（§9.1 & §9.4）
// 用法：
//   node scripts/release/bundle_region_pack.mjs --check   校验全部 .xzpack.json Schema、400 Token 槽位上限与多学科完整性
//   node scripts/release/bundle_region_pack.mjs           生成 .dist/region-packs/<packId>-<ver>.xzpack.tgz 与签名索引清单
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const checkOnly = process.argv.includes("--check");

function estimateSlotTokens(text) {
  let cjk = 0, ascii = 0;
  for (const ch of String(text)) {
    if (ch.charCodeAt(0) > 127) cjk++;
    else ascii++;
  }
  return Math.ceil(cjk * 1.2 + ascii / 3.8);
}

export function verifyAndBundleRegionPacks({ repoRoot = root, writeOut = !checkOnly, signingSecret = process.env.XZPACK_SIGNING_KEY || "xiaozhi-dev-pack-key" } = {}) {
  const schemaPath = join(repoRoot, "schemas", "region-pack.schema.json");
  const packDir = join(repoRoot, "region-packs");
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(readFileSync(schemaPath, "utf-8")));

  const files = readdirSync(packDir).filter((f) => f.endsWith(".xzpack.json")).sort();
  const errors = [];
  const manifestEntries = [];

  const outDir = join(repoRoot, ".dist", "region-packs");
  if (writeOut) {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
  }

  for (const fname of files) {
    const fullPath = join(packDir, fname);
    const rawText = readFileSync(fullPath, "utf-8");
    const data = JSON.parse(rawText);
    if (!validate(data)) {
      errors.push(`${fname}: Schema 不合规 ${JSON.stringify(validate.errors)}`);
      continue;
    }

    const subjects = Object.keys(data.subjects || {});
    if (data.packMeta.packId === "cn-gaokao-new-1" && subjects.length < 8) {
      errors.push(`${fname}: 新高考Ⅰ卷考情包至少应覆盖语数英理化生史地 8 科，当前仅 ${subjects.length} 科`);
    }
    if (data.packMeta.packId === "hk-hkdse" && subjects.length < 8) {
      errors.push(`${fname}: 香港 HKDSE 考情包至少应覆盖 8 个核心与选修科目，当前仅 ${subjects.length} 科`);
    }

    let maxSlotTokens = 0;
    let slotCount = 0;
    for (const [subj, sdata] of Object.entries(data.subjects || {})) {
      for (const [slot, txt] of Object.entries(sdata.skillInjectionSlots || {})) {
        slotCount++;
        const tok = estimateSlotTokens(txt);
        maxSlotTokens = Math.max(maxSlotTokens, tok);
        if (tok > 400) {
          errors.push(`${fname} -> ${subj}.${slot} 超出 400 Token 预算 (${tok} tokens)`);
        }
      }
    }

    const canonical = JSON.stringify(data);
    const sha256 = createHash("sha256").update(canonical).digest("hex");
    const hmacSig = createHmac("sha256", signingSecret).update(canonical).digest("hex");
    const archiveName = `${data.packMeta.packId}-${data.packMeta.version}.xzpack.tgz`;

    if (writeOut) {
      // Pass a relative archive name with cwd=outDir: on Windows an absolute path such as
      // E:\...\x.tgz makes GNU tar read "E:" as a remote host ("Cannot connect to E:").
      execFileSync("tar", ["-czf", archiveName, "-C", packDir, fname], { cwd: outDir });
    }

    manifestEntries.push({
      packId: data.packMeta.packId,
      version: data.packMeta.version,
      packType: data.packMeta.packType,
      entitlementId: data.packMeta.entitlementId,
      subjects,
      slotCount,
      maxSlotTokens,
      archiveName,
      sha256,
      hmacSha256: hmacSig,
    });
  }

  if (errors.length) {
    return { ok: false, errors, packs: manifestEntries };
  }

  if (writeOut) {
    writeFileSync(
      join(outDir, "region-pack-index.json"),
      JSON.stringify({ schemaVersion: "3.0.0", packCount: manifestEntries.length, packs: manifestEntries }, null, 2) + "\n",
      "utf-8"
    );
  }

  return { ok: true, errors: [], packs: manifestEntries };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = verifyAndBundleRegionPacks({ writeOut: !checkOnly });
  if (!res.ok) {
    console.error("❌ 区域考情包打包/校验失败：");
    for (const e of res.errors) console.error("   - " + e);
    process.exit(1);
  }
  const totalSubjects = res.packs.reduce((n, p) => n + p.subjects.length, 0);
  const totalSlots = res.packs.reduce((n, p) => n + p.slotCount, 0);
  console.log(
    `✅ 区域考情包${checkOnly ? "核验通过" : "签名归档构建完成"}：共 ${res.packs.length} 套考情包、覆盖 ${totalSubjects} 个学科分支、${totalSlots} 个懒加载槽位（全部 <= 400 Token）。`
  );
}
