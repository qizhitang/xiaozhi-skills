// 跨平台的 Python 解释器定位器。
//
// 背景：Windows 上 `python3` 常常指向微软商店的占位符（执行后只打印
// "Python was not found..." 并以非 0 退出），而真正的解释器可能叫 `python`、
// 要经 `py -3` 启动器、或随宿主（如 WorkBuddy 自带 runtime）一起安装。
// 这里按顺序探测候选命令，用 `--version` 级别的轻量探针确认能真正执行，
// 再把结果缓存起来供同进程内后续调用复用。
//
// 优先级（可被环境变量 PYTHON 覆盖，指向可执行文件或命令均可）：
//   1. $PYTHON
//   2. python3 / python（按平台决定先后）
//   3. py -3（仅 Windows）
//   4. 宿主自带的 runtime（~/.workbuddy/binaries/python/versions/<ver>/python[.exe]）
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const WIN32 = process.platform === "win32";
const PROBE = "import sys; print(sys.version_info[:2])";
const PROBE_OK = /^\((\d+), (\d+)\)/;

let cached = null;

/** 返回候选 [命令, 前置参数] 列表，按优先级排列；不做可用性判断。 */
export function pythonCandidates({ env = process.env } = {}) {
  const out = [];
  const exe = WIN32 ? ".exe" : "";

  if (env.PYTHON && env.PYTHON.trim()) {
    const p = env.PYTHON.trim();
    if (existsSync(p)) out.push([p, []]);
    else out.push(p.split(/[ ;]+/).filter(Boolean));
  }

  if (WIN32) {
    out.push(["python", []], ["python3", []], ["py", ["-3"]]);
  } else {
    out.push(["python3", []], ["python", []]);
  }

  // 宿主自带 runtime：取版本号最大的目录（忽略 "current" 这类链接目录，避免重复）
  const bundled = join(homedir(), ".workbuddy", "binaries", "python", "versions");
  if (existsSync(bundled)) {
    const versions = readdirSync(bundled)
      .filter((d) => /^\d+\.\d+\.\d+$/.test(d))
      .sort((a, b) => compareVersions(b, a));
    for (const v of versions) {
      const p = join(bundled, v, "python" + exe);
      if (existsSync(p)) out.push([p, []]);
    }
  }

  return out;
}

function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** 探测某个候选是否真正可执行：能跑通探针且输出形如 "(3, 13)"。 */
export function probePython(cmd, args = [], { cwd } = {}) {
  try {
    const r = spawnSync(cmd, [...args, "-c", PROBE], {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
      windowsHide: true,
      shell: false,
    });
    if (r.error || r.status !== 0) return null;
    const m = PROBE_OK.exec(String(r.stdout || "").trim());
    if (!m) return null;
    return { cmd, args, version: `${m[1]}.${m[2]}` };
  } catch {
    return null;
  }
}

/**
 * 找到第一个可用的解释器，返回 { cmd, args, version }；找不到返回 null。
 * 结果按进程缓存。
 */
export function findPython(opts = {}) {
  if (cached && !opts.noCache) return cached;
  for (const [cmd, args] of pythonCandidates(opts)) {
    const hit = probePython(cmd, args, opts);
    if (hit) {
      cached = hit;
      return hit;
    }
  }
  return null;
}

/** 找不到时抛出的错误：带可操作的修复指引。 */
export function pythonMissingError() {
  const tried = pythonCandidates()
    .map(([c, a]) => [c, ...a].join(" "))
    .join(", ");
  return new Error(
    [
      "没有找到可用的 Python 解释器（以下候选都跑不起来：" + tried + "）。",
      "修复方式（任选其一）：",
      "  1. 安装 Python 3（https://www.python.org/downloads/），安装时勾选 Add to PATH；",
      "  2. 设置环境变量 PYTHON 指向已有的 python 可执行文件，例如：",
      WIN32 ? '     set PYTHON=C:\\Path\\to\\python.exe' : "     export PYTHON=/path/to/python3",
      "  3. Windows 上如果只弹出微软商店，可在“设置 > 应用 > 高级应用设置 > 应用执行别名”里关掉 python.exe / python3.exe 的别名。",
    ].join("\n"),
  );
}
