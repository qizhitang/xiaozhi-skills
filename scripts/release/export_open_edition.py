#!/usr/bin/env python3
"""L1 开源教学协议版单向过滤脱敏导出编译器（v3.0 Open-Core 护城河工具）。"""
import fnmatch
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

PRO_SLOT_RE = re.compile(r"<!--\s*@PRO_SLOT:START\s*-->.*?<!--\s*@PRO_SLOT:END\s*-->", re.DOTALL)
TIER_PRO_FM_RE = re.compile(r"^tier:\s*(pro|region_pack)\b", re.MULTILINE)

L1_OPEN_FALLBACK = (
    "> [L1 Open-Protocol Mode] 当前运行于开源基础协议模式（支持会话内苏格拉底分步启发与当次结构化小结）。"
    "如需启用跨周期 FSRS-6 错题排期、班级测量统计或中高考/HKDSE 考区专属量规，请挂载 @xiaozhi/edu-kernel MCP 服务。\n"
)

SKIP_TOP_DIRS = {".git", "node_modules", ".stage", ".dist", ".open-export", "packages", "pedagogy-vault", "evals-pro"}
SKIP_FILE_PATTERNS = ("validate.js", "*.test.*", "*.spec.*", ".DS_Store")


def is_pro_tier_markdown(text: str) -> bool:
    if not text.startswith("---"):
        return False
    end = text.find("\n---", 3)
    if end == -1:
        return False
    return bool(TIER_PRO_FM_RE.search(text[3:end]))


def collect_stripped_refs_by_skill(src_root: Path) -> dict[str, set[str]]:
    by_skill: dict[str, set[str]] = {}
    for side in ("student", "teacher", "tools"):
        base = src_root / side
        if not base.exists():
            continue
        for ref_file in base.rglob("references/*.md"):
            if is_pro_tier_markdown(ref_file.read_text(encoding="utf-8")):
                skill_rel = ref_file.parents[1].relative_to(src_root).as_posix()
                by_skill.setdefault(skill_rel, set()).add(ref_file.name)
    return by_skill


def rewrite_stripped_ref_links(md_text: str, stripped_names: set[str]) -> str:
    if not stripped_names:
        return md_text
    out = md_text
    for fname in sorted(stripped_names, key=len, reverse=True):
        esc = re.escape(fname)
        out = re.sub(
            rf"\[([^\]]+)\]\(\s*(?:\./)?references/{esc}(?:#[^)]*)?\s*\)",
            r"\1（Pro 专有教研库：挂载 `@xiaozhi/edu-kernel` 按需启用）",
            out,
        )
        out = re.sub(rf"`?(?:\./)?references/{esc}`?", "`[Pro 专有教研资产]`", out)
    return out


def compile_open_markdown(raw_md: str, rel_path: str, stripped_names: set[str]) -> str | None:
    if is_pro_tier_markdown(raw_md):
        return None
    sanitized = PRO_SLOT_RE.sub(L1_OPEN_FALLBACK, raw_md)
    sanitized = rewrite_stripped_ref_links(sanitized, stripped_names)
    if "@PRO_SLOT" in sanitized or "pedagogy-vault/" in sanitized:
        raise RuntimeError(f"[COMMERCIAL_LEAK_BLOCKED] 发现未清理的商业层标记: {rel_path}")
    return sanitized


def find_owning_skill_rel(rel_path: str, stripped_by_skill: dict[str, set[str]]) -> set[str]:
    for skill_rel, names in stripped_by_skill.items():
        if rel_path == skill_rel or rel_path.startswith(skill_rel + "/"):
            return names
    return set()


def export_smoke_200(src_root: Path, dst_root: Path) -> int:
    evals_dir = src_root / "evals"
    if not evals_dir.exists():
        return 0
    smoke_cases = []
    for jf in sorted(evals_dir.glob("*.json")):
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except Exception:
            continue
        cases = data.get("cases") if isinstance(data, dict) else (data if isinstance(data, list) else [])
        skill_id = data.get("skill", jf.stem) if isinstance(data, dict) else jf.stem
        for c in cases or []:
            if isinstance(c, dict) and c.get("publicSmoke") is True:
                smoke_cases.append({"skill": skill_id, **c})
    if smoke_cases:
        out_dir = dst_root / "evals" / "smoke-200"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "public-smoke-200.json").write_text(
            json.dumps({"suite": "xiaozhi-open-smoke-200", "count": len(smoke_cases), "cases": smoke_cases}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
            newline="\n",
        )
    return len(smoke_cases)


def export_tree(src_root: Path, dst_root: Path) -> dict:
    if dst_root.exists():
        shutil.rmtree(dst_root)
    dst_root.mkdir(parents=True, exist_ok=True)
    stripped_by_skill = collect_stripped_refs_by_skill(src_root)
    stats = {"copied_files": 0, "sanitized_md": 0, "stripped_pro_docs": 0, "stripped_commercial_packs": 0, "smoke_cases_exported": 0}

    for dirpath, dirnames, filenames in os.walk(src_root):
        rel_dir = Path(dirpath).relative_to(src_root)
        if rel_dir == Path("."):
            dirnames[:] = [d for d in dirnames if d not in SKIP_TOP_DIRS]
        else:
            dirnames[:] = [d for d in dirnames if d not in {"node_modules", "__pycache__", "examples", "v2-multi-turn"}]

        for fname in filenames:
            if any(fnmatch.fnmatch(fname, pat) for pat in SKIP_FILE_PATTERNS):
                continue
            src_file = Path(dirpath) / fname
            rel_path = src_file.relative_to(src_root).as_posix()

            if rel_path.startswith("region-packs/") and fname.endswith(".json"):
                if fname != "sample-general.xzpack.json":
                    stats["stripped_commercial_packs"] += 1
                    continue
            if rel_path.startswith("evals/") and fname.endswith(".json"):
                continue

            if fname.endswith(".md"):
                raw_text = src_file.read_text(encoding="utf-8")
                stripped_names = find_owning_skill_rel(rel_path, stripped_by_skill)
                compiled = compile_open_markdown(raw_text, rel_path, stripped_names)
                if compiled is None:
                    stats["stripped_pro_docs"] += 1
                    continue
                dst_file = dst_root / rel_path
                dst_file.parent.mkdir(parents=True, exist_ok=True)
                dst_file.write_text(compiled, encoding="utf-8", newline="\n")
                stats["sanitized_md"] += 1
            else:
                dst_file = dst_root / rel_path
                dst_file.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_file, dst_file)
            stats["copied_files"] += 1

    stats["smoke_cases_exported"] = export_smoke_200(src_root, dst_root)
    return stats


def assert_zero_pro_leak(export_root: Path):
    leaks = []
    for p in export_root.rglob("*"):
        if p.is_dir():
            continue
        rel = p.relative_to(export_root).as_posix()
        if rel.startswith(("packages/", "pedagogy-vault/", "evals-pro/", "evals/v2-multi-turn/")):
            leaks.append(f"禁止目录残留: {rel}")
        if rel.startswith("region-packs/") and p.name.endswith(".json") and p.name != "sample-general.xzpack.json":
            leaks.append(f"商业考情包泄露: {rel}")
        if p.suffix == ".md":
            txt = p.read_text(encoding="utf-8")
            if "@PRO_SLOT" in txt:
                leaks.append(f"未替换的 @PRO_SLOT 标记: {rel}")
            if is_pro_tier_markdown(txt):
                leaks.append(f"tier:pro/region_pack 专有文档泄露: {rel}")
    if leaks:
        raise RuntimeError("[OPEN_EXPORT_LEAK_DETECTED]\n  " + "\n  ".join(leaks))


def main(argv: list[str]) -> int:
    dry_run = "--dry-run" in argv
    verify_no_leak = "--assert-zero-pro-leak" in argv
    out_dir = Path(argv[argv.index("--out") + 1]).resolve() if "--out" in argv and argv.index("--out") + 1 < len(argv) else None

    if dry_run:
        with tempfile.TemporaryDirectory(prefix="xz-open-export-") as tmp:
            tmp_path = Path(tmp)
            stats = export_tree(REPO_ROOT, tmp_path)
            if verify_no_leak:
                assert_zero_pro_leak(tmp_path)
            print(
                f"✅ L1 开源协议版净室导出预检通过：导出文件 {stats['copied_files']} 份 | "
                f"脱敏 Markdown {stats['sanitized_md']} 份 | 物理剥离 tier:pro/region_pack 专有文档 {stats['stripped_pro_docs']} 份 | "
                f"拦截商业考情包 {stats['stripped_commercial_packs']} 套 | 公开冒烟评测集 {stats['smoke_cases_exported']} 条（0 商业资产泄露）"
            )
        return 0

    target = out_dir or (REPO_ROOT / ".open-export")
    stats = export_tree(REPO_ROOT, target)
    assert_zero_pro_leak(target)
    print(f"✅ 已导出 L1 开源协议版至 {target}：文件 {stats['copied_files']} 份，剥离专有文档 {stats['stripped_pro_docs']} 份。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
