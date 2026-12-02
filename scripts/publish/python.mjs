#!/usr/bin/env node
// 用可用的 Python 解释器执行脚本，参数原样透传，退出码原样返回。
//
// 用法：node scripts/publish/python.mjs <脚本.py> [参数...]
//
// npm scripts 里统一经它调用 Python，避免 Windows 上 `python3` 命中微软商店占位符。
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { findPython, pythonMissingError } = await import("../lib/python.mjs");

const [script, ...rest] = process.argv.slice(2);
if (!script) {
  console.error("用法：node scripts/publish/python.mjs <脚本.py> [参数...]");
  process.exit(2);
}

const py = findPython();
if (!py) {
  console.error("python.mjs：" + pythonMissingError().message);
  process.exit(127);
}

const cwd = resolve(here, "..", "..");
const r = spawnSync(py.cmd, [...py.args, resolve(cwd, script), ...rest], {
  cwd,
  stdio: "inherit",
  windowsHide: true,
  shell: false,
});
if (r.error) {
  console.error("python.mjs：启动解释器失败：" + r.error.message);
  process.exit(1);
}
process.exit(r.status ?? 1);
