#!/usr/bin/env node
// packages/mcp-cloud-gateway/bin/start-gateway.mjs
// 生产级 Streamable HTTP 远程 MCP 托管网关启动器（支持环境变量注入租户令牌表与优雅退出）
import { readFileSync, existsSync } from "node:fs";
import { createMcpGatewayServer } from "../src/http-server.mjs";

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "0.0.0.0";

function loadInitialTokens() {
  const registry = new Map();
  if (process.env.XIAOZHI_TOKENS_JSON) {
    const parsed = JSON.parse(process.env.XIAOZHI_TOKENS_JSON);
    for (const [tok, ent] of Object.entries(parsed)) registry.set(tok, ent);
  } else if (process.env.XIAOZHI_TOKENS_FILE && existsSync(process.env.XIAOZHI_TOKENS_FILE)) {
    const parsed = JSON.parse(readFileSync(process.env.XIAOZHI_TOKENS_FILE, "utf-8"));
    for (const [tok, ent] of Object.entries(parsed)) registry.set(tok, ent);
  }
  return registry;
}

const server = createMcpGatewayServer({ tokenRegistry: loadInitialTokens() });

server.listen(port, host, () => {
  process.stdout.write(
    JSON.stringify({
      event: "mcp_gateway_listening",
      service: "@xiaozhi/mcp-cloud-gateway",
      version: "3.0.0",
      endpoint: `http://${host}:${port}/v1/mcp`,
      healthz: `http://${host}:${port}/healthz`,
    }) + "\n"
  );
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
