// Sprint E1：VCR 磁带录制与零成本离线回放器（按请求语义 SHA-256 寻址，支撑 CI 无 API Key 毫秒级全链路回归）
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const VCR_MODES = Object.freeze(["off", "record", "replay", "auto"]);

/**
 * 报告默认写到哪：真跑（off / record / auto）写 evals/report/，离线回放写 evals/report/replay/。
 * 回放的是录好的通过样本，只说明评测管线没坏；分开放，免得它盖掉真跑的 _routing.md、_summary.json、_matrix.md。
 */
export function defaultReportDir(repoRoot, vcrMode = "off") {
  return vcrMode === "replay" ? join(repoRoot, "evals", "report", "replay") : join(repoRoot, "evals", "report");
}

function normalizeSystemText(system) {
  if (Array.isArray(system)) {
    return system
      .map((b) => (typeof b === "string" ? b : b?.text || ""))
      .filter(Boolean)
      .join("\n\n")
      .replace(/\r\n/g, "\n")
      .trim();
  }
  return String(system || "").replace(/\r\n/g, "\n").trim();
}

function normalizeMessageContent(content) {
  if (typeof content === "string") return content.replace(/\r\n/g, "\n");
  if (Array.isArray(content)) {
    return content.map((b) => {
      if (!b || typeof b !== "object") return b;
      if (b.type === "text") return { type: "text", text: String(b.text || "").replace(/\r\n/g, "\n") };
      if (b.type === "tool_use") return { type: "tool_use", name: b.name, input: b.input || {} };
      if (b.type === "tool_result") {
        return {
          type: "tool_result",
          content: String(b.content || "").replace(/\r\n/g, "\n"),
          ...(b.is_error ? { is_error: true } : {}),
        };
      }
      return b;
    });
  }
  return content;
}

/**
 * 计算跨操作系统（CRLF/LF 无关）且对 tool_use 随机 ID 不敏感的确定性请求签名
 */
export function computeVcrRequestKey({ role = "subject", provider = "anthropic", model = "", system = "", messages = [], tools = [] }) {
  const canonical = {
    role,
    provider: String(provider).toLowerCase(),
    model: String(model),
    system: normalizeSystemText(system),
    messages: (messages || []).map((m) => ({
      role: m.role,
      content: normalizeMessageContent(m.content),
    })),
    tools: (tools || []).map((t) => t.name).sort(),
  };
  return createHash("sha256").update(JSON.stringify(canonical), "utf-8").digest("hex");
}

export class VcrCacheMissError extends Error {
  constructor(key, meta) {
    super(
      `[VCR_CACHE_MISS] 离线回放未命中磁带记录 (key=${key.slice(0, 12)}..., role=${meta.role}, provider=${meta.provider}, model=${meta.model})。请先使用 --vcr=record 录制。`
    );
    this.name = "VcrCacheMissError";
    this.code = "VCR_CACHE_MISS";
    this.vcrKey = key;
    this.meta = meta;
  }
}

function normalizePatchVersionText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/^([ \t]*version:[ \t]*)(\d+\.\d+)\.\d+([ \t]*)$/gm, "$1$2.0$3")
    .replace(/("(?:protocolVersion|schemaVersion)":\s*")(\d+\.\d+)\.\d+(")/g, "$1$2.0$3");
}

function normalizePatchVersionSpec(reqSpec) {
  const normSystem = Array.isArray(reqSpec.system)
    ? reqSpec.system.map((b) => (typeof b === "string" ? normalizePatchVersionText(b) : { ...b, text: normalizePatchVersionText(b?.text) }))
    : normalizePatchVersionText(reqSpec.system);
  const normMessages = (reqSpec.messages || []).map((m) => {
    if (typeof m.content === "string") return { ...m, content: normalizePatchVersionText(m.content) };
    if (Array.isArray(m.content)) {
      return {
        ...m,
        content: m.content.map((b) => {
          if (!b || typeof b !== "object") return b;
          if (b.type === "text") return { ...b, text: normalizePatchVersionText(b.text) };
          if (b.type === "tool_result") return { ...b, content: normalizePatchVersionText(b.content) };
          return b;
        }),
      };
    }
    return m;
  });
  return { ...reqSpec, system: normSystem, messages: normMessages };
}

export class VcrCassetteStore {
  constructor({ mode = "off", cassetteFile } = {}) {
    if (!VCR_MODES.includes(mode)) {
      throw new Error(`不支持的 --vcr 模式 "${mode}"，可选：${VCR_MODES.join(", ")}`);
    }
    this.mode = mode;
    this.cassetteFile = cassetteFile ? resolve(cassetteFile) : null;
    this.entries = {};
    this.dirty = false;
    this.stats = { hits: 0, misses: 0, recorded: 0 };

    if (this.mode !== "off" && this.cassetteFile && existsSync(this.cassetteFile)) {
      const parsed = JSON.parse(readFileSync(this.cassetteFile, "utf-8"));
      this.entries = parsed.entries || {};
    }
  }

  isActive() {
    return this.mode !== "off";
  }

  isReplayOnly() {
    return this.mode === "replay";
  }

  /**
   * 包装任意异步模型调用函数 liveFn() -> Promise<response>
   */
  async intercept(reqSpec, liveFn) {
    if (this.mode === "off") {
      return liveFn();
    }

    const key = computeVcrRequestKey(reqSpec);
    if ((this.mode === "replay" || this.mode === "auto") && this.entries[key]) {
      this.stats.hits++;
      return structuredClone(this.entries[key].response);
    }

    if (this.mode === "replay" || this.mode === "auto") {
      const patchBaseKey = computeVcrRequestKey(normalizePatchVersionSpec(reqSpec));
      if (patchBaseKey !== key && this.entries[patchBaseKey]) {
        this.stats.hits++;
        return structuredClone(this.entries[patchBaseKey].response);
      }
    }

    if (this.mode === "replay") {
      this.stats.misses++;
      throw new VcrCacheMissError(key, {
        role: reqSpec.role,
        provider: reqSpec.provider,
        model: reqSpec.model,
      });
    }

    // record 或 auto 未命中时调用真实接口并落盘
    this.stats.misses++;
    const response = await liveFn();
    this.entries[key] = {
      meta: {
        role: reqSpec.role || "subject",
        provider: reqSpec.provider,
        model: reqSpec.model,
        recordedAt: new Date().toISOString(),
      },
      response: structuredClone(response),
    };
    this.stats.recorded++;
    this.dirty = true;
    this.flush();
    return response;
  }

  flush() {
    if (!this.dirty || !this.cassetteFile) return;
    mkdirSync(dirname(this.cassetteFile), { recursive: true });
    const sortedEntries = Object.fromEntries(
      Object.entries(this.entries).sort(([a], [b]) => a.localeCompare(b))
    );
    writeFileSync(
      this.cassetteFile,
      JSON.stringify(
        {
          schemaVersion: "1.0.0",
          entryCount: Object.keys(sortedEntries).length,
          entries: sortedEntries,
        },
        null,
        2
      ) + "\n",
      "utf-8"
    );
    this.dirty = false;
  }
}
