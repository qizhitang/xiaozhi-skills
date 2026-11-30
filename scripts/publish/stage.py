#!/usr/bin/env python3
"""把仓库里的 SKILL 目录暂存为可发布形态（v3.0 净室过滤与独立 SemVer 兼容版）。

仓库的 frontmatter 顶层只有 Agent Skills 官方字段（name / description / license /
compatibility / metadata）+ 平台加载字段，本库自有字段都在 `metadata:` 块内
（见 shared/platform-conventions.md §六）。两个市场的解析器只认顶层 `key: value`
（SkillHub 尤其朴素，折叠块也不认），所以这里做投影：

  - metadata.* 提升为顶层（display_name / version / author / category /
    grade_bands / tags / depends_on）
  - 补 slug（= name）、displayName、summary
  - 折叠式 description: > 展平成单行（单引号标量，内部单引号双写）
  - version 优先采用技能自身 metadata.version（支持单技能独立 SemVer），缺失时回退 package.json
  - 过滤开发态脚本（validate.js / *.test.* / examples/ 等）并执行净室门禁断言

用法：
  python stage.py <输出目录> [只处理某个技能]
  python stage.py --dry-run --verify-clean
"""
import fnmatch
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import REPO, skill_dirs, version  # noqa: E402

# 目录名与上架 slug/显示名不一致的少数条目
OVERRIDE = {
    "xiaozhi-chinese-classical-revival": ("xiaozhi-chinese-classical-revival", "跨时空古文对话"),
}
OURS = ["display_name", "version", "author", "category", "grade_bands", "tags", "depends_on"]

# 严禁混入市场生产分发包的开发校验脚本、单测与示例目录
STAGE_IGNORE_PATTERNS = (
    "validate.js",
    "*.js",
    "*.mjs",
    "*.cjs",
    "*.py",
    "*.test.*",
    "*.spec.*",
    "examples",
    "__pycache__",
    "node_modules",
    ".DS_Store",
    "*.bak",
)


def _ignore_dev_files(dirpath, names):
    ignored = set()
    rel_parts = Path(dirpath).parts
    is_explicit_bin = "bin" in rel_parts
    for name in names:
        if is_explicit_bin and name.endswith((".mjs", ".py")):
            continue
        if any(fnmatch.fnmatch(name, pat) for pat in STAGE_IGNORE_PATTERNS):
            ignored.add(name)
    return ignored


def assert_clean_stage(stage_skill_dir):
    """打包后净室门禁：发现任何残留开发脚本或测试样本立即阻断发布。"""
    root_path = Path(stage_skill_dir)
    forbidden_hits = []
    for p in root_path.rglob("*"):
        if p.is_dir():
            continue
        rel = p.relative_to(root_path).as_posix()
        if rel.startswith("bin/"):
            continue
        if p.suffix in {".js", ".mjs", ".cjs", ".py"} or "/examples/" in f"/{rel}":
            forbidden_hits.append(rel)
    if forbidden_hits:
        raise RuntimeError(
            f"[STAGE_LEAK_BLOCKED] {root_path.name} 混入非生产文件: {forbidden_hits}"
        )


def parse_fm(text):
    """返回 (顶层字段, metadata, 正文行)。值形如 ("scalar", s) / ("list", [..]) / ("folded", s)。"""
    lines = text.split("\n")
    end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    fm, body = lines[1:end], lines[end + 1:]
    top, meta, i = {}, {}, 0
    while i < len(fm):
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", fm[i])
        if not m:
            i += 1
            continue
        k, v = m.group(1), m.group(2).strip()
        if v in (">", ">-", "|", "|-"):
            buf = []
            i += 1
            while i < len(fm) and (fm[i].startswith("  ") or not fm[i].strip()):
                buf.append(fm[i].strip())
                i += 1
            top[k] = ("folded", "".join(buf).strip())
            continue
        if v == "" and k == "metadata":
            i += 1
            while i < len(fm) and re.match(r"^  \S", fm[i]):
                mm = re.match(r"^  ([A-Za-z_][\w-]*):\s*(.*)$", fm[i])
                if not mm:
                    i += 1
                    continue
                k2, v2 = mm.group(1), mm.group(2).strip()
                if v2 == "":
                    # 跳过深层对象（如 runtime / contract_scope）或读取列表
                    lst = []
                    i += 1
                    while i < len(fm) and (re.match(r"^    \S", fm[i]) or not fm[i].strip()):
                        if re.match(r"^    -\s+", fm[i]):
                            lst.append(re.sub(r"^\s+-\s+", "", fm[i]).strip())
                        i += 1
                    if lst:
                        meta[k2] = ("list", lst)
                    continue
                meta[k2] = ("scalar", v2.strip("\"'"))
                i += 1
            continue
        if v == "":
            lst = []
            i += 1
            while i < len(fm) and re.match(r"^\s+-\s+", fm[i]):
                lst.append(re.sub(r"^\s+-\s+", "", fm[i]).strip())
                i += 1
            top[k] = ("list", lst)
            continue
        top[k] = ("scalar", v)
        i += 1
    if "runtime" in meta and meta["runtime"][0] == "scalar" and meta["runtime"][1].startswith("{"):
        try:
            rt = json.loads(meta["runtime"][1])
            if "openclaw_id" in rt and "id" not in top:
                top["id"] = ("scalar", rt["openclaw_id"])
            if "min_platform_version" in rt and "min_platform_version" not in top:
                top["min_platform_version"] = ("scalar", f'"{rt["min_platform_version"]}"')
            if "max_round_limit" in rt and "max_round_limit" not in top:
                top["max_round_limit"] = ("scalar", str(rt["max_round_limit"]))
        except Exception:
            pass
    return top, meta, body


def yq(s):
    """YAML 单引号标量：内部单引号双写。正文含半角双引号，故不能用双引号风格。"""
    return "'" + s.replace("'", "''") + "'"


def emit(out, k, val):
    kind, v = val
    if kind == "list":
        out.append(f"{k}:")
        out.extend(f"  - {x}" for x in v)
    else:
        out.append(f"{k}: {v}")


def stage(name, src, dst, default_ver):
    if os.path.exists(dst):
        shutil.rmtree(dst)
    shutil.copytree(src, dst, ignore=_ignore_dev_files)
    assert_clean_stage(dst)

    p = os.path.join(dst, "SKILL.md")
    top, meta, body = parse_fm(open(p, encoding="utf-8").read())

    pick = lambda k: meta.get(k) or top.get(k)  # 兼容旧的扁平 frontmatter
    display = (pick("display_name") or ("scalar", name))[1]
    slug, display = OVERRIDE.get(name, (name, display))
    desc = (top.get("description") or ("scalar", ""))[1]
    summary = re.split(r"(?<=[。；！？])", desc)[0][:120] if desc else display
    skill_ver = (pick("version") or ("scalar", default_ver))[1]

    out = [f"name: {name}", "description: " + yq(desc)]
    if "compatibility" in top:
        emit(out, "compatibility", top["compatibility"])
    out.append("license: " + (top.get("license") or ("scalar", "MIT"))[1])
    for k in OURS:
        val = pick(k)
        if k == "version":
            val = ("scalar", skill_ver)
        elif k == "display_name":
            val = ("scalar", display)
        if val is not None:
            emit(out, k, val)
    for k, val in top.items():  # 平台加载字段（id / min_platform_version / max_round_limit）
        if k not in ("name", "description", "compatibility", "license", "metadata", "allowed-tools") and k not in OURS:
            emit(out, k, val)
    out += [f"slug: {slug}", f"displayName: {display}", "summary: " + yq(summary)]
    open(p, "w", encoding="utf-8", newline="\n").write("\n".join(["---"] + out + ["---"] + body))
    return slug, display


def main():
    args = sys.argv[1:]
    if "--dry-run" in args and "--verify-clean" in args:
        ver = version()
        with tempfile.TemporaryDirectory(prefix="xz_stage_verify_") as tmpdir:
            count = 0
            for name, src in sorted(skill_dirs().items()):
                stage(name, src, os.path.join(tmpdir, name), ver)
                count += 1
            print(f"✅ 净室暂存校验通过：共验证 {count} 个技能包，0 个开发脚本或测试样本残留")
        return

    if not args:
        sys.exit(__doc__.strip().split("\n")[-2])
    stage_root, only = args[0], (args[1] if len(args) > 1 else None)
    ver = version()
    os.makedirs(stage_root, exist_ok=True)
    done = []
    for name, src in sorted(skill_dirs().items()):
        if only and name != only:
            continue
        done.append((name,) + stage(name, src, os.path.join(stage_root, name), ver))
    print(f"按基线版本 {ver} 暂存 {len(done)} 个 -> {stage_root}")
    for n, s, d in done[:5]:
        print(f"  {n} -> slug={s} displayName={d}")
    if len(done) > 5:
        print(f"  …共 {len(done)} 个")


if __name__ == "__main__":
    main()
