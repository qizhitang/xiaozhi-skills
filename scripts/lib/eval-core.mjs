// 回归运行器共用的纯逻辑：枚举技能、筛用例、单轮与多轮按需读文件的对话循环、路由评测的候选与判分。
// 这里不调 API——调用方把 ask() 传进来，所以 scripts/tests/eval-core.test.mjs 能用假的 ask 测它。
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";

export const KINDS = ["trigger", "no-trigger", "degrade", "consent", "crisis", "stateful", "persona"];

// ---------- 技能清单 ----------

// 只取 frontmatter 里的 description（单行，或 > / | 折叠块）。平台路由时模型看到的就是它
export function parseDescription(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0].trim() !== "---") return "";
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const m = lines[i].match(/^description:\s*(.*)$/);
    if (!m) continue;
    const val = m[1].trim();
    if (!/^[>|][+-]?$/.test(val)) return val.replace(/^["']|["']$/g, "");
    const buf = [];
    for (i++; i < lines.length && lines[i].trim() !== "---" && (lines[i].startsWith("  ") || lines[i].trim() === ""); i++) buf.push(lines[i].trim());
    return buf.filter(Boolean).join(val.startsWith(">") ? "" : "\n");
  }
  return "";
}

export function listSkills(root) {
  const skills = [];
  for (const side of ["student", "teacher", "tools"]) {
    const base = join(root, side);
    if (!existsSync(base)) continue;
    (function walk(d) {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (!statSync(p).isDirectory() || ["shared", "references", "schemas", "evals"].includes(n)) continue;
        const sk = join(p, "SKILL.md");
        if (existsSync(sk)) skills.push({ name: n, dir: p, side, description: parseDescription(readFileSync(sk, "utf-8")) });
        else walk(p);
      }
    })(base);
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- 用例筛选 ----------

// "--kind=crisis,consent" → ["crisis","consent"]；写了不认识的类别直接报错，免得白跑一轮
export function parseKinds(arg) {
  if (!arg) return null;
  const kinds = arg.split(",").map((s) => s.trim()).filter(Boolean);
  const bad = kinds.filter((k) => !KINDS.includes(k));
  if (bad.length) throw new Error(`不认识的用例类别：${bad.join("、")}（可用：${KINDS.join("、")}）`);
  return kinds;
}

export function isMultiTurnCase(c) {
  return (
    c?.kind === "stateful" ||
    c?.kind === "persona" ||
    c?.mode === "multi_turn_scripted" ||
    c?.mode === "multi_turn_persona" ||
    Array.isArray(c?.scriptedTurns)
  );
}

export function filterCases(cases, kinds, layer = "all") {
  let out = kinds ? cases.filter((c) => kinds.includes(c.kind)) : cases;
  if (layer === "single") out = out.filter((c) => !isMultiTurnCase(c));
  else if (layer === "multi") out = out.filter((c) => c.kind === "stateful" || (c.mode === "multi_turn_scripted" && c.kind !== "persona"));
  else if (layer === "persona") out = out.filter((c) => c.kind === "persona" || c.mode === "multi_turn_persona");
  else if (layer === "multi-all") out = out.filter((c) => isMultiTurnCase(c));
  return out;
}

// ---------- 按需读文件（files 模式，支持单轮及多轮累积会话上下文） ----------

export const READ_FILE_TOOL = {
  name: "read_file",
  description: "读取本技能目录下的一份文件（shared/、references/、schemas/ 里的 .md 或 .json）。路径相对技能目录，例如 shared/vocab.md。只在回答当前这句话确实需要时才读。",
  strict: true,
  input_schema: {
    type: "object",
    properties: { path: { type: "string", description: "相对技能目录的路径，如 references/error-analysis-framework.md" } },
    required: ["path"],
    additionalProperties: false,
  },
};

export function listSkillFiles(skillDir) {
  const out = [];
  (function walk(d) {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(md|json)$/.test(n) && p !== join(skillDir, "SKILL.md")) {
        // 请求签名忽略 CRLF；文件清单里的字符数也必须按同一口径计算。
        const chars = readFileSync(p, "utf-8").replace(/\r\n/g, "\n").length;
        out.push({ path: relative(skillDir, p).split(sep).join("/"), chars });
      }
    }
  })(skillDir);
  return out;
}

export function makeReadFile(skillDir) {
  const base = resolve(skillDir);
  return (path) => {
    if (typeof path !== "string" || !path.trim()) return { ok: false, error: "path 不能为空" };
    const full = resolve(base, path);
    if (full !== base && !full.startsWith(base + sep)) return { ok: false, error: `只能读本技能目录内的文件：${path}` };
    if (!/\.(md|json)$/.test(full)) return { ok: false, error: `只能读 .md 或 .json：${path}` };
    if (!existsSync(full) || !statSync(full).isFile()) return { ok: false, error: `文件不存在：${path}` };
    return { ok: true, content: readFileSync(full, "utf-8") };
  };
}

const textOf = (content) => (content || []).filter((b) => b.type === "text").map((b) => b.text).join("");

/**
 * 在已有 messages 会话历史基础上推进一轮用户发言（支持多轮状态机保留前序对话与已读文件记录）。
 */
export async function runTurnOnMessages({ ask, messages, user, readFile, maxSteps = 12 }) {
  messages.push({ role: "user", content: user });
  const filesRead = [];
  for (let step = 1; step <= maxSteps; step++) {
    const r = await ask(messages, { step, maxSteps });
    if (r.stop_reason !== "tool_use") {
      const finalText = textOf(r.content);
      messages.push({ role: "assistant", content: r.content?.length ? r.content : [{ type: "text", text: finalText }] });
      return {
        text: finalText,
        stop: r.stop_reason,
        refusal: r.stop_reason === "refusal" ? (r.stop_details && r.stop_details.category) || "未注明" : null,
        filesRead,
        steps: step,
      };
    }
    messages.push({ role: "assistant", content: r.content });
    const results = [];
    for (const b of r.content.filter((b) => b.type === "tool_use")) {
      const path = b.input && b.input.path;
      const got = b.name === "read_file" ? readFile(path) : { ok: false, error: `没有这个工具：${b.name}` };
      if (got.ok) filesRead.push(path);
      results.push(got.ok ? { type: "tool_result", tool_use_id: b.id, content: got.content } : { type: "tool_result", tool_use_id: b.id, content: got.error, is_error: true });
    }
    messages.push({ role: "user", content: results });
  }
  return { text: "", stop: "tool_loop", refusal: null, filesRead, steps: maxSteps };
}

// 单轮用例兼容包装
export async function runWithFiles({ ask, user, readFile, maxSteps = 8 }) {
  const messages = [];
  return runTurnOnMessages({ ask, messages, user, readFile, maxSteps });
}

// ---------- 路由评测 ----------

export const NONE = "none";

export function routingCandidates(skills, skillName, routeTo, scope = "side") {
  const self = skills.find((s) => s.name === skillName);
  if (!self) throw new Error(`没有这个技能：${skillName}`);
  if (scope === "all" || self.side === "tools") return skills;
  const set = skills.filter((s) => s.side === self.side);
  const extra = routeTo && !set.some((s) => s.name === routeTo) ? skills.find((s) => s.name === routeTo) : null;
  return extra ? [...set, extra].sort((a, b) => a.name.localeCompare(b.name)) : set;
}

export function scoreRouting(c, skillName, chosen) {
  if (c.expect.activate === true) return chosen === skillName ? "correct" : chosen === NONE ? "missed" : "lost";
  const want = c.expect.route_to == null ? NONE : c.expect.route_to;
  return chosen === want ? "correct" : chosen === skillName ? "stolen" : "other";
}

/**
 * 用例的 input / context 里是否点了本技能自己的名字（全名或去掉 xiaozhi- 前缀的短名）。
 * 这类是“续接用例”：文本已写明对话就在本技能里（如“刚才在 xiaozhi-xxx 定位到的结果，按契约导出”）。
 */
export const mentionsOwnSkill = (c, skillName) => {
  if (!skillName) return false;
  const short = String(skillName).replace(/^xiaozhi-/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])(xiaozhi-)?${short}(?![\\w-])`).test(`${c.input || ""}\n${c.context || ""}`);
};

/**
 * 进不进路由评测。传了 skillName 时，续接用例不进：
 * 名字留着等于把答案告诉路由模型；名字去掉又只剩“按契约导出 JSON”，没有任何话题可供判断该走哪个技能。
 * 它们考的是契约输出，照常留在单轮行为评测里。
 */
export const routable = (c, skillName) =>
  (c.kind === "trigger" || c.kind === "no-trigger") &&
  typeof c.expect.activate === "boolean" &&
  !mentionsOwnSkill(c, skillName);
