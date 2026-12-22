#!/usr/bin/env python3
"""把仓库版本号从 OLD 改成 NEW（D1：任何已发布内容的改动都要升版本）。

用法：
    python scripts/publish/bump_version.py <旧版本> <新版本>     # 例：1.2.3 1.2.4

改哪些：package.json / package-lock.json、各 SKILL.md 的 metadata.version 与示例里的 protocolVersion、
schemas/examples 与 references 里的 protocolVersion / schemaVersion、两个主 schema 的版本枚举与说明、
学习DNA 自带 validate.js 的夹具、README 与 docs 的“当前版本”。
不改：docs/changelog.md（历史）、shared/ 副本与 docs/skills-index.md（分别由 sync-shared / gen-docs 重生成）。
跑完记得：node scripts/sync-shared.mjs && npm run docs:gen && npm run check
"""
import os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import REPO  # noqa: E402




def bump_semver(ver: str, level: str = "patch") -> str:
    major, minor, patch = (int(x) for x in ver.split("."))
    if level == "major":
        return f"{major + 1}.0.0"
    if level == "minor":
        return f"{major}.{minor + 1}.0"
    return f"{major}.{minor}.{patch + 1}"


def set_suite_version(suite_id: str, ver: str) -> None:
    """给 facades/suites.manifest.json 里的套件写显式 version（紧跟 suiteId 一行），保持其余排版与行尾不变。"""
    p = os.path.join(REPO, "facades", "suites.manifest.json")
    raw = open(p, encoding="utf-8", newline="").read()
    pat = re.compile(rf'(^[ \t]*)("suiteId": "{re.escape(suite_id)}",)(\r?\n)(?:[ \t]*"version": "[^"]*",\r?\n)?', re.M)
    new, n = pat.subn(lambda m: f'{m.group(1)}{m.group(2)}{m.group(3)}{m.group(1)}"version": "{ver}",{m.group(3)}', raw)
    if n != 1:
        sys.exit(f"facades/suites.manifest.json 里找不到套件 {suite_id}")
    open(p, "w", encoding="utf-8", newline="").write(new)


def bump_affected_only(argv: list[str]) -> None:
    """v3.0 独立技能 SemVer 按需升版模式：python bump_version.py --affected --since <ref> [--level patch|minor] [--dry-run]"""
    from _common import skill_dirs
    from changed import compute_affected_skills

    if "--since" not in argv or argv.index("--since") + 1 >= len(argv):
        sys.exit("用法：python scripts/publish/bump_version.py --affected --since <base_ref> [--level patch|minor] [--dry-run]")
    base_ref = argv[argv.index("--since") + 1]
    level = argv[argv.index("--level") + 1] if "--level" in argv and argv.index("--level") + 1 < len(argv) else "patch"
    dry_run = "--dry-run" in argv

    proto = open(os.path.join(REPO, "PROTOCOL_VERSION"), encoding="utf-8").read().strip() if os.path.exists(os.path.join(REPO, "PROTOCOL_VERSION")) else "2.12"
    affected = compute_affected_skills(base_ref)
    sdirs = skill_dirs()
    bumped, bumped_suites = [], []

    for name in affected:
        sk_file = os.path.join(sdirs[name], "SKILL.md")
        raw = open(sk_file, encoding="utf-8", newline="").read()
        m = re.search(r"^([ \t]*version:[ \t]*)(\d+\.\d+\.\d+)[ \t]*(?=\r?$)", raw, re.M)  # 不吞掉 CRLF 的 \r
        if not m:
            continue
        old_v = m.group(2)
        new_v = bump_semver(old_v, level)
        updated = raw[:m.start()] + f"{m.group(1)}{new_v}" + raw[m.end():]
        if "protocol_compat:" not in updated:
            updated = updated.replace(f"{m.group(1)}{new_v}", f'{m.group(1)}{new_v}\n  protocol_compat: "^{proto}"', 1)
        if not dry_run:
            open(sk_file, "w", encoding="utf-8", newline="").write(updated)
        bumped.append({"skill": name, "from": old_v, "to": new_v})

    from _common import skill_versions, stale_suites

    new_vers = {**skill_versions(), **{b["skill"]: b["to"] for b in bumped}}
    for sid, was, _ in stale_suites(base_ref, affected, new_vers):
        to = bump_semver(was, level)
        if not dry_run:
            set_suite_version(sid, to)
        bumped_suites.append((sid, was, to))

    mode_tag = "[DRY-RUN] " if dry_run else ""
    print(f"{mode_tag}按需独立升版完成（基准 {base_ref}，级别 {level}）：仅升版 {len(bumped)} / {len(sdirs)} 个受影响技能")
    for item in bumped:
        print(f"  - {item['skill']}: {item['from']} -> {item['to']}")
    for sid, was, to in bumped_suites:
        print(f"  - {sid}: {was} -> {to}（子技能的新版本没超过它，写入清单的显式 version）")


def main():
    if '--affected' in sys.argv:
        bump_affected_only(sys.argv[1:])
        return
    if len(sys.argv) != 3 or not all(re.fullmatch(r"\d+\.\d+\.\d+", a) for a in sys.argv[1:]):
        sys.exit(__doc__)
    old, new = sys.argv[1], sys.argv[2]
    os.chdir(REPO)
    changed = []

    def sub(p, pairs):
        try:
            t = open(p, encoding="utf-8", newline="").read()
        except FileNotFoundError:
            return
        o = t
        for a, b in pairs:
            t = t.replace(a, b)
        if t != o:
            open(p, "w", encoding="utf-8", newline="").write(t)
            changed.append(p)

    sub("package.json", [(f'"version": "{old}"', f'"version": "{new}"')])
    # 锁文件里每个依赖也有 "version"：只改根包的两处（顶层与 packages[""]，都在第一个 node_modules/ 条目之前），
    # 依赖恰好与仓库同版本号时不能跟着改
    try:
        t = open("package-lock.json", encoding="utf-8", newline="").read()
    except FileNotFoundError:
        t = None
    if t is not None:
        i = t.find('"node_modules/')
        head, tail = (t, "") if i < 0 else (t[:i], t[i:])
        nhead = head.replace(f'"version": "{old}"', f'"version": "{new}"')
        if nhead != head:
            open("package-lock.json", "w", encoding="utf-8", newline="").write(nhead + tail)
            changed.append("package-lock.json")
    for root, ds, fs in os.walk("."):
        # 点开头的目录一律跳过：.claude/worktrees 下是其他会话的独立工作区，不能一起改
        ds[:] = [d for d in ds if d not in ("node_modules", "__pycache__", "docs", "shared") and not d.startswith(".")]
        if "/shared" in root.replace(os.sep, "/"):
            continue
        for f in fs:
            p = os.path.join(root, f).replace(os.sep, "/")
            if f == "SKILL.md":
                sub(p, [(f"  version: {old}", f"  version: {new}"), (f'"protocolVersion": "{old}"', f'"protocolVersion": "{new}"')])
            elif f.endswith(".example.json") or (f.endswith(".md") and "/references/" in p):
                sub(p, [(f'"protocolVersion": "{old}"', f'"protocolVersion": "{new}"'), (f'"schemaVersion": "{old}"', f'"schemaVersion": "{new}"')])
            elif f == "validate.js":
                sub(p, [(f'schemaVersion: "{old}"', f'schemaVersion: "{new}"')])
    for p in ["student/general/xiaozhi-skill-coordinator/schemas/handover-protocol.schema.json",
              "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json"]:
        sub(p, [(f"（当前 {old}）", f"（当前 {new}）"), (f'"{old}"', f'"{new}"')])
    # README 与 docs 只改“当前版本”这几个固定写法；“第一批随 v2.2.0 发布”这类历史记录不能跟着升
    cur = re.escape(f"v{old}")
    for p in ["README.md", "docs/architecture.md", "docs/installation-guide.md", "docs/changelog.md"]:
        try:
            t = open(p, encoding="utf-8", newline="").read()
        except FileNotFoundError:
            continue
        o = t
        t = re.sub(rf"(当前版本[：:]?\s*\**){cur}(?![\d.])", rf"\g<1>v{new}", t)   # 当前版本：**vX** / 当前版本 vX。
        t = t.replace(f"（v{old} 现状）", f"（v{new} 现状）").replace(f"| 版本 | v{old} |", f"| 版本 | v{new} |")
        if t != o:
            open(p, "w", encoding="utf-8", newline="").write(t)
            changed.append(p)

    print(f"{old} → {new}：改动 {len(changed)} 个文件")
    left = []
    for root, ds, fs in os.walk("."):
        ds[:] = [d for d in ds if d not in ("node_modules", "__pycache__") and not d.startswith(".")]
        for f in fs:
            p = os.path.join(root, f).replace(os.sep, "/")
            if not f.endswith((".md", ".json", ".mjs", ".js", ".py")) or "/shared/" in p or p.endswith(("docs/changelog.md", "docs/skills-index.md")):
                continue
            try:
                n = open(p, encoding="utf-8").read().count(old)
            except Exception:
                continue
            if n:
                left.append(f"  {n} {p}")
    if left:
        print(f"仍含 {old} 的文件（请人工确认是不是历史记录）：")
        print("\n".join(left))
    else:
        print(f"仓库里已没有 {old}（changelog / 副本 / skills-index 除外）")


if __name__ == "__main__":
    main()
