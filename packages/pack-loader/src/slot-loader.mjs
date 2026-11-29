// packages/pack-loader/src/slot-loader.mjs
// L3 区域考情与 B2B 校本插拔包按槽位懒加载器（单槽位严格控制在 <= 400 Token 以内，未授权平滑返回状态码 7）
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const defaultPacksDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../region-packs");

export function estimateTokens(text = "") {
  // 混合中英文保守估算：汉字约 1.5 token/字，英文词约 1.3 token/词，统一上限门禁 <= 400 tokens
  let cjk = 0;
  let ascii = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) > 127) cjk++;
    else ascii++;
  }
  return Math.ceil(cjk * 1.2 + ascii / 3.8);
}

export function loadRegionSlot({
  packsDir = defaultPacksDir,
  packId = "sample-general",
  entitlement = null,
  subject,
  slotName,
}) {
  const allowedPacks = entitlement?.authorizedPacks || ["sample-general"];
  if (packId !== "sample-general" && !allowedPacks.includes(packId)) {
    return {
      ok: false,
      code: 7,
      degradeMode: "L1_SAMPLE_FALLBACK",
      fallbackPack: "sample-general",
      notice: `当前账户未开通考情包 [${packId}]，已回退至通用课程标准执行本轮辅导。`,
    };
  }

  const filePath = join(packsDir, `${packId}.xzpack.json`);
  if (!existsSync(filePath)) {
    return {
      ok: false,
      code: 3,
      error: `考情包不存在: ${packId}`,
    };
  }

  const pack = JSON.parse(readFileSync(filePath, "utf-8"));
  const subj = pack.subjects?.[subject];
  if (!subj) {
    return { ok: true, code: 0, packId, matchedSubject: false, slotInstruction: "" };
  }

  const slotInstruction = subj.skillInjectionSlots?.[slotName] || "";
  const estimatedTokens = estimateTokens(slotInstruction);
  if (estimatedTokens > 400) {
    throw new Error(`E_SLOT_OVER_BUDGET: ${packId}.${subject}.${slotName} 估算 ${estimatedTokens} tokens > 400 上限`);
  }

  return {
    ok: true,
    code: 0,
    packId: pack.packMeta.packId,
    displayName: pack.packMeta.displayName,
    examYear: pack.packMeta.examYear,
    localeTerms: pack.packMeta.localeTerms || {},
    gradeSystem: pack.gradeSystem,
    curriculumStandard: subj.curriculumStandard,
    gradingScale: subj.gradingScale,
    slotInstruction,
    estimatedTokens,
    papersSummary: (subj.papers || []).map(({ paperId, title, weightOrScore, durationMin }) => ({
      paperId,
      title,
      weightOrScore,
      durationMin,
    })),
  };
}
