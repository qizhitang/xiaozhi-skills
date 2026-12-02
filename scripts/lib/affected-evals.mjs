// Sprint E1：基于 Git 差异与 route_to 反向邻居图的增量评测目标解析器
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findPython } from "./python.mjs";

/**
 * 解析自 baseRef 以来受影响的技能列表：
 * - directSkills: SKILL.md / references / shared 实质变化，或 evals/<skill>.json 被修改的技能
 * - neighborSkills: 当 includeNeighbors=true（如路由评测）时，把与 directSkills 存在 route_to 双向引用的易混淆邻居一并纳入
 */
export function resolveAffectedEvalSkills(repoRoot, { baseRef = "HEAD~1", includeNeighbors = false } = {}) {
  const direct = new Set();

  // 1. 调用 changed.py 获取随包内容发生实质哈希变化的技能
  try {
    const py = findPython();
    if (!py) throw new Error("no python");
    const out = execFileSync(py.cmd, [...py.args, "scripts/publish/changed.py", "--since", baseRef, "--json"], {
      cwd: repoRoot,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const parsed = JSON.parse(out);
    for (const s of parsed.affected || parsed.skills || (Array.isArray(parsed) ? parsed : [])) {
      if (typeof s === "string") direct.add(s);
      else if (s?.skill) direct.add(s.skill);
    }
  } catch {
    // 回退至直接读取 git diff
  }

  // 2. 补充检查 evals/<skill>.json 自身的改动与直接改动的技能目录
  try {
    const diffLines = execFileSync("git", ["diff", "--name-only", baseRef], {
      cwd: repoRoot,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split(/\r?\n/)
      .filter(Boolean);

    for (const rel of diffLines) {
      const norm = rel.replace(/\\/g, "/");
      const evalMatch = norm.match(/^evals\/(xiaozhi-[a-z0-9-]+)\.json$/);
      if (evalMatch) {
        direct.add(evalMatch[1]);
        continue;
      }
      const skillMatch = norm.match(/^(?:student|teacher|tools)\/(?:[^/]+\/)?(xiaozhi-[a-z0-9-]+)\//);
      if (skillMatch) {
        direct.add(skillMatch[1]);
      }
    }
  } catch {
    // 无 git 历史时跳过
  }

  const neighbors = new Set();
  if (includeNeighbors && direct.size > 0) {
    const evalsDir = join(repoRoot, "evals");
    if (existsSync(evalsDir)) {
      for (const f of readdirSync(evalsDir).filter((x) => x.endsWith(".json") && x !== "eval-case.schema.json")) {
        const data = JSON.parse(readFileSync(join(evalsDir, f), "utf-8"));
        const owner = data.skill;
        for (const c of data.cases || []) {
          const rt = c?.expect?.route_to;
          if (!rt) continue;
          if (direct.has(owner) && !direct.has(rt)) neighbors.add(rt);
          if (direct.has(rt) && !direct.has(owner)) neighbors.add(owner);
        }
      }
    }
  }

  const targetSkills = [...new Set([...direct, ...neighbors])].sort();
  return {
    baseRef,
    directSkills: [...direct].sort(),
    neighborSkills: [...neighbors].sort(),
    targetSkills,
  };
}
