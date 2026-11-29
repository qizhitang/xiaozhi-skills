// packages/edu-kernel/src/commercial/entitlement-and-packs.mjs
// L2 订阅权益降级门控（code 7 无感退回 L1）与 L3 区域考情包按槽位懒加载器

import { existsSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { EXIT_CODES } from "../store/dna-store.mjs";

const DEFAULT_PACKS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../region-packs");

export function evaluateFeatureAccess(sessionEntitlement, requiredFeature) {
  const ent = sessionEntitlement || {
    tierLevel: 1,
    planCode: "open_community",
    enabledFeatures: [],
    authorizedPacks: ["sample-general"],
  };

  if (ent.expiresAt && new Date(ent.expiresAt).getTime() < Date.now()) {
    return {
      ok: false,
      code: EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1,
      degradeMode: "L1_SESSION_ONLY",
      notice: "当前 Pro 订阅已到期，本次已自动切换为会话内诊断小结模式；续期后可恢复跨周期 FSRS-6 智能排期。",
    };
  }

  if (!ent.enabledFeatures?.includes(requiredFeature)) {
    return {
      ok: false,
      code: EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1,
      degradeMode: "L1_SESSION_ONLY",
      notice: `当前账户方案 (${ent.planCode}) 未包含模块 [${requiredFeature}]，已在当前对话内完成即时引导。`,
    };
  }

  return { ok: true, code: EXIT_CODES.OK, tierLevel: ent.tierLevel, entitlement: ent };
}

export function queryRegionSlot({
  packsDir = DEFAULT_PACKS_DIR,
  packId = "sample-general",
  entitlement = null,
  subject = "english",
  slotName = "reading_decoder",
}) {
  const allowedPacks = entitlement?.authorizedPacks || ["sample-general"];
  if (packId !== "sample-general" && !allowedPacks.includes(packId)) {
    return {
      ok: false,
      code: EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1,
      fallbackPack: "sample-general",
      notice: `当前账户未开通考情包 [${packId}]，已自动回退至国家通用课标基线执行本轮辅导。`,
    };
  }

  const filePath = join(packsDir, `${packId}.xzpack.json`);
  if (!existsSync(filePath)) {
    return {
      ok: false,
      code: EXIT_CODES.E_NOT_FOUND,
      notice: `未找到考情包配置文件: ${packId}`,
    };
  }

  const pack = JSON.parse(readFileSync(filePath, "utf8"));
  const subj = pack.subjects?.[subject];
  if (!subj) {
    return { ok: true, code: EXIT_CODES.OK, packId, matchedSubject: false, slotInstruction: "" };
  }

  return {
    ok: true,
    code: EXIT_CODES.OK,
    packId: pack.packMeta.packId,
    displayName: pack.packMeta.displayName,
    examYear: pack.packMeta.examYear,
    localeTerms: pack.packMeta.localeTerms || {},
    gradeSystem: pack.gradeSystem,
    curriculumStandard: subj.curriculumStandard,
    gradingScale: subj.gradingScale,
    slotInstruction: subj.skillInjectionSlots?.[slotName] || "",
    papersSummary: subj.papers.map(({ paperId, title, weightOrScore, durationMin }) => ({
      paperId,
      title,
      weightOrScore,
      durationMin,
    })),
  };
}
