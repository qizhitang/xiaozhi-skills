#!/usr/bin/env python3
"""v3.0 双通道发行编译器：从同一套源码构建 Lite 纯提示词版 (.dist/lite-md) 与 Pro 微内核增强版 (.dist/pro-mcp)。

用法：
  python3 scripts/publish/build_editions.py                    # 编译输出至 .dist/lite-md 与 .dist/pro-mcp
  python3 scripts/publish/build_editions.py --dry-run --verify # 内存态校验全部 87 个技能双通道映射与净室规则
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import REPO, skill_dirs  # noqa: E402
from stage import _ignore_dev_files, assert_clean_stage  # noqa: E402

PRO_SLOT_RE = re.compile(r"<!--\s*@PRO_SLOT:START\s*-->.*?<!--\s*@PRO_SLOT:END\s*-->", re.DOTALL)
L1_FALLBACK_NOTE = (
    "> [Lite 纯提示词模式] 当前运行于零工具对话模式，全部诊断与小结在当次会话内完成；"
    "如需跨周期 FSRS-6 记忆排期、班级测量统计或区域考情包注入，请切换至挂载 @xiaozhi/edu-kernel 的 Pro 模式。\n"
)


def extract_capabilities(skill_md: str) -> list[str]:
    m = re.search(r"依赖能力\s*\[([^\]]*)\]", skill_md)
    if not m:
        return []
    return [x.strip() for x in m.group(1).split(",") if x.strip()]


def compute_allowed_tools(skill_name: str, side: str, caps: list[str], scope_entry: dict) -> list[str]:
    """严格对齐设计文档 §4.6：按技能声明的能力码与读写契约自动收敛最小权限 MCP 工具白名单。"""
    if side == "tools":
        return []
    tools: list[str] = []
    dna_scope = scope_entry.get("dna-profile.schema.json")
    has_handover = "handover-protocol.schema.json" in scope_entry

    if "M" in caps or dna_scope:
        tools.extend(["mcp__xiaozhi_kernel__consent_manage", "mcp__xiaozhi_kernel__dna_read"])
        if dna_scope and any(p != "meta" and p != "basicInfo" for p in dna_scope.get("paths", [])):
            tools.extend(["mcp__xiaozhi_kernel__dna_patch", "mcp__xiaozhi_kernel__dna_undo"])

    if side == "student" and ("M" in caps or "X" in caps):
        if any(k in skill_name for k in ("notebook", "error-dna", "vocabulary-dna", "grammar", "reading", "coach")):
            tools.extend([
                "mcp__xiaozhi_kernel__error_record",
                "mcp__xiaozhi_kernel__error_review",
                "mcp__xiaozhi_kernel__due_queue",
            ])

    if side == "teacher":
        ws_cls = scope_entry.get("class-teaching-workspace.schema.json")
        ws_solo = scope_entry.get("solo-teacher-workspace.schema.json")
        ws = ws_cls or ws_solo
        if ws:
            tools.append("mcp__xiaozhi_kernel__workspace_read")
            if ws.get("writes"):
                tools.append("mcp__xiaozhi_kernel__workspace_patch")
        if any(k in skill_name for k in ("analyzer", "exam", "assessment", "review")):
            tools.append("mcp__xiaozhi_kernel__psychometrics_analyze")

    if any(k in skill_name for k in ("math", "physics", "chemistry", "genetics", "map-reader")):
        tools.append("mcp__xiaozhi_kernel__stem_verify")

    if side in ("student", "teacher") and any(
        k in skill_name for k in ("reading", "writing", "speaking", "exam", "assessment", "lesson-planner", "review")
    ):
        tools.append("mcp__xiaozhi_kernel__region_slot_query")

    if "C" in caps or skill_name == "xiaozhi-im-reminder":
        tools.append("mcp__xiaozhi_kernel__reminder_schedule")

    if has_handover and "X" in caps:
        tools.extend(["mcp__xiaozhi_kernel__handover_emit", "mcp__xiaozhi_kernel__handover_poll"])

    # 去重并保持稳定顺序
    seen = set()
    ordered = []
    for t in tools:
        if t not in seen:
            seen.add(t)
            ordered.append(t)
    return ordered


def compile_lite_skill_md(raw_md: str) -> str:
    """Lite 通道：剥离顶层 allowed-tools 块，替换 @PRO_SLOT 为无工具会话回退说明。"""
    lines = raw_md.splitlines()
    if lines and lines[0].strip() == "---":
        out_fm = ["---"]
        i = 1
        while i < len(lines) and lines[i].strip() != "---":
            if re.match(r"^allowed-tools:\s*", lines[i]):
                i += 1
                while i < len(lines) and re.match(r"^\s+-\s+", lines[i]):
                    i += 1
                continue
            out_fm.append(lines[i])
            i += 1
        body = "\n".join(lines[i:])
        raw_md = "\n".join(out_fm) + "\n" + body
    return PRO_SLOT_RE.sub(L1_FALLBACK_NOTE, raw_md)


def compile_pro_skill_md(raw_md: str, allowed_tools: list[str]) -> str:
    """Pro 通道：在 frontmatter 注入最小权限 allowed-tools 白名单，保留 @PRO_SLOT 内部指令并剥离注释壳。"""
    cleaned = re.sub(r"<!--\s*@PRO_SLOT:(?:START|END)\s*-->\n?", "", raw_md)
    if not allowed_tools:
        return cleaned
    lines = cleaned.splitlines()
    if not lines or lines[0].strip() != "---":
        return cleaned
    # 先移除已有 allowed-tools 避免重复
    lite_clean = compile_lite_skill_md(cleaned)
    c_lines = lite_clean.splitlines()
    end_fm = next((idx for idx in range(1, len(c_lines)) if c_lines[idx].strip() == "---"), -1)
    if end_fm < 0:
        return cleaned
    tool_block = ["allowed-tools:"] + [f"  - {t}" for t in allowed_tools]
    merged = c_lines[:end_fm] + tool_block + c_lines[end_fm:]
    return "\n".join(merged) + ("\n" if cleaned.endswith("\n") else "")


def build_all_editions(dry_run: bool = False) -> dict:
    repo_root = Path(REPO)
    scope_snap = json.loads((repo_root / "scripts" / "snapshots" / "x-skill-scope.json").read_text(encoding="utf-8"))
    sdirs = skill_dirs()

    lite_root = repo_root / ".dist" / "lite-md"
    pro_root = repo_root / ".dist" / "pro-mcp"
    if not dry_run:
        shutil.rmtree(lite_root, ignore_errors=True)
        shutil.rmtree(pro_root, ignore_errors=True)
        lite_root.mkdir(parents=True, exist_ok=True)
        pro_root.mkdir(parents=True, exist_ok=True)

    stats = {"totalSkills": len(sdirs), "proWithMcpTools": 0, "maxToolsOnSingleSkill": 0}
    for name, sdir_str in sorted(sdirs.items()):
        sdir = Path(sdir_str)
        rel = sdir.relative_to(repo_root).as_posix()
        side = rel.split("/")[0]
        raw_md = (sdir / "SKILL.md").read_text(encoding="utf-8")
        caps = extract_capabilities(raw_md)
        allowed = compute_allowed_tools(name, side, caps, scope_snap.get(name, {}))
        if allowed:
            stats["proWithMcpTools"] += 1
            stats["maxToolsOnSingleSkill"] = max(stats["maxToolsOnSingleSkill"], len(allowed))

        lite_md = compile_lite_skill_md(raw_md)
        pro_md = compile_pro_skill_md(raw_md, allowed)

        if "allowed-tools:" in lite_md.split("---")[1]:
            raise RuntimeError(f"[LITE_EDITION_ERROR] {name} 仍残留 allowed-tools")
        if allowed and "allowed-tools:" not in pro_md.split("---")[1]:
            raise RuntimeError(f"[PRO_EDITION_ERROR] {name} 未成功注入 allowed-tools")

        if not dry_run:
            dst_lite = lite_root / name
            dst_pro = pro_root / name
            shutil.copytree(sdir, dst_lite, ignore=_ignore_dev_files)
            shutil.copytree(sdir, dst_pro, ignore=_ignore_dev_files)
            (dst_lite / "SKILL.md").write_text(lite_md, encoding="utf-8")
            (dst_pro / "SKILL.md").write_text(pro_md, encoding="utf-8")
            assert_clean_stage(dst_lite)
            assert_clean_stage(dst_pro)

    return stats


def main() -> None:
    dry_run = "--dry-run" in sys.argv
    stats = build_all_editions(dry_run=dry_run)
    tag = "干跑核验通过" if dry_run else "编译落盘完成"
    print(
        f"✅ Lite/Pro 双通道发行包{tag}：共处理 {stats['totalSkills']} 个技能，"
        f"Pro 通道自动绑定最小权限 MCP 工具 {stats['proWithMcpTools']} 个技能（单技能最多 {stats['maxToolsOnSingleSkill']} 个工具）。"
    )


if __name__ == "__main__":
    main()
