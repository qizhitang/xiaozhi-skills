#!/usr/bin/env python3
"""列出自某个提交以来，随包内容发生实质变化的技能（支持版本无关 SHA-256 哈希去重）。

用法：
  python changed.py --since <提交>            # 列出受影响技能详情
  python changed.py --since <提交> --names    # 只打印逗号分隔的技能名，可直接接 --only
  python changed.py --since <提交> --files    # 连同每个技能改了哪些文件
  python changed.py --since <提交> --json     # 输出机器可读 JSON（供 bump_version.py --affected 调用）
"""
import hashlib, json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import REPO, skill_dirs, version  # noqa: E402

PLACEHOLDER = "{{VERSION}}"
SIDES = ("student", "teacher", "tools")
SEMVER_LINE_RE = re.compile(
    rb'("(?:protocolVersion|schemaVersion)":\s*"|^\s*version:\s*|schemaVersion:\s*")\d+\.\d+\.\d+',
    re.M,
)


def git(*args, check=True):
    r = subprocess.run(["git", "-C", REPO, *args], capture_output=True)
    if check and r.returncode != 0:
        sys.exit(f"git {' '.join(args)} 失败：{r.stderr.decode('utf-8', 'replace').strip()}")
    return r


def normalized_digest(data: bytes, ver: str) -> str:
    """将行尾统一为 LF，剥离纯版本号差异后计算 SHA-256 内容摘要。"""
    cleaned = data.replace(b"\r\n", b"\n").replace(ver.encode(), PLACEHOLDER.encode())
    cleaned = SEMVER_LINE_RE.sub(rb"\g<1>" + PLACEHOLDER.encode(), cleaned)
    return hashlib.sha256(cleaned).hexdigest()


def old_version(ref):
    return json.loads(git("show", f"{ref}:package.json").stdout.decode("utf-8"))["version"]


def at_ref(ref, path):
    r = git("show", f"{ref}:{path}", check=False)
    return r.stdout if r.returncode == 0 else None


def in_worktree(path):
    p = os.path.join(REPO, path)
    if not os.path.isfile(p):
        return None
    with open(p, "rb") as f:
        return f.read()


def touched_paths(ref):
    diff = git("diff", "--name-only", "-z", ref, "--", *SIDES).stdout
    new = git("ls-files", "--others", "--exclude-standard", "-z", "--", *SIDES).stdout
    return sorted({p for p in (diff + new).decode("utf-8").split("\0") if p})


def changed_skills(ref):
    """返回 ({技能名: [(路径, 状态)]}, 已不在仓库的路径)。"""
    cur, old = version(), old_version(ref)
    owners = sorted(
        ((os.path.relpath(d, REPO).replace(os.sep, "/") + "/", n) for n, d in skill_dirs().items()),
        key=lambda x: -len(x[0]),
    )
    changed, orphans = {}, []
    for path in touched_paths(ref):
        before, after = at_ref(ref, path), in_worktree(path)
        if before is not None and after is not None:
            if normalized_digest(before, old) == normalized_digest(after, cur):
                continue
        name = next((n for prefix, n in owners if path.startswith(prefix)), None)
        if name is None:
            if before is not None and after is None:
                orphans.append(path)
            continue
        status = "新增" if before is None else "删除" if after is None else "修改"
        changed.setdefault(name, []).append((path, status))
    return changed, orphans


def compute_affected_skills(base_ref: str) -> list[str]:
    """供增量发布与按需升版调用的标准 API：仅返回随包内容哈希实质变化的技能名有序列表。"""
    changed, _ = changed_skills(base_ref)
    return sorted(changed.keys())


def main():
    if "--since" not in sys.argv or sys.argv.index("--since") + 1 >= len(sys.argv):
        sys.exit(__doc__.strip())
    ref = sys.argv[sys.argv.index("--since") + 1]
    git("rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
    changed, orphans = changed_skills(ref)
    names = sorted(changed)
    if "--json" in sys.argv:
        print(json.dumps({"baseRef": ref, "affectedCount": len(names), "affectedSkills": names, "orphans": orphans}, ensure_ascii=False, indent=2))
        return
    if "--names" in sys.argv:
        print(",".join(names))
        return
    total = len(skill_dirs())
    print(f"自 {ref}（v{old_version(ref)}）以来，随包内容变了的技能：{len(names)} / {total}（当前 v{version()}）")
    for n in names:
        files = changed[n]
        own = [f for f in files if "/shared/" not in f[0]]
        print(f"  {n}：{len(files)} 个文件（自己的 {len(own)}，shared/ 副本 {len(files) - len(own)}）")
        if "--files" in sys.argv:
            for path, status in files:
                print(f"      {status}  {path}")
    if orphans:
        print(f"\n已不在仓库的技能文件 {len(orphans)} 个：")
        for p in orphans[:10]:
            print(f"  {p}")
    if not names:
        print("  （没有；只有版本号不同的包不用重发）")


if __name__ == "__main__":
    main()
