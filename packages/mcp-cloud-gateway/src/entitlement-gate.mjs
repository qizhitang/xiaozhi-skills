// packages/mcp-cloud-gateway/src/entitlement-gate.mjs
// L2 云端多租户订阅权益核验中间件与优雅降级码 7 (E_ENTITLEMENT_DEGRADE_L1)

export const TOOL_FEATURE_MAP = Object.freeze({
  consent_manage: null, // 安全与授权底线对所有层级免费开放
  dna_read: "kernel:dna_persist",
  dna_patch: "kernel:dna_persist",
  error_record: "kernel:fsrs_v6",
  error_review: "kernel:fsrs_v6",
  due_queue: "kernel:fsrs_v6",
  psychometrics_analyze: "kernel:psychometrics",
  stem_verify: "kernel:stem_verifier",
  region_slot_query: null, // 由 pack-loader 按 authorizedPacks 细粒度门控
  pedagogy_vault_lookup: "kernel:pedagogy_vault",
});

export function evaluateTenantToolAccess(sessionEntitlement, toolName) {
  const requiredFeature = TOOL_FEATURE_MAP[toolName];
  if (!requiredFeature) {
    return { ok: true, code: 0 };
  }

  const ent = sessionEntitlement || {
    tenantId: "public_community",
    tierLevel: 1,
    planCode: "open_community",
    enabledFeatures: [],
    authorizedPacks: ["sample-general"],
  };

  if (ent.expiresAt && new Date(ent.expiresAt).getTime() < Date.now()) {
    return {
      ok: false,
      code: 7,
      degradeMode: "L1_SESSION_ONLY",
      notice: "当前 Pro 订阅已到期，本次已在会话内完成即时引导与小结；续期后可恢复跨周期 FSRS-6 智能排期与测量报表。",
    };
  }

  const features = new Set(ent.enabledFeatures || []);
  // 兼容旧版配置中的 kernel:fsrs_v4 别名自动升级映射至 kernel:fsrs_v6
  if (features.has("kernel:fsrs_v4")) features.add("kernel:fsrs_v6");

  if (!features.has(requiredFeature)) {
    return {
      ok: false,
      code: 7,
      degradeMode: "L1_SESSION_ONLY",
      notice: `当前账户方案 (${ent.planCode}) 未包含模块 [${requiredFeature}]，本次已在当轮对话内无痕完成辅导。`,
    };
  }

  return { ok: true, code: 0, tenantId: ent.tenantId, tierLevel: ent.tierLevel };
}
