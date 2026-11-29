// M6 多模型统一评测网关（零外部依赖，原生兼容 DeepSeek / Qwen / Doubao / OpenAI-Compatible 与 Anthropic）
const GOOGLE_AGENT_UA =
  "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)";

export const PROVIDER_PRESETS = Object.freeze({
  anthropic: {
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1/messages",
    envKey: "ANTHROPIC_API_KEY",
    defaultModel: "claude-sonnet-4-5"
  },
  deepseek: {
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/chat/completions",
    envKey: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-chat"
  },
  qwen: {
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    envKey: "DASHSCOPE_API_KEY",
    defaultModel: "qwen-plus"
  },
  doubao: {
    protocol: "openai",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
    envKey: "ARK_API_KEY",
    defaultModel: "doubao-1-5-pro-32k-250115"
  },
  openai: {
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1/chat/completions",
    envKey: "OPENAI_API_KEY",
    defaultModel: "gpt-4.1-mini"
  }
});

export function resolveProviderConfig(providerName = "anthropic", overrides = {}) {
  const key = String(providerName || "anthropic").toLowerCase();
  const preset = PROVIDER_PRESETS[key];
  if (!preset) {
    throw new Error(`未知评测模型提供商 "${providerName}"，可选：${Object.keys(PROVIDER_PRESETS).join(", ")}`);
  }
  return {
    provider: key,
    protocol: overrides.protocol || preset.protocol,
    baseUrl: overrides.baseUrl || process.env.EVAL_BASE_URL || preset.baseUrl,
    apiKey: overrides.apiKey ?? process.env[preset.envKey] ?? "",
    model: overrides.model || process.env.EVAL_MODEL || preset.defaultModel
  };
}

/**
 * 将统一的 { system, messages, tools, maxTokens, temperature } 请求编码为目标协议的 HTTP 请求体
 */
export function buildProviderRequest(config, { system = "", messages = [], tools = [], maxTokens = 1024, temperature = 0 } = {}) {
  const headers = {
    "Content-Type": "application/json",
    "User-Agent": GOOGLE_AGENT_UA
  };

  if (config.protocol === "anthropic") {
    headers["x-api-key"] = config.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    const body = {
      model: config.model,
      max_tokens: maxTokens,
      temperature,
      ...(system ? { system } : {}),
      messages,
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description || "",
              input_schema: t.inputSchema || t.input_schema || { type: "object", properties: {} }
            }))
          }
        : {})
    };
    return { url: config.baseUrl, headers, body };
  }

  // OpenAI-compatible (DeepSeek / Qwen / Doubao / OpenAI)
  headers["Authorization"] = `Bearer ${config.apiKey}`;
  const oaMessages = [];
  if (system) oaMessages.push({ role: "system", content: system });
  for (const m of messages) {
    if (typeof m.content === "string") {
      oaMessages.push({ role: m.role, content: m.content });
    } else if (Array.isArray(m.content)) {
      const textParts = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      oaMessages.push({ role: m.role, content: textParts });
    }
  }
  const body = {
    model: config.model,
    max_tokens: maxTokens,
    temperature,
    messages: oaMessages,
    ...(tools.length
      ? {
          tools: tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description || "",
              parameters: t.inputSchema || t.input_schema || { type: "object", properties: {} }
            }
          }))
        }
      : {})
  };
  return { url: config.baseUrl, headers, body };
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
      stopReason: rawJson?.stop_reason || "end_turn",
      usage: rawJson?.usage || {}
    };
  }

  const choice = rawJson?.choices?.[0] || {};
  const msg = choice.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => {
    let parsedArgs = {};
    try {
      parsedArgs = typeof tc.function?.arguments === "string" ? JSON.parse(tc.function.arguments) : (tc.function?.arguments || {});
    } catch {
      parsedArgs = { _raw: tc.function?.arguments };
    }
    return { id: tc.id, name: tc.function?.name, args: parsedArgs };
  });
  return {
    text: msg.content || "",
    toolCalls,
    stopReason: choice.finish_reason || "stop",
    usage: rawJson?.usage || {}
  };
}

export async function invokeUnifiedLLM(providerName, payload, overrides = {}, fetchImpl = globalThis.fetch) {
  const cfg = resolveProviderConfig(providerName, overrides);
  if (!cfg.apiKey) {
    throw new Error(`缺少 ${cfg.provider} 的 API Key`);
  }
  const req = buildProviderRequest(cfg, payload);
  const res = await fetchImpl(req.url, {
    method: "POST",
    headers: req.headers,
    body: JSON.stringify(req.body)
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LLM HTTP ${res.status} (${cfg.provider}): ${errText.slice(0, 240)}`);
  }
  const data = await res.json();
  return parseProviderResponse(cfg, data);
}
