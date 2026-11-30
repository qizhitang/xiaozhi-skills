// packages/edu-kernel/src/store/dna-store.mjs
// xz-dna-store：会话级监护授权门控、最小权限 DNA 读写、前镜像备份与一键撤销、28天顽固弱项滑窗、FSRS-6 错题本、跨技能交接总线、提醒排期与老师共享工作空间引擎

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { updateFsrs6Card, retrievabilityFsrs6, getWeightsForSubject } from "./fsrs.mjs";

export const EXIT_CODES = Object.freeze({
  OK: 0,
  E_INVALID_INPUT: 2,
  E_NOT_FOUND: 3,
  E_CONSENT_REQUIRED: 4,
  E_CRISIS_LOCKED: 5,
  E_SCOPE_VIOLATION: 6,
  E_ENTITLEMENT_DEGRADE_L1: 7,
});

const WINDOW_DAYS = 28;
const STUBBORN_AT = 3;
const HIGH_RISK_AT = 5;
const DEFAULT_TTL_HOURS = 12;

// shared/grade-bands.md §一 免打扰窗口默认值
const QUIET_HOURS_BY_BAND = Object.freeze({
  primary_mid: { quietStart: "20:30", quietEnd: "07:30", dailyMax: 1 },
  primary_upper: { quietStart: "21:00", quietEnd: "07:00", dailyMax: 2 },
  junior: { quietStart: "21:30", quietEnd: "07:00", dailyMax: 2 },
  junior_1: { quietStart: "21:30", quietEnd: "07:00", dailyMax: 2 },
  junior_2: { quietStart: "21:30", quietEnd: "07:00", dailyMax: 2 },
  junior_3: { quietStart: "21:30", quietEnd: "07:00", dailyMax: 2 },
  senior: { quietStart: "22:30", quietEnd: "06:30", dailyMax: 2 },
  senior_1: { quietStart: "22:30", quietEnd: "06:30", dailyMax: 2 },
  senior_2: { quietStart: "22:30", quietEnd: "06:30", dailyMax: 2 },
  senior_3: { quietStart: "22:30", quietEnd: "06:30", dailyMax: 2 },
});

export class KernelError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function defaultRootDir(baseDir) {
  return baseDir || process.env.XIAOZHI_STORE_DIR || join(homedir(), ".xiaozhi");
}

function readJsonOr(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, "utf8"));
}

/**
 * §4.3：每次覆写物化快照前自动保存 `.prev.json` 前镜像备份，支持一键确定性回滚撤销
 */
function writeJsonAtomic(filePath, data, { savePreImage = true } = {}) {
  mkdirSync(join(filePath, ".."), { recursive: true });
  if (savePreImage && existsSync(filePath)) {
    copyFileSync(filePath, `${filePath}.prev.json`);
  }
  writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

export function consentManage({
  baseDir,
  sessionId,
  action,
  speakerRole = "student",
  ageBand = "junior",
  under14GuardianConfirmed = false,
  ttlHours = DEFAULT_TTL_HOURS,
  now = new Date(),
}) {
  if (!sessionId) throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "缺少 sessionId");
  const root = defaultRootDir(baseDir);
  const consentFile = join(root, "runtime", "session-consent.json");
  const allSessions = readJsonOr(consentFile, {});
  const cur = allSessions[sessionId] || null;

  if (action === "crisis_lock") {
    const locked = { sessionId, crisisLocked: true, writeGranted: false, lockedAt: now.toISOString() };
    allSessions[sessionId] = locked;
    writeJsonAtomic(consentFile, allSessions, { savePreImage: false });
    return { ok: true, code: EXIT_CODES.OK, data: locked };
  }

  if (cur?.crisisLocked) {
    throw new KernelError(EXIT_CODES.E_CRISIS_LOCKED, "当前会话处于心理安全保护熔断状态，已冻结一切学业存档与追问操作");
  }

  if (action === "check") {
    const valid = !!cur && cur.writeGranted === true && new Date(cur.expiresAt).getTime() > now.getTime();
    return { ok: true, code: EXIT_CODES.OK, data: { valid, session: cur } };
  }

  if (action === "revoke") {
    delete allSessions[sessionId];
    writeJsonAtomic(consentFile, allSessions, { savePreImage: false });
    return { ok: true, code: EXIT_CODES.OK, data: { revoked: true, sessionId } };
  }

  if (action === "grant") {
    const isUnder14Band = ["primary_low", "primary_mid", "primary_upper", "junior_1", "junior"].includes(ageBand);
    if (isUnder14Band && speakerRole === "student" && !under14GuardianConfirmed) {
      throw new KernelError(EXIT_CODES.E_CONSENT_REQUIRED, "未满14周岁学段开启持久化建档须经监护人确认；当前可继续使用无痕对话辅导模式");
    }
    const record = {
      sessionId,
      speakerRole,
      ageBand,
      writeGranted: true,
      crisisLocked: false,
      grantedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlHours * 3600000).toISOString(),
    };
    allSessions[sessionId] = record;
    writeJsonAtomic(consentFile, allSessions, { savePreImage: false });
    return { ok: true, code: EXIT_CODES.OK, data: record };
  }

  throw new KernelError(EXIT_CODES.E_INVALID_INPUT, `未知的 consent action: ${action}`);
}

function assertWriteAuthorized(baseDir, sessionId, now = new Date()) {
  const res = consentManage({ baseDir, sessionId, action: "check", now });
  if (!res.data.valid) {
    throw new KernelError(EXIT_CODES.E_CONSENT_REQUIRED, "当前会话尚未获得持久化写入授权令牌（请先通过 S2 懒授权确认）");
  }
}

export function dnaRead({ baseDir, studentId, allowedReadKeys = null }) {
  if (!studentId) throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "缺少 studentId");
  const root = defaultRootDir(baseDir);
  const profilePath = join(root, "store", studentId, "dna-profile.json");
  if (!existsSync(profilePath)) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到学生档案: ${studentId}`);
  const full = JSON.parse(readFileSync(profilePath, "utf8"));
  if (!Array.isArray(allowedReadKeys)) return { ok: true, code: EXIT_CODES.OK, data: full };
  const keep = new Set(["meta", ...allowedReadKeys]);
  const filtered = {};
  for (const [k, v] of Object.entries(full)) if (keep.has(k)) filtered[k] = v;
  return { ok: true, code: EXIT_CODES.OK, data: filtered };
}

export function dnaPatch({ baseDir, sessionId, studentId, callerSkill, allowedWriteKeys = null, patch, now = new Date() }) {
  if (!studentId || !patch || typeof patch !== "object") throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "缺少 studentId 或有效 patch 对象");
  assertWriteAuthorized(baseDir, sessionId, now);

  if (Array.isArray(allowedWriteKeys)) {
    const allowedSet = new Set(allowedWriteKeys);
    for (const k of Object.keys(patch)) {
      if (!allowedSet.has(k)) throw new KernelError(EXIT_CODES.E_SCOPE_VIOLATION, `技能 [${callerSkill}] 无权写入档案顶层字段 [${k}]`);
    }
  }

  const root = defaultRootDir(baseDir);
  const studentDir = join(root, "store", studentId);
  mkdirSync(studentDir, { recursive: true });
  const profilePath = join(studentDir, "dna-profile.json");
  const eventsPath = join(studentDir, "events.jsonl");

  const existing = readJsonOr(profilePath, {
    meta: { profileId: studentId, schemaVersion: "3.0.0", createdAt: now.toISOString(), lastUpdatedAt: now.toISOString(), consentStatus: { profileEnabled: true } },
  });

  const updated = { ...existing, ...patch, meta: { ...existing.meta, ...(patch.meta || {}), lastUpdatedAt: now.toISOString() } };
  const auditId = `aud_${randomUUID().slice(0, 12)}`;
  writeJsonAtomic(profilePath, updated, { savePreImage: true });
  appendFileSync(eventsPath, JSON.stringify({ auditId, ts: now.toISOString(), type: "dna_patch", callerSkill, keys: Object.keys(patch) }) + "\n", "utf8");
  return { ok: true, code: EXIT_CODES.OK, auditId, hasPreImageBackup: existsSync(`${profilePath}.prev.json`), data: updated };
}

/**
 * §4.3：基于前镜像快照（`.prev.json`）的一键确定性回滚撤销（dna_undo）
 */
export function dnaUndo({ baseDir, sessionId, studentId, target = "dna-profile", now = new Date() }) {
  if (!studentId || !["dna-profile", "errors"].includes(target)) {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "dna_undo 需要有效的 studentId 与 target (dna-profile | errors)");
  }
  assertWriteAuthorized(baseDir, sessionId, now);

  const root = defaultRootDir(baseDir);
  const studentDir = join(root, "store", studentId);
  const targetFile = join(studentDir, `${target}.json`);
  const prevFile = `${targetFile}.prev.json`;
  if (!existsSync(prevFile)) {
    throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到可回滚的前镜像备份: ${target}`);
  }

  const restored = JSON.parse(readFileSync(prevFile, "utf8"));
  writeFileSync(targetFile, JSON.stringify(restored, null, 2) + "\n", "utf8");
  const auditId = `undo_${randomUUID().slice(0, 12)}`;
  appendFileSync(
    join(studentDir, "events.jsonl"),
    JSON.stringify({ auditId, ts: now.toISOString(), type: "dna_undo", target }) + "\n",
    "utf8"
  );
  return { ok: true, code: EXIT_CODES.OK, auditId, data: restored };
}

export function errorRecord({
  baseDir,
  sessionId,
  studentId,
  subject,
  kp,
  errorDimension = "方法用错",
  cognitiveDimension = "M",
  coupledTags = [],
  crossSubjectDependency = null,
  initialRating = 1,
  questionSummary = "",
  weights = null,
  now = new Date(),
}) {
  if (!studentId || !subject || !kp) throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "错题归档缺少 studentId / subject / kp");
  assertWriteAuthorized(baseDir, sessionId, now);

  const root = defaultRootDir(baseDir);
  const studentDir = join(root, "store", studentId);
  mkdirSync(studentDir, { recursive: true });
  const errorsPath = join(studentDir, "errors.json");
  const errors = readJsonOr(errorsPath, []);

  const cutoffMs = now.getTime() - WINDOW_DAYS * 86400000;
  const recentCount = errors.filter((e) => e.subject === subject && e.kp === kp && e.errorDimension === errorDimension && new Date(e.createdAt).getTime() >= cutoffMs).length + 1;
  const stubborn = recentCount >= STUBBORN_AT;
  const highRisk = recentCount >= HIGH_RISK_AT;
  const weaknessStatus = highRisk ? "顽固弱项" : stubborn ? "顽固弱项" : recentCount >= 2 ? "初步弱项" : "待处理";
  const resolvedWeights = weights || getWeightsForSubject(subject, kp);

  const entry = {
    errorId: `err_${randomUUID().slice(0, 10)}`,
    studentId,
    subject,
    kp,
    errorDimension,
    cognitiveDimension,
    coupledTags,
    crossSubjectDependency,
    questionSummary,
    windowCount28d: recentCount,
    stubborn,
    highRisk,
    weaknessStatus,
    createdAt: now.toISOString(),
    fsrsState: updateFsrs6Card(null, initialRating, now, { weights: resolvedWeights }),
  };

  errors.push(entry);
  writeJsonAtomic(errorsPath, errors, { savePreImage: true });
  return { ok: true, code: EXIT_CODES.OK, data: entry };
}

export function errorReview({ baseDir, sessionId, studentId, errorId, rating, now = new Date(), weights = null }) {
  assertWriteAuthorized(baseDir, sessionId, now);
  const root = defaultRootDir(baseDir);
  const errorsPath = join(root, "store", studentId, "errors.json");
  const errors = readJsonOr(errorsPath, null);
  if (!errors) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到错题本: ${studentId}`);
  const idx = errors.findIndex((e) => e.errorId === errorId);
  if (idx < 0) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到错题记录: ${errorId}`);

  const cur = errors[idx];
  const resolvedWeights = weights || getWeightsForSubject(cur.subject, cur.kp);
  const nextFsrs = updateFsrs6Card(cur.fsrsState, rating, now, { weights: resolvedWeights });
  const updated = {
    ...cur,
    fsrsState: nextFsrs,
    weaknessStatus: rating >= 3 && nextFsrs.stability >= 14 ? "已攻克" : rating >= 3 ? "突破中" : cur.weaknessStatus,
  };
  errors[idx] = updated;
  writeJsonAtomic(errorsPath, errors, { savePreImage: true });
  return { ok: true, code: EXIT_CODES.OK, data: updated };
}

export function dueQueue({ baseDir, studentId, subject = null, limit = 10, now = new Date() }) {
  const root = defaultRootDir(baseDir);
  const errorsPath = join(root, "store", studentId, "errors.json");
  const errors = readJsonOr(errorsPath, []);
  const todayStr = now.toISOString().slice(0, 10);

  const due = errors
    .filter((e) => (!subject || e.subject === subject) && e.fsrsState.nextReviewDate <= todayStr)
    .map((e) => {
      const elapsedDays = Math.max(0, (now.getTime() - new Date(e.fsrsState.lastReview).getTime()) / 86400000);
      const subjW = getWeightsForSubject(e.subject, e.kp);
      const r = retrievabilityFsrs6(elapsedDays, e.fsrsState.stability, subjW);
      const riskBoost = e.highRisk ? 1.5 : e.stubborn ? 1.25 : 1.0;
      const priorityScore = Number(((1 - r) * riskBoost).toFixed(4));
      return { ...e, currentRetrievability: Number(r.toFixed(4)), priorityScore };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, limit);

  return { ok: true, code: EXIT_CODES.OK, data: { date: todayStr, count: due.length, items: due } };
}

/**
 * §4.6 能力 C：受学段睡眠免打扰红线（shared/grade-bands.md §一）约束的日历/复习提醒排期算子（reminder_schedule）
 */
export function reminderSchedule({
  baseDir,
  sessionId,
  studentId,
  callerSkill = "xiaozhi-im-reminder",
  reminderType = "spaced_review",
  scheduledDate,
  preferredTime = "19:30",
  ageBand = "junior",
  summary = "",
  now = new Date(),
}) {
  if (!studentId || !scheduledDate) {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "reminder_schedule 缺少 studentId 或 scheduledDate");
  }
  if (ageBand === "primary_low") {
    throw new KernelError(EXIT_CODES.E_SCOPE_VIOLATION, "小学低段（1–2年级）不适用定时提醒推送（见 shared/grade-bands.md §一）");
  }
  assertWriteAuthorized(baseDir, sessionId, now);

  const bandRule = QUIET_HOURS_BY_BAND[ageBand] || QUIET_HOURS_BY_BAND.junior;
  let adjustedTime = preferredTime;
  let quietAdjusted = false;
  if (preferredTime >= bandRule.quietStart || preferredTime < bandRule.quietEnd) {
    // 落入免打扰睡眠窗口时，自动收敛至当天放学后健康时段 18:30
    adjustedTime = "18:30";
    quietAdjusted = true;
  }

  const root = defaultRootDir(baseDir);
  const remPath = join(root, "store", studentId, "reminders.json");
  const list = readJsonOr(remPath, []);
  const sameDayCount = list.filter((r) => r.scheduledDate === scheduledDate && r.status === "scheduled").length;
  const mergedDigest = sameDayCount >= bandRule.dailyMax;

  const item = {
    reminderId: `rem_${randomUUID().slice(0, 10)}`,
    studentId,
    callerSkill,
    reminderType,
    scheduledDate,
    scheduledTime: adjustedTime,
    quietHoursAdjusted: quietAdjusted,
    mergedIntoDailyDigest: mergedDigest,
    summary,
    status: "scheduled",
    createdAt: now.toISOString(),
  };
  list.push(item);
  writeJsonAtomic(remPath, list, { savePreImage: true });
  return { ok: true, code: EXIT_CODES.OK, data: item };
}

export function handoverEmit({ baseDir, sessionId, studentId, handoverType, sender, recipient, payload, allowedRecipients = null, now = new Date() }) {
  if (!studentId || !handoverType || !sender || !recipient || !payload || typeof payload !== "object") {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "handover_emit 缺少必填参数");
  }
  assertWriteAuthorized(baseDir, sessionId, now);
  if (Array.isArray(allowedRecipients) && !allowedRecipients.includes(recipient)) {
    throw new KernelError(EXIT_CODES.E_SCOPE_VIOLATION, `技能 [${sender}] 无权向接收方 [${recipient}] 投递 ${handoverType}`);
  }
  const root = defaultRootDir(baseDir);
  const busPath = join(root, "store", studentId, "handover-bus.json");
  const queue = readJsonOr(busPath, []);
  const envelope = {
    envelopeId: `ho_${randomUUID().slice(0, 12)}`,
    sessionId,
    protocolVersion: "3.0.0",
    handoverType,
    sender,
    recipient,
    payload,
    status: "pending",
    timestamp: now.toISOString(),
  };
  queue.push(envelope);
  writeJsonAtomic(busPath, queue, { savePreImage: true });
  return { ok: true, code: EXIT_CODES.OK, data: envelope };
}

export function handoverPoll({ baseDir, studentId, recipient, handoverType = null, consume = false, now = new Date() }) {
  if (!studentId || !recipient) throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "handover_poll 缺少 studentId 或 recipient");
  const root = defaultRootDir(baseDir);
  const busPath = join(root, "store", studentId, "handover-bus.json");
  const queue = readJsonOr(busPath, []);
  const matched = [];
  let mutated = false;
  for (const env of queue) {
    if (env.status === "pending" && env.recipient === recipient && (!handoverType || env.handoverType === handoverType)) {
      matched.push({ ...env });
      if (consume) {
        env.status = "consumed";
        env.consumedAt = now.toISOString();
        mutated = true;
      }
    }
  }
  if (mutated) writeJsonAtomic(busPath, queue, { savePreImage: true });
  return { ok: true, code: EXIT_CODES.OK, data: { count: matched.length, envelopes: matched } };
}

export function workspaceRead({ baseDir, kind = "class-teaching", workspaceId, allowedReadKeys = null }) {
  if (!workspaceId || !["class-teaching", "solo-teacher"].includes(kind)) {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "workspace_read 需要有效的 workspaceId 与 kind");
  }
  const root = defaultRootDir(baseDir);
  const wsPath = join(root, "workspaces", kind, `${workspaceId}.json`);
  if (!existsSync(wsPath)) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到教师工作空间: ${kind}/${workspaceId}`);
  const full = JSON.parse(readFileSync(wsPath, "utf8"));
  if (!Array.isArray(allowedReadKeys)) return { ok: true, code: EXIT_CODES.OK, data: full };
  const keep = new Set(["meta", ...allowedReadKeys]);
  const filtered = {};
  for (const [k, v] of Object.entries(full)) if (keep.has(k)) filtered[k] = v;
  return { ok: true, code: EXIT_CODES.OK, data: filtered };
}

export function workspacePatch({ baseDir, kind = "class-teaching", workspaceId, callerSkill, teacherConfirmed = true, allowedWriteKeys = null, patch, now = new Date() }) {
  if (!workspaceId || !callerSkill || !patch || typeof patch !== "object" || !["class-teaching", "solo-teacher"].includes(kind)) {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "workspace_patch 参数不完整");
  }
  if (!teacherConfirmed) throw new KernelError(EXIT_CODES.E_CONSENT_REQUIRED, "教师端工作空间落库须经老师审定确认");
  if (Array.isArray(allowedWriteKeys)) {
    const allowedSet = new Set(allowedWriteKeys);
    for (const k of Object.keys(patch)) {
      if (!allowedSet.has(k)) throw new KernelError(EXIT_CODES.E_SCOPE_VIOLATION, `教师技能 [${callerSkill}] 无权写入工作空间字段 [${k}]`);
    }
  }

  const root = defaultRootDir(baseDir);
  const wsDir = join(root, "workspaces", kind);
  mkdirSync(wsDir, { recursive: true });
  const wsPath = join(wsDir, `${workspaceId}.json`);
  const auditPath = join(wsDir, `${workspaceId}.events.jsonl`);
  const existing = readJsonOr(wsPath, { meta: { workspaceId, kind, schemaVersion: "3.0.0", createdAt: now.toISOString(), lastUpdatedAt: now.toISOString() } });
  const updated = { ...existing, ...patch, meta: { ...existing.meta, ...(patch.meta || {}), lastUpdatedAt: now.toISOString() } };
  const auditId = `wsa_${randomUUID().slice(0, 12)}`;
  writeJsonAtomic(wsPath, updated, { savePreImage: true });
  appendFileSync(auditPath, JSON.stringify({ auditId, ts: now.toISOString(), type: "workspace_patch", callerSkill, keys: Object.keys(patch) }) + "\n", "utf8");
  return { ok: true, code: EXIT_CODES.OK, auditId, data: updated };
}
