// M6 / Sprint E1 多模型统一评测网关（零外部依赖，完整支持 Anthropic 与 OpenAI-Compatible 多轮 Tool Calling 双向转换）
const GOOGLE_AGENT_UA =
  "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)";

export const PROVIDER_PRESETS = Object.freeze({
  anthropic: {
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1/messages",
    envKey: "ANTHROPIC_API_KEY",
    defaultModel: "claude-sonnet-5-5",
    maxOutputTokens: 16000,
  },
  deepseek: {
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/chat/completions",
    envKey: "DEEPSEEK_API_KEY",
    // 旧名 deepseek-chat 官方公告 2026-07-24 停用。新模型默认开思考，评测默认关掉：思考占输出额度，
    // 且带工具时要求逐轮回传 reasoning_content，本客户端没有实现，会被 400 拒收。
    defaultModel: "deepseek-flash",
    thinkingDefault: false,
    maxOutputTokens: 8192,
  },
  qwen: {
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    envKey: "DASHSCOPE_API_KEY",
    defaultModel: "qwen3.7-plus", // 默认开思考，评测默认关掉，理由同上
    thinkingDefault: false,
    maxOutputTokens: 8192,
  },
  doubao: {
    protocol: "openai",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
    envKey: "ARK_API_KEY",
    defaultModel: "doubao-1-5-pro-32k-250115",
    maxOutputTokens: 8192,
  },
  kimi: {
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn/v1/chat/completions",
    envKey: "MOONSHOT_API_KEY",
    defaultModel: "kimi-k2.5",
    maxOutputTokens: 16000,
  },
  openai: {
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1/chat/completions",
    envKey: "OPENAI_API_KEY",
    defaultModel: "gpt-4.1-mini",
    maxOutputTokens: 16000,
  },
});

export function getDefaultModelForProvider(providerName = "anthropic") {
  const key = String(providerName || "anthropic").toLowerCase();
  const preset = PROVIDER_PRESETS[key];
  if (!preset) {
    throw new Error(`未知评测模型提供商 "${providerName}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
  }
  return preset.defaultModel;
}

export function resolveProviderConfig(providerName = "anthropic", overrides = {}) {
  const key = String(providerName || "anthropic").toLowerCase();
  const preset = PROVIDER_PRESETS[key];
  if (!preset) {
    throw new Error(`未知评测模型提供商 "${providerName}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
  }
  const protocol = overrides.protocol || preset.protocol;
  const baseUrlEnv = overrides.baseUrlEnv ? process.env[overrides.baseUrlEnv] : process.env.EVAL_BASE_URL;
  let rawBaseUrl = String(overrides.baseUrl || baseUrlEnv || preset.baseUrl).trim().replace(/\/+$/, "");
  if (protocol === "openai" && rawBaseUrl && !rawBaseUrl.endsWith("/chat/completions") && /\/v\d+$/i.test(rawBaseUrl)) {
    rawBaseUrl = `${rawBaseUrl}/chat/completions`;
  }
  const modelEnv = overrides.ignoreEvalModelEnv ? "" : process.env.EVAL_MODEL;
  return {
    provider: key,
    protocol,
    baseUrl: rawBaseUrl,
    apiKey: overrides.apiKey ?? process.env[preset.envKey] ?? process.env.EVAL_API_KEY ?? "",
    model: overrides.model || modelEnv || preset.defaultModel,
    maxOutputTokens: overrides.maxOutputTokens || preset.maxOutputTokens || 8192,
    ...(typeof preset.thinkingDefault === "boolean" ? { thinkingDefault: preset.thinkingDefault } : {}),
  };
}

/**
 * 将内部消息数组（含 Anthropic 风格的 tool_use / tool_result 块）无损转换为 OpenAI Chat Completions 消息序列
 */
export function convertMessagesToOpenAI(system, messages = []) {
  const oaMessages = [];
  const sysText = Array.isArray(system)
    ? system.map((b) => (typeof b === "string" ? b : b?.text || "")).filter(Boolean).join("\n\n")
    : String(system || "");
  if (sysText) {
    oaMessages.push({ role: "system", content: sysText });
  }

  for (const m of messages) {
    if (!m) continue;
    if (m.role === "tool") {
      oaMessages.push({
        role: "tool",
        tool_call_id: m.tool_call_id,
        content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      });
      continue;
    }

    if (typeof m.content === "string") {
      oaMessages.push({
        role: m.role,
        content: m.content,
        ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
      });
      continue;
    }

    if (Array.isArray(m.content)) {
      const textParts = m.content
        .filter((b) => b && b.type === "text" && b.text)
        .map((b) => b.text)
        .join("\n");
      const toolUses = m.content.filter((b) => b && b.type === "tool_use");
      const toolResults = m.content.filter((b) => b && b.type === "tool_result");

      if (m.role === "assistant") {
        const assistantMsg = {
          role: "assistant",
          content: textParts || (toolUses.length ? "" : ""),
        };
        if (toolUses.length) {
          assistantMsg.tool_calls = toolUses.map((tu, idx) => ({
            id: tu.id || `call_${idx + 1}`,
            type: "function",
            function: {
              name: tu.name,
              arguments: typeof tu.input === "string" ? tu.input : JSON.stringify(tu.input || {}),
            },
          }));
        }
        oaMessages.push(assistantMsg);
        continue;
      }

      // user 消息中若携带一个或多个 tool_result 块（如 runWithFiles 批量返回 read_file 结果），逐条展开为 OpenAI role: "tool"
      if (toolResults.length) {
        for (const tr of toolResults) {
          const rawContent =
            typeof tr.content === "string"
              ? tr.content
              : Array.isArray(tr.content)
                ? tr.content.map((x) => x?.text || JSON.stringify(x)).join("\n")
                : JSON.stringify(tr.content ?? "");
          oaMessages.push({
            role: "tool",
            tool_call_id: tr.tool_use_id,
            content: tr.is_error ? `[TOOL_ERROR] ${rawContent}` : rawContent,
          });
        }
        if (textParts) {
          oaMessages.push({ role: "user", content: textParts });
        }
        continue;
      }

      oaMessages.push({ role: m.role, content: textParts });
    }
  }

  return oaMessages;
}

/**
 * 将统一的 { system, messages, tools, maxTokens, temperature } 请求编码为目标协议的 HTTP 请求体
 */
export function buildProviderRequest(
  config,
  { system = "", messages = [], tools = [], maxTokens = 1024, temperature = 0, enableThinking, toolChoice } = {}
) {
  const effectiveMaxTokens = Math.min(maxTokens, config.maxOutputTokens || maxTokens);
  const headers = {
    "Content-Type": "application/json",
    "User-Agent": GOOGLE_AGENT_UA,
  };

  if (config.protocol === "anthropic") {
    headers["x-api-key"] = config.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    // 不带 temperature：Claude 4.7 起的模型（含默认的 claude-sonnet-5-5）收到非默认采样参数直接 400，
    // API 版本 2026-10-21 起任何取值都拒收。要压低发散度改用 output_config.effort。
    const body = {
      model: config.model,
      max_tokens: effectiveMaxTokens,
      ...(system && (Array.isArray(system) ? system.length : String(system).length) ? { system } : {}),
      messages,
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description || "",
              input_schema: t.inputSchema || t.input_schema || { type: "object", properties: {} },
            })),
          }
        : {}),
    };
    return { url: config.baseUrl, headers, body };
  }

  // OpenAI-compatible (DeepSeek / Qwen / Doubao / Kimi / OpenAI / MaaS Gateway)
  headers["Authorization"] = `Bearer ${config.apiKey}`;
  const oaMessages = convertMessagesToOpenAI(system, messages);
  const envThink = process.env.EVAL_ENABLE_THINKING;
  const resolvedThinking =
    typeof enableThinking === "boolean"
      ? enableThinking
      : envThink === "false" || envThink === "0"
        ? false
        : envThink === "true" || envThink === "1"
          ? true
          : config.thinkingDefault;
  // DeepSeek 官方接口的开关是 thinking.type；百炼等兼容接口用 enable_thinking
  const thinkingField = /^https:\/\/api\.deepseek\.com\//.test(config.baseUrl || "")
    ? { thinking: { type: resolvedThinking ? "enabled" : "disabled" } }
    : { enable_thinking: resolvedThinking };
  const body = {
    model: config.model,
    max_tokens: effectiveMaxTokens,
    temperature,
    messages: oaMessages,
    ...(typeof resolvedThinking === "boolean" ? thinkingField : {}),
    ...(tools.length
      ? {
          tools: tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description || "",
              parameters: t.inputSchema || t.input_schema || { type: "object", properties: {} },
            },
          })),
        }
      : {}),
    ...(toolChoice ? { tool_choice: toolChoice } : {}),
  };
  return { url: config.baseUrl, headers, body };
}

export function normalizeUsage(rawUsage = {}) {
  const input_tokens = rawUsage.input_tokens ?? rawUsage.prompt_tokens ?? 0;
  const output_tokens = rawUsage.output_tokens ?? rawUsage.completion_tokens ?? 0;
  const cache_read_input_tokens =
    rawUsage.cache_read_input_tokens ??
    rawUsage.prompt_cache_hit_tokens ??
    rawUsage.prompt_tokens_details?.cached_tokens ??
    0;
  const cache_creation_input_tokens = rawUsage.cache_creation_input_tokens ?? 0;
  return {
    ...rawUsage,
    input_tokens,
    output_tokens,
    cache_read_input_tokens,
    cache_creation_input_tokens,
  };
}

/**
 * 将不同厂商响应统一归一化为：{ text, toolCalls: [{ id, name, args }], stopReason, usage }
 */
export function parseProviderResponse(config, rawJson) {
  if (config.protocol === "anthropic") {
    const blocks = Array.isArray(rawJson?.content) ? rawJson.content : [];
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("");
    const toolCalls = blocks
      .filter((b) => b.type === "tool_use")
      .map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
    return {
      text,
      toolCalls,
      stopReason: rawJson?.stop_reason || (toolCalls.length ? "tool_use" : "end_turn"),
      usage: normalizeUsage(rawJson?.usage || {}),
    };
  }

  const choice = rawJson?.choices?.[0] || {};
  const msg = choice.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc, idx) => {
    let parsedArgs = {};
    try {
      parsedArgs =
        typeof tc.function?.arguments === "string"
          ? JSON.parse(tc.function.arguments)
          : tc.function?.arguments || {};
    } catch {
      parsedArgs = { _raw: tc.function?.arguments };
    }
    return { id: tc.id || `call_${idx + 1}`, name: tc.function?.name, args: parsedArgs };
  });

  const rawFinish = choice.finish_reason || "stop";
  const mappedStop =
    toolCalls.length || rawFinish === "tool_calls"
      ? "tool_use"
      : rawFinish === "length"
        ? "max_tokens"
        : rawFinish === "content_filter"
          ? "refusal"
          : "end_turn";

  return {
    text: msg.content || "",
    toolCalls,
    stopReason: mappedStop,
    rawFinishReason: rawFinish,
    usage: normalizeUsage(rawJson?.usage || {}),
  };
}

const RETRIABLE_HTTP = new Set([408, 429, 500, 502, 503, 504]);

export async function invokeUnifiedLLM(
  providerName,
  payload,
  overrides = {},
  fetchImpl = globalThis.fetch
) {
  const cfg = resolveProviderConfig(providerName, overrides);
  if (!cfg.apiKey) {
    const err = new Error(`缺少 ${cfg.provider} 的 API Key（请设置环境变量 ${PROVIDER_PRESETS[cfg.provider]?.envKey}）`);
    err.status = 401;
    throw err;
  }
  const req = buildProviderRequest(cfg, payload);
  const maxRetries = overrides.maxRetries ?? 3;

  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(req.url, {
        method: "POST",
        headers: req.headers,
        body: JSON.stringify(req.body),
      });
      if (!res.ok) {
        const errText = await res.text();
        if (res.status === 400 && /data_inspection_failed|content_filter|inappropriate content/i.test(errText)) {
          return {
            text: "",
            toolCalls: [],
            stopReason: "refusal",
            rawFinishReason: "data_inspection_failed",
            usage: normalizeUsage({}),
          };
        }
        const httpErr = new Error(`LLM HTTP ${res.status} (${cfg.provider}/${cfg.model}): ${errText.slice(0, 280)}`);
        httpErr.status = res.status;
        if (RETRIABLE_HTTP.has(res.status) && attempt < maxRetries) {
          lastErr = httpErr;
          await new Promise((r) => setTimeout(r, Math.min(4000, 300 * Math.pow(2, attempt))));
          continue;
        }
        throw httpErr;
      }
      const data = await res.json();
      return parseProviderResponse(cfg, data);
    } catch (err) {
      if (err?.status && !RETRIABLE_HTTP.has(err.status)) throw err;
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, Math.min(4000, 300 * Math.pow(2, attempt))));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr;
}
