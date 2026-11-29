#!/usr/bin/env python3
"""L1 开源教学协议版单向过滤脱敏导出编译器（v3.0 Open-Core 护城河工具）。

功能：
  1. 将商业研发主仓中的技能与参考资料单向脱敏编译为 MIT 开源协议版目录树；
  2. 自动剥离头部标记为 `tier: pro` 或 `tier: region_pack` 的专有教研文档；
  3. 自动将 SKILL.md 中的 `<!-- @PRO_SLOT:START -->...<!-- @PRO_SLOT:END -->` 商业增强块
     替换为 L1 会话内无痕回退说明；
  4. 仅导出 `sample-general.xzpack.json` 基础示例考情包，拦截商业订阅考情包（如 hk-hkdse、cn-gaokao-new-1）；
  5. 执行发布前净室扫描断言，确保 0 份商业核心资产泄露。

用法：
  python3 scripts/release/export_open_edition.py --out <目标开源目录>
  python3 scripts/release/export_open_edition.py --dry-run --assert-zero-pro-leak
"""
import fnmatch
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

PRO_SLOT_RE = re.compile(
    r"<!--\s*@PRO_SLOT:START\s*-->.*?<!--\s*@PRO_SLOT:END\s*-->",
    re.DOTALL,
)

TIER_PRO_FM_RE = re.compile(r"^tier:\s*(pro|region_pack)\b", re.MULTILINE)

L1_OPEN_FALLBACK = (
    "> [L1 Open-Protocol Mode] 当前运行于开源基础协议模式（支持会话内苏格拉底分步启发与当次结构化小结）。"
    "如需启用跨周期 FSRS-6 错题排期、班级测量统计或中高考/HKDSE 考区专属量规，请挂载 @xiaozhi/edu-kernel MCP 服务。\n"
)

SKIP_TOP_DIRS = {
    ".git",
    "node_modules",
    ".stage",
    ".dist",
    ".open-export",
    "packages",          # L2 商业微内核与云端网关不进入 L1 纯协议开源导出树
    "pedagogy-vault",    # 闭源压轴母题与续费语料库
    "evals-pro",         # 闭源多轮对抗评测库
}

SKIP_FILE_PATTERNS = (
    "validate.js",
    "*.test.*",
    "*.spec.*",
    ".DS_Store",
)


def is_pro_tier_markdown(text: str) -> bool:
    if not text.startswith("---"):
        return False
    end = text.find("\n---", 3)
    if end == -1:
        return False
    fm_block = text[3:end]
    return bool(TIER_PRO_FM_RE.search(fm_block))


def compile_open_markdown(raw_md: str, rel_path: str) -> str | None:
    if is_pro_tier_markdown(raw_md):
        return None
    sanitized = PRO_SLOT_RE.sub(L1_OPEN_FALLBACK, raw_md)
    if "@PRO_SLOT" in sanitized or "pedagogy-vault/" in sanitized:
        raise RuntimeError(f"[COMMERCIAL_LEAK_BLOCKED] 发现未清理的商业层标记: {rel_path}")
    return sanitized


def export_tree(src_root: Path, dst_root: Path) -> dict:
    if dst_root.exists():
        shutil.rmtree(dst_root)
    dst_root.mkdir(parents=True, exist_ok=True)

    stats = {
        "copied_files": 0,
        "sanitized_md": 0,
        "stripped_pro_docs": 0,
        "stripped_commercial_packs": 0,
    }

    for dirpath, dirnames, filenames in os.walk(src_root):
        rel_dir = Path(dirpath).relative_to(src_root)
        if rel_dir == Path("."):
            dirnames[:] = [d for d in dirnames if d not in SKIP_TOP_DIRS]
        else:
            dirnames[:] = [d for d in dirnames if d not in {"node_modules", "__pycache__", "examples"}]

        for fname in filenames:
            if any(fnmatch.fnmatch(fname, pat) for pat in SKIP_FILE_PATTERNS):
                continue
            src_file = Path(dirpath) / fname
            rel_path = src_file.relative_to(src_root).as_posix()

            # L3 商业考情包拦截：开源仓仅保留 sample-general.xzpack.json
            if rel_path.startswith("region-packs/") and fname.endswith(".json"):
                if fname != "sample-general.xzpack.json":
                    stats["stripped_commercial_packs"] += 1
                    continue

            dst_file = dst_root / rel_path
            dst_file.parent.mkdir(parents=True, exist_ok=True)

            if fname.endswith(".md"):
                raw_text = src_file.read_text(encoding="utf-8")
                compiled = compile_open_markdown(raw_text, rel_path)
                if compiled is None:
                    stats["stripped_pro_docs"] += 1
                    continue
                dst_file.write_text(compiled, encoding="utf-8", newline="\n")
                stats["sanitized_md"] += 1
            else:
                shutil.copy2(src_file, dst_file)
            stats["copied_files"] += 1

    return stats


def assert_zero_pro_leak(dst_root: Path) -> None:
    leaks = []
    # 排除编译器脚本自身（其源码内含规则常量定义）
    skip_self = {"scripts/release/export_open_edition.py"}
    for p in dst_root.rglob("*"):
        if p.is_dir():
            continue
        rel = p.relative_to(dst_root).as_posix()
        if rel in skip_self:
            continue
        if rel.startswith("packages/edu-kernel") or rel.startswith("pedagogy-vault"):
            leaks.append(f"禁止导出的商业目录残留: {rel}")
        if rel.startswith("region-packs/") and p.name not in {"sample-general.xzpack.json", "README.md"}:
            leaks.append(f"未脱敏商业考情包残留: {rel}")
        if p.suffix == ".md":
            txt = p.read_text(encoding="utf-8")
            if "@PRO_SLOT" in txt or is_pro_tier_markdown(txt):
                leaks.append(f"商业槽位或 tier:pro 残留: {rel}")
    if leaks:
        raise RuntimeError("[OPEN_EXPORT_LEAK_DETECTED]\n  " + "\n  ".join(leaks))


def main():
    args = sys.argv[1:]
    if "--dry-run" in args:
        with tempfile.TemporaryDirectory(prefix="xz_open_export_") as tmp:
            dst = Path(tmp) / "open"
            stats = export_tree(REPO_ROOT, dst)
            if "--assert-zero-pro-leak" in args or "--verify-clean" in args:
                assert_zero_pro_leak(dst)
            print(
                f"✅ Open-Core 单向脱敏导出校验通过："
                f"导出文件 {stats['copied_files']} 个，"
                f"拦截商业考情包 {stats['stripped_commercial_packs']} 个，"
                f"拦截 tier:pro 专有文档 {stats['stripped_pro_docs']} 份，0 商业泄漏。"
            )
        return

    if "--out" not in args or args.index("--out") + 1 >= len(args):
        sys.exit(__doc__.strip())
    out_dir = Path(args[args.index("--out") + 1]).resolve()
    stats = export_tree(REPO_ROOT, out_dir)
    assert_zero_pro_leak(out_dir)
    print(f"✅ 已导出 L1 开源协议版至 {out_dir}：{stats}")


if __name__ == "__main__":
    main()
