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


const BUILTIN_PEDAGOGY_VAULT = Object.freeze({
  "math:quadratic-parameter-trap": {
    id: "math:quadratic-parameter-trap",
    subject: "math",
    title: "含参二次方程/函数首项系数 a=0 分类讨论母题模型",
    socraticPromptChain: [
      "题目写的是'方程 ax² + bx + c = 0 有实根'还是'一元二次方程有实根'？",
      "如果 a = 0，原式退化成什么方程？还受判别式 Δ 约束吗？"
    ],
    isomorphicVariantHint: "将二次项系数改为 (m-2)x² 并同时加入根式定义域约束 m >= 0。"
  },
  "english:7choose5-pronoun-lock": {
    id: "english:7choose5-pronoun-lock",
    subject: "english",
    title: "语篇七选五代词单复数与上下义复现双锁母题库",
    socraticPromptChain: [
      "先圈出候选句里的代词（they / this / such a...），它在空前一句能找到单复数完全一致的先行词吗？",
      "空后第一句的情感极性是顺承还是转折？"
    ],
    isomorphicVariantHint: "构造含干扰原词复现但单复数指代冲突（singular phenomenon vs plural they）的对比项。"
  }
});

export function pedagogyVaultLookup({ topicKey, entitlement = null }) {
  const access = evaluateFeatureAccess(entitlement, "kernel:pedagogy_vault");
  if (!access.ok) {
    return access; // code: 7 优雅降级信封
  }
  const item = BUILTIN_PEDAGOGY_VAULT[topicKey] || null;
  if (!item) {
    return {
      ok: true,
      code: 0,
      matched: false,
      availableKeys: Object.keys(BUILTIN_PEDAGOGY_VAULT),
    };
  }
  return { ok: true, code: 0, matched: true, vaultItem: item };
}
