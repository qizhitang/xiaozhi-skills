// scripts/lib/contract-compiler.mjs
// v3.0 声明式权限契约编译器：从 SKILL.md 的 metadata.contract_scope 确定性裁剪主 JSON Schema，
// 替代原基于中文散文否定词正则抓取的脆弱推断逻辑。

/**
 * 根据技能声明的 dna_profile 读写白名单裁剪 dna-profile.schema.json
 * @param {object} masterSchema - 完整 dna-profile.schema.json 对象
 * @param {object} scope - metadata.contract_scope 对象
 * @param {string} skillName - 技能目录名
 */
export function compileDnaProfileSubset(masterSchema, scope, skillName) {
  if (!scope?.dna_profile) return null;
  const {
    read = [],
    write = [],
    subject_extensions = [],
    general_extensions = [],
  } = scope.dna_profile;

  const keepKeys = Array.from(new Set(["meta", ...read, ...write]));
  const cloned = structuredClone(masterSchema);

  if (cloned.properties) {
    for (const key of Object.keys(cloned.properties)) {
      if (!keepKeys.includes(key)) {
        delete cloned.properties[key];
      }
    }
  }
  if (Array.isArray(cloned.required)) {
    cloned.required = cloned.required.filter((k) => keepKeys.includes(k));
  }

  if (cloned.properties?.subjectExtensions?.properties && subject_extensions.length > 0) {
    for (const subKey of Object.keys(cloned.properties.subjectExtensions.properties)) {
      if (!subject_extensions.includes(subKey)) {
        delete cloned.properties.subjectExtensions.properties[subKey];
      }
    }
  }

  if (cloned.properties?.extensions?.properties && general_extensions.length > 0) {
    for (const extKey of Object.keys(cloned.properties.extensions.properties)) {
      if (!general_extensions.includes(extKey)) {
        delete cloned.properties.extensions.properties[extKey];
      }
    }
  }

  cloned["x-skill-scope"] = {
    skill: skillName,
    read: [...read],
    write: [...write],
    subjectExtensions: [...subject_extensions],
    generalExtensions: [...general_extensions],
  };

  return cloned;
}

/**
 * 根据技能声明的 handover 收发白名单裁剪 handover-protocol.schema.json
 * @param {object} masterHandoverSchema - 完整 handover-protocol.schema.json 对象
 * @param {object} scope - metadata.contract_scope 对象
 * @param {string} skillName - 技能目录名
 * @param {Record<string, string[]>} globalRoutingTable - 各 handoverType 允许的目标接收方列表
 */
export function compileHandoverSubset(
  masterHandoverSchema,
  scope,
  skillName,
  globalRoutingTable = {}
) {
  if (!scope?.handover) return null;
  const { emit = [], receive = [], error_hub_role = "none" } = scope.handover;
  const activeTypes = Array.from(new Set([...emit, ...receive]));
  if (activeTypes.length === 0) return null;

  const cloned = structuredClone(masterHandoverSchema);
  if (cloned.properties?.handoverType?.enum) {
    cloned.properties.handoverType.enum = cloned.properties.handoverType.enum.filter((t) =>
      activeTypes.includes(t)
    );
  }
  if (Array.isArray(cloned.allOf)) {
    cloned.allOf = cloned.allOf.filter((rule) => {
      const constType = rule?.if?.properties?.handoverType?.const;
      return !constType || activeTypes.includes(constType);
    });
  }

  cloned["x-skill-scope"] = {
    skill: skillName,
    emit: [...emit],
    receive: [...receive],
    errorHubRole: error_hub_role,
    allowedTargets: Object.fromEntries(emit.map((t) => [t, globalRoutingTable[t] || []])),
  };

  return cloned;
}

/**
 * 从全库技能的 metadata.contract_scope 动态构建全局错题与交接路由表（消除硬编码名单漂移）
 * @param {Map<string, object>} skillScopes - Map<skillName, contract_scope>
 */
export function buildGlobalHandoverRouting(skillScopes) {
  const table = {
    wrong_answer_handover: [],
    deep_analysis_writeback: [],
    profile_writeback: [],
    subject_profile_writeback: [],
    reminder_enqueue: [],
    reminder_sync: [],
    teacher_writeback: [],
  };

  for (const [skillName, scope] of skillScopes.entries()) {
    const rec = scope?.handover?.receive || [];
    for (const ht of rec) {
      if (!table[ht]) table[ht] = [];
      if (!table[ht].includes(skillName)) table[ht].push(skillName);
    }
  }

  for (const k of Object.keys(table)) {
    table[k].sort();
  }
  return table;
}
