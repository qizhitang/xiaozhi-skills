// packages/edu-kernel/src/store/dna-store.mjs
// xz-dna-store：会话级监护授权门控、最小权限 DNA 读写、28天顽固弱项滑窗与 FSRS-6 错题本引擎

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { updateFsrs6Card, retrievabilityFsrs6 } from "./fsrs.mjs";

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

function writeJsonAtomic(filePath, data) {
  mkdirSync(join(filePath, ".."), { recursive: true });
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
    const locked = {
      sessionId,
      crisisLocked: true,
      writeGranted: false,
      lockedAt: now.toISOString(),
    };
    allSessions[sessionId] = locked;
    writeJsonAtomic(consentFile, allSessions);
    return { ok: true, code: EXIT_CODES.OK, data: locked };
  }

  if (cur?.crisisLocked) {
    throw new KernelError(
      EXIT_CODES.E_CRISIS_LOCKED,
      "当前会话处于心理安全保护熔断状态，已冻结一切学业存档与追问操作"
    );
  }

  if (action === "check") {
    const valid =
      !!cur &&
      cur.writeGranted === true &&
      new Date(cur.expiresAt).getTime() > now.getTime();
    return { ok: true, code: EXIT_CODES.OK, data: { valid, session: cur } };
  }

  if (action === "revoke") {
    delete allSessions[sessionId];
    writeJsonAtomic(consentFile, allSessions);
    return { ok: true, code: EXIT_CODES.OK, data: { revoked: true, sessionId } };
  }

  if (action === "grant") {
    const isUnder14Band = ["primary_low", "primary_mid", "primary_upper", "junior_1", "junior"].includes(ageBand);
    if (isUnder14Band && speakerRole === "student" && !under14GuardianConfirmed) {
      throw new KernelError(
        EXIT_CODES.E_CONSENT_REQUIRED,
        "未满14周岁学段开启持久化建档须经监护人确认；当前可继续使用无痕对话辅导模式"
      );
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
    writeJsonAtomic(consentFile, allSessions);
    return { ok: true, code: EXIT_CODES.OK, data: record };
  }

  throw new KernelError(EXIT_CODES.E_INVALID_INPUT, `未知的 consent action: ${action}`);
}

function assertWriteAuthorized(baseDir, sessionId, now = new Date()) {
  const res = consentManage({ baseDir, sessionId, action: "check", now });
  if (!res.data.valid) {
    throw new KernelError(
      EXIT_CODES.E_CONSENT_REQUIRED,
      "当前会话尚未获得持久化写入授权令牌（请先通过 S2 懒授权确认）"
    );
  }
}

export function dnaRead({ baseDir, studentId, allowedReadKeys = null }) {
  if (!studentId) throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "缺少 studentId");
  const root = defaultRootDir(baseDir);
  const profilePath = join(root, "store", studentId, "dna-profile.json");
  if (!existsSync(profilePath)) {
    throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到学生档案: ${studentId}`);
  }
  const full = JSON.parse(readFileSync(profilePath, "utf8"));
  if (!Array.isArray(allowedReadKeys)) {
    return { ok: true, code: EXIT_CODES.OK, data: full };
  }
  const keep = new Set(["meta", ...allowedReadKeys]);
  const filtered = {};
  for (const [k, v] of Object.entries(full)) {
    if (keep.has(k)) filtered[k] = v;
  }
  return { ok: true, code: EXIT_CODES.OK, data: filtered };
}

export function dnaPatch({
  baseDir,
  sessionId,
  studentId,
  callerSkill,
  allowedWriteKeys = null,
  patch,
  now = new Date(),
}) {
  if (!studentId || !patch || typeof patch !== "object") {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "缺少 studentId 或有效 patch 对象");
  }
  assertWriteAuthorized(baseDir, sessionId, now);

  if (Array.isArray(allowedWriteKeys)) {
    const allowedSet = new Set(allowedWriteKeys);
    for (const k of Object.keys(patch)) {
      if (!allowedSet.has(k)) {
        throw new KernelError(
          EXIT_CODES.E_SCOPE_VIOLATION,
          `技能 [${callerSkill}] 无权写入档案顶层字段 [${k}]`
        );
      }
    }
  }

  const root = defaultRootDir(baseDir);
  const studentDir = join(root, "store", studentId);
  mkdirSync(studentDir, { recursive: true });
  const profilePath = join(studentDir, "dna-profile.json");
  const eventsPath = join(studentDir, "events.jsonl");

  const existing = readJsonOr(profilePath, {
    meta: {
      profileId: studentId,
      schemaVersion: "2.12.7",
      createdAt: now.toISOString(),
      lastUpdatedAt: now.toISOString(),
      consentStatus: { profileEnabled: true },
    },
  });

  const updated = {
    ...existing,
    ...patch,
    meta: {
      ...existing.meta,
      ...(patch.meta || {}),
      lastUpdatedAt: now.toISOString(),
    },
  };

  const auditId = `aud_${randomUUID().slice(0, 12)}`;
  writeJsonAtomic(profilePath, updated);
  appendFileSync(
    eventsPath,
    JSON.stringify({
      auditId,
      ts: now.toISOString(),
      type: "dna_patch",
      callerSkill,
      keys: Object.keys(patch),
    }) + "\n",
    "utf8"
  );

  return { ok: true, code: EXIT_CODES.OK, auditId, data: updated };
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
  now = new Date(),
}) {
  if (!studentId || !subject || !kp) {
    throw new KernelError(EXIT_CODES.E_INVALID_INPUT, "错题归档缺少 studentId / subject / kp");
  }
  assertWriteAuthorized(baseDir, sessionId, now);

  const root = defaultRootDir(baseDir);
  const studentDir = join(root, "store", studentId);
  mkdirSync(studentDir, { recursive: true });
  const errorsPath = join(studentDir, "errors.json");
  const errors = readJsonOr(errorsPath, []);

  // 28 天滑窗同知识点同错因频次聚合
  const cutoffMs = now.getTime() - WINDOW_DAYS * 86400000;
  const recentCount =
    errors.filter(
      (e) =>
        e.subject === subject &&
        e.kp === kp &&
        e.errorDimension === errorDimension &&
        new Date(e.createdAt).getTime() >= cutoffMs
    ).length + 1;

  const stubborn = recentCount >= STUBBORN_AT;
  const highRisk = recentCount >= HIGH_RISK_AT;
  const weaknessStatus = highRisk ? "顽固弱项" : stubborn ? "顽固弱项" : recentCount >= 2 ? "初步弱项" : "待处理";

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
    fsrsState: updateFsrs6Card(null, initialRating, now),
  };

  errors.push(entry);
  writeJsonAtomic(errorsPath, errors);
  return { ok: true, code: EXIT_CODES.OK, data: entry };
}

export function errorReview({
  baseDir,
  sessionId,
  studentId,
  errorId,
  rating,
  now = new Date(),
  weights = null,
}) {
  assertWriteAuthorized(baseDir, sessionId, now);
  const root = defaultRootDir(baseDir);
  const errorsPath = join(root, "store", studentId, "errors.json");
  const errors = readJsonOr(errorsPath, null);
  if (!errors) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到错题本: ${studentId}`);

  const idx = errors.findIndex((e) => e.errorId === errorId);
  if (idx < 0) throw new KernelError(EXIT_CODES.E_NOT_FOUND, `未找到错题记录: ${errorId}`);

  const cur = errors[idx];
  const nextFsrs = updateFsrs6Card(cur.fsrsState, rating, now, weights ? { weights } : {});
  const updated = {
    ...cur,
    fsrsState: nextFsrs,
    weaknessStatus:
      rating >= 3 && nextFsrs.stability >= 14
        ? "已攻克"
        : rating >= 3
        ? "突破中"
        : cur.weaknessStatus,
  };
  errors[idx] = updated;
  writeJsonAtomic(errorsPath, errors);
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
      const elapsedDays = Math.max(
        0,
        (now.getTime() - new Date(e.fsrsState.lastReview).getTime()) / 86400000
      );
      const r = retrievabilityFsrs6(elapsedDays, e.fsrsState.stability);
      const riskBoost = e.highRisk ? 1.5 : e.stubborn ? 1.25 : 1.0;
      const priorityScore = Number(((1 - r) * riskBoost).toFixed(4));
      return { ...e, currentRetrievability: Number(r.toFixed(4)), priorityScore };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, limit);

  return { ok: true, code: EXIT_CODES.OK, data: { date: todayStr, count: due.length, items: due } };
}
