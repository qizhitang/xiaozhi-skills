// python.mjs 解释器定位回归测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { pythonCandidates, probePython, findPython, pythonMissingError } = await import("../lib/python.mjs");

test("PYTHON 环境变量排在候选列表第一位（存在的可执行文件与命令两种写法）", () => {
  const dir = mkdtempSync(join(tmpdir(), "py-cand-"));
  try {
    const fake = join(dir, process.platform === "win32" ? "python.exe" : "python3");
    writeFileSync(fake, "");
    const [a] = pythonCandidates({ env: { PYTHON: fake } });
    assert.deepEqual(a, [fake, []]);

    const [b] = pythonCandidates({ env: { PYTHON: "/opt/bin/python3 -I" } });
    assert.deepEqual(b, ["/opt/bin/python3", "-I"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PYTHON 为空字符串时跳过，不产生空命令候选", () => {
  const cands = pythonCandidates({ env: { PYTHON: "   " } });
  assert.equal(cands.some(([c]) => c === ""), false);
});

test("平台候选：Windows 多出 py -3，非 Windows 没有", () => {
  const hasPy = pythonCandidates({ env: {} }).some(([c, a]) => c === "py" && a.includes("-3"));
  assert.equal(hasPy, process.platform === "win32");
});

test("probePython：真实解释器能探出版本，不存在的命令返回 null", () => {
  const py = findPython();
  if (!py) {
    // 当前机器没有 Python：只验证失败路径
    assert.equal(probePython("definitely-not-a-python-xyz", []), null);
    return;
  }
  assert.match(py.version, /^\d+\.\d+$/);
  const hit = probePython(py.cmd, py.args);
  assert.equal(hit.version, py.version);
  assert.equal(probePython("definitely-not-a-python-xyz", []), null);
});

test("findPython：结果按进程缓存，同一引用", () => {
  const a = findPython();
  const b = findPython();
  assert.equal(a, b);
});

test("pythonMissingError：错误信息带 PYTHON 修复指引", () => {
  const msg = pythonMissingError().message;
  assert.match(msg, /PYTHON/);
  assert.match(msg, /python\.org/);
});
