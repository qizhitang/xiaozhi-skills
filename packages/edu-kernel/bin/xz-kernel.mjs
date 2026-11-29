#!/usr/bin/env node
// packages/edu-kernel/bin/xz-kernel.mjs
// 用法：
//   xz-kernel mcp-stdio
//   xz-kernel call <tool_name> '<json_args>'

import { dispatchToolCall, startMcpStdioServer } from "../src/mcp-server.mjs";

const [, , mode, toolName, rawJson] = process.argv;

if (mode === "mcp-stdio") {
  startMcpStdioServer();
} else if (mode === "call" && toolName) {
  const args = rawJson ? JSON.parse(rawJson) : {};
  const result = dispatchToolCall(toolName, args);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exit(result.ok ? 0 : result.code || 2);
} else {
  process.stderr.write("用法: xz-kernel mcp-stdio | xz-kernel call <tool_name> '<json_args>'\n");
  process.exit(2);
}
