// packages/edu-kernel/src/mcp-server.mjs
// 标准 JSON-RPC 2.0 over stdio MCP 协议分发器（16 个确定性教学内核算子全覆盖）

import { createInterface } from "node:readline";
import {
  EXIT_CODES,
  consentManage,
  dnaRead,
  dnaPatch,
  dnaUndo,
  errorRecord,
  errorReview,
  dueQueue,
  reminderSchedule,
  handoverEmit,
  handoverPoll,
  workspaceRead,
  workspacePatch,
} from "./store/dna-store.mjs";
import { analyzeClassExam } from "./psychometrics/analyzer.mjs";
import { verifyEquationSolution, verifyAlgebraicEquivalence, verifyPhysicalDimension } from "./verifier/stem-verifier.mjs";
import { evaluateFeatureAccess, queryRegionSlot, pedagogyVaultLookup } from "./commercial/entitlement-and-packs.mjs";

export const MCP_TOOLS = Object.freeze([
  { name: "consent_manage", description: "管理会话级监护授权令牌（check/grant/revoke）与心理安全危机熔断锁（crisis_lock）", inputSchema: { type: "object", required: ["sessionId", "action"], properties: { sessionId: { type: "string" }, action: { enum: ["check", "grant", "revoke", "crisis_lock"] }, speakerRole: { enum: ["student", "parent", "teacher"] }, ageBand: { type: "string" }, under14GuardianConfirmed: { type: "boolean" } } } },
  { name: "dna_read", description: "按调用方技能 x-skill-scope.read 最小权限裁剪读取学生学习 DNA 档案", inputSchema: { type: "object", required: ["studentId"], properties: { studentId: { type: "string" }, allowedReadKeys: { type: "array", items: { type: "string" } } } } },
  { name: "dna_patch", description: "在校验会话授权令牌、危机锁与 x-skill-scope.write 边界后原子更新学习 DNA 档案并保存前镜像快照", inputSchema: { type: "object", required: ["sessionId", "studentId", "callerSkill", "patch"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, callerSkill: { type: "string" }, allowedWriteKeys: { type: "array", items: { type: "string" } }, patch: { type: "object" } } } },
  { name: "dna_undo", description: "基于写入前自动保存的 .prev.json 前镜像备份，一键撤销最近一次学习 DNA 档案或错题本修改", inputSchema: { type: "object", required: ["sessionId", "studentId"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, target: { enum: ["dna-profile", "errors"] } } } },
  { name: "error_record", description: "录入错题并执行 28 天滑窗顽固弱项升格与 FSRS-6（21参数+学科预设斜率）初始状态建卡", inputSchema: { type: "object", required: ["sessionId", "studentId", "subject", "kp"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, subject: { type: "string" }, kp: { type: "string" }, errorDimension: { type: "string" }, cognitiveDimension: { enum: ["R", "C", "M", "K"] }, coupledTags: { type: "array", items: { enum: ["R", "C", "M", "K"] } }, initialRating: { enum: [1, 2, 3, 4] } } } },
  { name: "error_review", description: "执行错题复验或同日变式巩固，按 FSRS-6 公式更新稳定性 S、难度 D 与下次复习日", inputSchema: { type: "object", required: ["sessionId", "studentId", "errorId", "rating"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, errorId: { type: "string" }, rating: { enum: [1, 2, 3, 4] } } } },
  { name: "due_queue", description: "根据 FSRS-6 可提取率 R 与顽固高危权重生成今日黄金复练错题队列", inputSchema: { type: "object", required: ["studentId"], properties: { studentId: { type: "string" }, subject: { type: "string" }, limit: { type: "integer" } } } },
  { name: "reminder_schedule", description: "按学段睡眠免打扰红线（shared/grade-bands.md）与每日频次上限排入复习或计划提醒队列", inputSchema: { type: "object", required: ["sessionId", "studentId", "scheduledDate"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, callerSkill: { type: "string" }, reminderType: { type: "string" }, scheduledDate: { type: "string" }, preferredTime: { type: "string" }, ageBand: { type: "string" }, summary: { type: "string" } } } },
  { name: "handover_emit", description: "向跨技能交接协议总线投递结构化信件（错题流转、档案写回、提醒入队），校验授权与接收方白名单", inputSchema: { type: "object", required: ["sessionId", "studentId", "handoverType", "sender", "recipient", "payload"], properties: { sessionId: { type: "string" }, studentId: { type: "string" }, handoverType: { type: "string" }, sender: { type: "string" }, recipient: { type: "string" }, allowedRecipients: { type: "array", items: { type: "string" } }, payload: { type: "object" } } } },
  { name: "handover_poll", description: "按接收技能名称拉取待处理的跨技能交接信件（支持错题深度归因、提醒聚合与确认消费）", inputSchema: { type: "object", required: ["studentId", "recipient"], properties: { studentId: { type: "string" }, recipient: { type: "string" }, handoverType: { type: "string" }, consume: { type: "boolean" } } } },
  { name: "workspace_read", description: "按调用方技能 x-skill-scope.reads 最小权限读取老师端班级教学或独立教师共享工作区", inputSchema: { type: "object", required: ["workspaceId"], properties: { kind: { enum: ["class-teaching", "solo-teacher"] }, workspaceId: { type: "string" }, allowedReadKeys: { type: "array", items: { type: "string" } } } } },
  { name: "workspace_patch", description: "经老师审定确认后按 x-skill-scope.writes 原子更新老师端共享工作区并记录审计流水", inputSchema: { type: "object", required: ["workspaceId", "callerSkill", "patch"], properties: { kind: { enum: ["class-teaching", "solo-teacher"] }, workspaceId: { type: "string" }, callerSkill: { type: "string" }, teacherConfirmed: { type: "boolean" }, allowedWriteKeys: { type: "array", items: { type: "string" } }, patch: { type: "object" } } } },
  { name: "psychometrics_analyze", description: "老师端确定性班级考试测量统计（难度 P、27%高低分组区分度 D、题总相关 r、Cronbach alpha 信度与知识点失分榜）", inputSchema: { type: "object", required: ["items", "rosterScores"], properties: { items: { type: "array" }, rosterScores: { type: "array" } } } },
  { name: "stem_verify", description: "数理化审题与变式题答案确定性验算（方程解残差校验、代数恒等式反例搜索、SI 物理量纲一致性核验）", inputSchema: { type: "object", required: ["mode"], properties: { mode: { enum: ["equation", "equivalence", "dimension"] }, equations: { type: "array", items: { type: "string" } }, solution: { type: "object" }, exprA: { type: "string" }, exprB: { type: "string" }, variables: { type: "array", items: { type: "string" } }, lhsTerms: { type: "array" }, rhsTerms: { type: "array" } } } },
  { name: "region_slot_query", description: "L3 区域考情与机构校本插拔包按槽位懒加载（支持 sample-general、cn-gaokao-new-1、hk-hkdse 等）", inputSchema: { type: "object", required: ["packId", "subject", "slotName"], properties: { packId: { type: "string" }, subject: { type: "string" }, slotName: { type: "string" }, entitlement: { type: "object" } } } },
  { name: "pedagogy_vault_lookup", description: "L2 商业教研母题同构库与苏格拉底追问链检索（未订阅时返回状态码 7 平滑回退 L1 会话引导）", inputSchema: { type: "object", required: ["topicKey"], properties: { topicKey: { type: "string" }, entitlement: { type: "object" } } } },
]);

export function dispatchToolCall(toolName, args = {}) {
  try {
    switch (toolName) {
      case "consent_manage": return consentManage(args);
      case "dna_read": return dnaRead(args);
      case "dna_patch": return dnaPatch(args);
      case "dna_undo": return dnaUndo(args);
      case "error_record": return errorRecord(args);
      case "error_review": return errorReview(args);
      case "due_queue": return dueQueue(args);
      case "reminder_schedule": return reminderSchedule(args);
      case "handover_emit": return handoverEmit(args);
      case "handover_poll": return handoverPoll(args);
      case "workspace_read": return workspaceRead(args);
      case "workspace_patch": return workspacePatch(args);
      case "psychometrics_analyze": return { ok: true, code: EXIT_CODES.OK, data: analyzeClassExam(args) };
      case "stem_verify": {
        if (args.mode === "equation") return { ok: true, code: EXIT_CODES.OK, data: verifyEquationSolution(args) };
        if (args.mode === "equivalence") return { ok: true, code: EXIT_CODES.OK, data: verifyAlgebraicEquivalence(args) };
        if (args.mode === "dimension") return { ok: true, code: EXIT_CODES.OK, data: verifyPhysicalDimension(args) };
        throw new Error(`未知的 stem_verify mode: ${args.mode}`);
      }
      case "entitlement_check": return evaluateFeatureAccess(args.entitlement, args.requiredFeature);
      case "region_slot_query": return queryRegionSlot(args);
      case "pedagogy_vault_lookup": return pedagogyVaultLookup(args);
      default: return { ok: false, code: EXIT_CODES.E_INVALID_INPUT, error: `未知的微内核工具: ${toolName}` };
    }
  } catch (err) {
    return { ok: false, code: typeof err.code === "number" ? err.code : EXIT_CODES.E_INVALID_INPUT, error: err.message };
  }
}

export function handleJsonRpcMessage(msg) {
  const { id, method, params } = msg || {};
  if (method === "initialize") {
    return { jsonrpc: "2.0", id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "@xiaozhi/edu-kernel", version: "3.0.0" } } };
  }
  if (method === "notifications/initialized") return null;
  if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  if (method === "tools/call") {
    const payload = dispatchToolCall(params?.name, params?.arguments || {});
    return { jsonrpc: "2.0", id, result: { isError: !payload.ok && payload.code !== EXIT_CODES.E_ENTITLEMENT_DEGRADE_L1, content: [{ type: "text", text: JSON.stringify(payload) }] } };
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function startMcpStdioServer() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const resp = handleJsonRpcMessage(JSON.parse(trimmed));
      if (resp) process.stdout.write(JSON.stringify(resp) + "\n");
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${e.message}` } }) + "\n");
    }
  });
}
