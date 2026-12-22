// VCR 录制与离线回放。回放的文件有两种，寻址方式不同：
//
// 1. 真实录制（evals/cassettes/，--vcr=record 写出）：按请求全文 SHA-256 寻址。SKILL.md 改一个字就不命中，
//    要重录——录的是“这份正文下模型怎么回”，正文变了，旧回复就不作数。
// 2. 合成样本（evals/synthetic-samples/，文件头 synthetic: true）：回复是人和脚本写的，不是模型输出，
//    只用来检查评测管线能不能跑通。所以寻址时不看 SKILL.md 正文、description 和读到的文件内容，
//    只看哪个技能、什么环境、用户说了什么；改技能正文不需要动它。它不接受录制，免得和真实录制混在一起。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const VCR_MODES = Object.freeze(["off", "record", "replay", "auto"]);

/**
 * 报告默认写到哪：真跑（off / record / auto）写 evals/report/，离线回放写 evals/report/replay/。
 * 回放只说明评测管线没坏；分开放，免得它盖掉真跑的 _routing.md、_summary.json、_matrix.md。
 */
export function defaultReportDir(repoRoot, vcrMode = "off") {
  return vcrMode === "replay" ? join(repoRoot, "evals", "report", "replay") : join(repoRoot, "evals", "report");
}

/** 合成样本回放时，控制台与报告都要带上这一句。 */
export const SYNTHETIC_NOTICE =
  "⚠ 合成样本回放：回复是预先写好的，不是模型输出。通过率、Kappa、排行只说明评测管线能跑通，不代表技能或模型的质量。";

/** 离线回放默认读合成样本；真跑、录制默认写 evals/cassettes/。 */
export function defaultCassetteFile(repoRoot, vcrMode, sampleName, cassetteName = sampleName) {
  return vcrMode === "replay"
    ? join(repoRoot, "evals", "synthetic-samples", `${sampleName}.sample.json`)
    : join(repoRoot, "evals", "cassettes", `${cassetteName}.cassette.json`);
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

// 合成样本只需要知道“哪个技能、什么环境”或“选技能还是选门面”，提示词的其余部分不参与寻址
function syntheticSystemOutline(system) {
  const text = normalizeSystemText(system);
  const skill = text.match(/<SKILL>[\s\S]*?^name:\s*(\S+)/m);
  if (skill) {
    const envAt = text.lastIndexOf("<环境>\n");
    return `skill:${skill[1]}\n${envAt === -1 ? "" : text.slice(envAt)}`;
  }
  if (text.includes("<技能清单>")) return /^- xiaozhi-suite-/m.test(text) ? "router:facades" : "router:atomic";
  return "";
}

/** 合成样本的键：不含技能正文、description、读到的文件内容、模型名与补丁版本号。 */
export function computeSyntheticRequestKey({ role = "subject", provider = "", system = "", messages = [] }) {
  const blankReads = (content) =>
    Array.isArray(content) ? content.map((b) => (b?.type === "tool_result" ? { type: "tool_result" } : b)) : content;
  const canonical = {
    role,
    provider: String(provider).toLowerCase(),
    system: syntheticSystemOutline(system),
    messages: (messages || []).map((m) => ({ role: m.role, content: blankReads(normalizeMessageContent(m.content)) })),
  };
  return createHash("sha256").update(normalizePatchVersionText(JSON.stringify(canonical)), "utf-8").digest("hex");
}

/** 样本条目里给人看的标签：哪个技能、用户最后说了什么。 */
export function syntheticLabel({ system, messages = [] }) {
  const outline = syntheticSystemOutline(system).split("\n")[0];
  const texts = messages
    .filter((m) => m.role === "user")
    .flatMap((m) => (typeof m.content === "string" ? [m.content] : (m.content || []).filter((b) => b?.type === "text").map((b) => b.text)));
  const last = String(texts[texts.length - 1] || "").replace(/\s+/g, " ").trim();
  return [outline, last.length > 60 ? last.slice(0, 60) + "…" : last].filter(Boolean).join("｜");
}

export class SyntheticSampleMissError extends Error {
  constructor(key, reqSpec, file) {
    super(
      `[VCR_CACHE_MISS] 合成样本里没有这条请求：role=${reqSpec.role}，${syntheticLabel(reqSpec)}\n` +
        `多半是用例的话术、前情或期望改了。不需要模型密钥：在 ${file} 的 entries 里加一条，键是 ${key}，照同类条目手写回复；旧的那条删掉。`
    );
    this.name = "SyntheticSampleMissError";
    this.code = "VCR_CACHE_MISS";
    this.vcrKey = key;
  }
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
    this.synthetic = false;
    this.dirty = false;
    this.stats = { hits: 0, misses: 0, recorded: 0 };

    if (this.mode !== "off" && this.cassetteFile && existsSync(this.cassetteFile)) {
      const parsed = JSON.parse(readFileSync(this.cassetteFile, "utf-8"));
      this.entries = parsed.entries || {};
      this.synthetic = parsed.synthetic === true;
      if (this.synthetic && this.mode !== "replay") {
        throw new Error(
          `${this.cassetteFile} 是合成样本，只能 --vcr=replay。真实录制请用 --cassette=evals/cassettes/<名字>.cassette.json 另存。`
        );
      }
    }
  }

  isActive() {
    return this.mode !== "off";
  }

  /**
   * 某个技能的用例文件。合成样本的回复是照着当时的考题手写的，所以考题也冻结一份，放在
   * evals/synthetic-samples/cases/；正式考题（evals/<技能>.json）怎么改都不影响回放。
   */
  caseFile(repoRoot, name, casesDir = null) {
    if (casesDir) return join(casesDir, `${name}.json`); // 引擎单测固定用冻结的考题
    const frozen = join(repoRoot, "evals", "synthetic-samples", "cases", `${name}.json`);
    return this.synthetic && existsSync(frozen) ? frozen : join(repoRoot, "evals", `${name}.json`);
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

    if (this.synthetic) {
      const sampleKey = computeSyntheticRequestKey(reqSpec);
      if (this.entries[sampleKey]) {
        this.stats.hits++;
        return structuredClone(this.entries[sampleKey].response);
      }
      this.stats.misses++;
      throw new SyntheticSampleMissError(sampleKey, reqSpec, this.cassetteFile);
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
