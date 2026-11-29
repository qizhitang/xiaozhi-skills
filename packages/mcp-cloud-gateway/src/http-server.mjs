// packages/mcp-cloud-gateway/src/http-server.mjs
// Streamable HTTP 远程 MCP 托管网关（POST /v1/mcp JSON-RPC 2.0 + Bearer 租户订阅鉴权中间件）
import { createServer } from "node:http";
import { MCP_TOOLS, dispatchToolCall } from "../../edu-kernel/src/mcp-server.mjs";
import { loadRegionSlot } from "../../pack-loader/src/slot-loader.mjs";
import { evaluateTenantToolAccess } from "./entitlement-gate.mjs";

export function createMcpGatewayServer({ tokenRegistry = new Map() } = {}) {
  function resolveEntitlement(authHeader) {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return null; // 未登录或开源社区匿名模式
    }
    const token = authHeader.slice("Bearer ".length).trim();
    return tokenRegistry.get(token) || null;
  }

  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    if (req.method === "GET" && req.url === "/healthz") {
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true, service: "@xiaozhi/mcp-cloud-gateway", protocol: "MCP-JSONRPC-2.0" }));
      return;
    }

    if (req.method !== "POST" || req.url !== "/v1/mcp") {
      res.writeHead(404);
      res.end(JSON.stringify({ error: "Not Found. Use POST /v1/mcp" }));
      return;
    }

    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) req.destroy();
    });

    req.on("end", () => {
      let rpc;
      try {
        rpc = JSON.parse(raw);
      } catch {
        res.writeHead(400);
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
        return;
      }

      const { id = null, method, params = {} } = rpc;
      const entitlement = resolveEntitlement(req.headers.authorization);

      if (method === "initialize") {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-03-26",
              serverInfo: { name: "xiaozhi-mcp-cloud-gateway", version: "3.0.0" },
              capabilities: { tools: {} },
            },
          })
        );
        return;
      }

      if (method === "tools/list") {
        res.writeHead(200);
        res.end(JSON.stringify({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } }));
        return;
      }

      if (method === "tools/call") {
        const toolName = params.name;
        const args = params.arguments || {};
        const gate = evaluateTenantToolAccess(entitlement, toolName);
        if (!gate.ok) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id,
              result: {
                isError: false,
                content: [{ type: "text", text: JSON.stringify(gate) }],
              },
            })
          );
          return;
        }

        const out =
          toolName === "region_slot_query"
            ? loadRegionSlot({ ...args, entitlement })
            : dispatchToolCall(toolName, { ...args, entitlement });

        res.writeHead(200);
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              isError: !out.ok && out.code !== 7,
              content: [{ type: "text", text: JSON.stringify(out) }],
            },
          })
        );
        return;
      }

      res.writeHead(400);
      res.end(
        JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } })
      );
    });
  });

  return server;
}
