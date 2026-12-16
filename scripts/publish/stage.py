#!/usr/bin/env python3
"""把仓库里的原子 SKILL 目录与 9+4 门面聚合套件暂存为可发布形态（v3.0 净室过滤与独立 SemVer 版）。

仓库的 frontmatter 顶层只有 Agent Skills 官方字段（name / description / license /
compatibility / metadata）+ 平台加载字段，本库自有字段都在 `metadata:` 块内
（见 shared/platform-conventions.md §六）。两个市场的解析器只认顶层 `key: value`
（SkillHub 尤其朴素，折叠块也不认），所以这里做投影：

  - metadata.* 提升为顶层（display_name / version / author / category /
    grade_bands / tags / depends_on）
  - 补 slug（= name）、displayName、summary
  - 折叠式 description: > 展平成单行（单引号标量，内部单引号双写）
  - version 优先采用技能自身 metadata.version（支持单技能独立 SemVer），缺失时回退 package.json
  - 支持 --facades（仅暂存 13 个 9+4 自包含门面套件）与 --include-facades（87 原子 + 13 门面共 100 个包）
  - 过滤开发态脚本（validate.js / *.test.* / examples/ 等）并执行净室门禁断言
  - 门面包里多个子技能共用且内容完全相同的 shared/ 文件只在门面根 shared/ 存一份
    （SkillHub 单包最多 200 个文件），并对每个包断言不超过该上限

用法：
  python stage.py <输出目录> [--facades | --include-facades] [只处理某个包]
  python stage.py --dry-run --verify-clean
"""
import fnmatch
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import REPO, facade_suites, publish_mode_from_argv, skill_dirs, version  # noqa: E402

# 目录名与上架 slug/显示名不一致的少数条目
OVERRIDE = {
    "xiaozhi-chinese-classical-revival": ("xiaozhi-chinese-classical-revival", "跨时空古文对话"),
}
OURS = ["display_name", "version", "author", "category", "grade_bands", "tags", "depends_on"]
GRADE_ORDER = ["小学低段", "小学中段", "小学高段", "初中", "高中"]
WB_META_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "workbuddy_market_meta.json")
WB_META = json.load(open(WB_META_PATH, encoding="utf-8")) if os.path.exists(WB_META_PATH) else {"facades": {}}
EMOJI_PREFIX_RE = re.compile(r"^[^\w\u4e00-\u9fff]+", re.UNICODE)

STUDENT_GROUP_SUBJECT = {
    "general": "",
    "chinese": "语文",
    "math": "数学",
    "english": "英语",
    "physics": "物理",
    "chemistry": "化学",
    "biology": "生物",
    "history": "历史",
    "geography": "地理",
}

TEACHER_GROUP_ROLE = {
    "general": "中小学各科老师",
    "independent": "个性化教学老师",
    "chinese": "中小学语文老师",
    "math": "初高中数学老师",
    "english": "中小学英语老师",
    "physics": "初高中物理与科学老师",
    "chemistry": "初高中化学与科学老师",
    "biology": "初高中生物老师",
    "history": "初高中历史老师",
    "geography": "初高中地理老师",
}


def _project_stage_role_display_name(skill_name, src_dir, raw_display, grade_bands):
    """按学段与学科/教师身份对市场投影展示名做精准锚定（不改动仓库内源 SKILL.md，兼容 gen-docs）。"""
    rel = Path(src_dir).resolve().relative_to(Path(REPO).resolve()).as_posix()
    parts = rel.split("/")
    side = parts[0] if parts else ""
    group = parts[1] if len(parts) > 1 else ""
    if side == "tools" or skill_name == "xiaozhi-skill-creator":
        return raw_display

    clean = EMOJI_PREFIX_RE.sub("", str(raw_display or skill_name)).strip() or skill_name

    if side == "teacher":
        if skill_name == "xiaozhi-teach-bio-geo-review-planner":
            return f"初高中生物地理老师·{clean}"
        role = TEACHER_GROUP_ROLE.get(group, "中小学老师")
        return f"{role}·{clean}"

    bands = list(grade_bands or [])
    if bands == ["初中"]:
        stage_label = "初中"
    elif "小学中段" in bands:
        stage_label = "小中至高中"
    elif "小学高段" in bands:
        stage_label = "小高与初高中"
    elif "初中" in bands and "高中" in bands:
        stage_label = "初高中"
    else:
        stage_label = "".join(bands) or "初高中"

    subj = STUDENT_GROUP_SUBJECT.get(group, "")
    if not subj:
        return f"{stage_label}·{clean}"
    if clean.startswith(subj):
        return f"{stage_label}{clean}"
    return f"{stage_label}{subj}·{clean}"


def _slug_to_english_title(slug_str):
    core = re.sub(r"^xiaozhi-(teach-|suite-)?", "", slug_str or "")
    words = [w.capitalize() for w in core.split("-") if w]
    prefix = "K12 Teacher " if "teach-" in (slug_str or "") else "K12 "
    return (prefix + " ".join(words)).strip()


def _load_atomic_examples_zh(skill_name):
    eval_path = os.path.join(REPO, "evals", f"{skill_name}.json")
    if not os.path.exists(eval_path):
        return []
    try:
        data = json.load(open(eval_path, encoding="utf-8"))
        out = []
        for c in data.get("cases") or []:
            if c.get("kind") != "trigger":
                continue
            inp = str(c.get("input") or "").strip()
            if not inp or inp.startswith("[图片]") or inp.startswith("[语音]") or len(inp) < 8 or len(inp) > 80:
                continue
            if c.get("context") and any(inp.startswith(p) for p in ("我还是", "那如果", "继续", "不对")):
                continue
            if inp not in out:
                out.append(inp)
            if len(out) >= 3:
                break
        return out
    except Exception:
        return []

# SkillHub 单包文件数上限（超出时发布接口返回 400「文件数量超出限制（最多 200 个）」）
MARKET_MAX_FILES = 200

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


CONTRACT_SCOPE_LINE = re.compile(r"^  contract_scope:\s*\{.*\}\s*$")


def strip_contract_scope(skill_md_path):
    """去掉 frontmatter 里的 metadata.contract_scope 一行。

    它是给本仓构建脚本看的（sync-shared 按它裁 schema、算交接权限），运行时模型用不上：
    裁好的 schema 已经在包内 shared/ 里。原子包走 stage_skill 的字段投影时本来就不带它；
    门面包里的子技能是整目录拷贝，要在这里单独去掉，否则每读一个子技能就白占几百到几千字。
    """
    text = open(skill_md_path, encoding="utf-8").read().replace("\r\n", "\n")
    lines = text.split("\n")
    end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    kept = [ln for i, ln in enumerate(lines) if not (i < end and CONTRACT_SCOPE_LINE.match(ln))]
    if len(kept) != len(lines):
        open(skill_md_path, "w", encoding="utf-8", newline="\n").write("\n".join(kept))


def assert_no_build_metadata(stage_skill_dir):
    """打包后门禁：包内任何 SKILL.md 的 frontmatter 都不该再带 contract_scope。"""
    hits = []
    for p in Path(stage_skill_dir).rglob("SKILL.md"):
        lines = p.read_text(encoding="utf-8").split("\n")
        end = next((i for i in range(1, len(lines)) if lines[i].strip() == "---"), len(lines))
        if any(re.match(r"^\s*contract_scope:", ln) for ln in lines[:end]):
            hits.append(p.relative_to(stage_skill_dir).as_posix())
    if hits:
        raise RuntimeError(f"[STAGE_BUILD_METADATA] {Path(stage_skill_dir).name} 的包内 SKILL.md 仍带 contract_scope: {hits}")


def count_files(stage_dir):
    return sum(1 for p in Path(stage_dir).rglob("*") if p.is_file())


def assert_file_limit(stage_dir):
    """打包后门禁：单包文件数不得超过市场上限，免得到发布时才被拒收。"""
    n = count_files(stage_dir)
    if n > MARKET_MAX_FILES:
        raise RuntimeError(
            f"[STAGE_TOO_MANY_FILES] {Path(stage_dir).name} 共 {n} 个文件，超出市场单包上限 {MARKET_MAX_FILES}"
        )


def _normalized_file_bytes(path: Path) -> bytes:
    """文本文件比对前统一 CRLF -> LF，避免 Windows 检出行尾差异阻断同内容去重。"""
    raw = path.read_bytes()
    if b"\x00" in raw:
        return raw
    return raw.replace(b"\r\n", b"\n")


def hoist_common_shared(dst):
    """门面包：把多个子技能共用、内容完全相同的 shared/ 文件提到门面根 shared/，只存一份。

    只要有一份副本内容不同（如按 contract_scope 各自裁剪的 schema），该文件就全部留在各子技能里，
    因此根 shared/ 与任何子技能 shared/ 不会出现同名文件，「先找子技能、再找门面根」的查找规则无歧义。
    返回提升的文件数。
    """
    copies = {}
    for sub in sorted(Path(dst, "subskills").iterdir()):
        shared = sub / "shared"
        if not shared.is_dir():
            continue
        for f in shared.rglob("*"):
            if f.is_file():
                copies.setdefault(f.relative_to(shared).as_posix(), []).append(f)
    hoisted = 0
    for rel, files in sorted(copies.items()):
        if len(files) < 2:
            continue
        normalized = [_normalized_file_bytes(f) for f in files]
        if len({hashlib.sha256(b).hexdigest() for b in normalized}) != 1:
            continue
        target = Path(dst, "shared", rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(normalized[0])
        for f in files:
            f.unlink()
        hoisted += 1
    for sub in Path(dst, "subskills").iterdir():  # 清掉提空的目录（深的先删）
        for d in sorted((p for p in sub.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
            if not any(d.iterdir()):
                d.rmdir()
    return hoisted


def parse_fm(text):
    """返回 (顶层字段, metadata, 正文行)。值形如 ("scalar", s) / ("list", [..]) / ("folded", s)。"""
    lines = text.replace("\r\n", "\n").split("\n")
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
                if v2.startswith("[") and v2.endswith("]"):
                    items = [x.strip().strip("\"'") for x in v2[1:-1].split(",") if x.strip()]
                    meta[k2] = ("list", items)
                else:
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
        top[k] = ("scalar", v.strip("\"'") if k == "description" else v)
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
    raw_display = (pick("display_name") or ("scalar", name))[1]
    slug, raw_display = OVERRIDE.get(name, (name, raw_display))
    grade_bands = (pick("grade_bands") or ("list", []))[1]
    display = _project_stage_role_display_name(name, src, raw_display, grade_bands)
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
    disp_en = _slug_to_english_title(slug)
    out += [
        "display_name_en: " + yq(disp_en),
        "description_zh: " + yq(summary),
        "description_en: " + yq(f"{disp_en} - Socratic K12 learning & teaching protocol skill."),
    ]
    ex_zh = _load_atomic_examples_zh(name)
    if ex_zh:
        emit(out, "examples_zh", ("list", [yq(x) for x in ex_zh]))
    out += [f"slug: {slug}", f"displayName: {display}", "summary: " + yq(summary)]
    open(p, "w", encoding="utf-8", newline="\n").write("\n".join(["---"] + out + ["---"] + body))
    assert_no_build_metadata(dst)
    assert_file_limit(dst)
    return slug, display, skill_ver


def stage_facade(suite, sdirs, dst):
    """把单个 9+4 门面聚合套件暂存为市场可发布的自包含目录（含 subskills/<atomic>/ 与顶层投影 SKILL.md）。"""
    if os.path.exists(dst):
        shutil.rmtree(dst)
    sub_root = os.path.join(dst, "subskills")
    os.makedirs(sub_root, exist_ok=True)

    suite_id = suite["suiteId"]
    wb_suite = (WB_META.get("facades") or {}).get(suite_id) or {}
    display = wb_suite.get("display_name") or suite["displayName"]
    display_en = wb_suite.get("display_name_en") or _slug_to_english_title(suite_id)
    summary_raw = suite["summary"]
    desc = f"{display}：{summary_raw}"
    short_summary = wb_suite.get("description_zh") or re.split(r"(?<=[。；！？])", summary_raw)[0][:120] or display
    desc_en = wb_suite.get("description_en") or f"{display_en} progressive disclosure skill suite."
    suite_ver = suite["version"]
    category = "teacher-suite" if suite.get("side") == "teacher" else "student-suite"

    table_rows = []
    bands_seen = set()
    for sk in suite.get("atomicSkills") or []:
        src_dir = sdirs[sk]
        dst_sub = os.path.join(sub_root, sk)
        shutil.copytree(src_dir, dst_sub, ignore=_ignore_dev_files)
        strip_contract_scope(os.path.join(dst_sub, "SKILL.md"))
        top, meta, _ = parse_fm(open(os.path.join(src_dir, "SKILL.md"), encoding="utf-8").read())
        raw_sub_disp = (meta.get("display_name") or top.get("display_name") or ("scalar", sk))[1]
        sub_bands = (meta.get("grade_bands") or ("list", []))[1]
        sub_disp = _project_stage_role_display_name(sk, src_dir, raw_sub_disp, sub_bands)
        sub_desc = (top.get("description") or ("scalar", ""))[1].replace("|", "\\|")
        for b in sub_bands:
            bands_seen.add(b)
        table_rows.append(f"| {sub_disp} | `subskills/{sk}/SKILL.md` | {sub_desc} |")
    hoist_common_shared(dst)

    ordered_bands = [b for b in GRADE_ORDER if b in bands_seen] or ["初中", "高中"]
    fm_out = [
        f"name: {suite_id}",
        "description: " + yq(desc),
        "compatibility: WorkBuddy / SkillHub / OpenClaw / ClawHub",
        "license: MIT",
        f"display_name: {display}",
        "display_name_en: " + yq(display_en),
        "description_zh: " + yq(short_summary),
        "description_en: " + yq(desc_en),
        f"version: {suite_ver}",
        "author: 小智伴学",
        f"category: {category}",
    ]
    if wb_suite.get("examples_zh"):
        emit(fm_out, "examples_zh", ("list", [yq(x) for x in wb_suite["examples_zh"]]))
    if wb_suite.get("examples_en"):
        emit(fm_out, "examples_en", ("list", [yq(x) for x in wb_suite["examples_en"]]))
    emit(fm_out, "grade_bands", ("list", ordered_bands))
    emit(fm_out, "tags", ("list", ["K12学习与教研", "门面套件", "渐进披露", suite.get("side", "student")]))
    fm_out += [
        f"slug: {suite_id}",
        f"displayName: {display}",
        "summary: " + yq(short_summary),
    ]

    body = [
        "",
        f"# {display}",
        "",
        f"> {summary_raw}",
        "",
        "## 一、渐进式按需路由协议（Progressive Disclosure）",
        "",
        "1. **首轮轻装上阵**：仅根据下表识别用户当前意图，按需读取对应的单个 `subskills/<skill>/SKILL.md`，严禁一次性把全部子技能载入上下文。",
        f"2. **默认总控入口**：意图跨子域或尚不明确时，优先加载 `subskills/{suite['entrypoint']}/SKILL.md`。",
        "3. **自包含离线运行**：每个子技能自带 `references/` 与自己独有的 `shared/` 文件（如裁剪版契约 schema）；多个子技能共用的 `shared/` 约定只在本门面根目录 `shared/` 存一份。子技能文中写的 `shared/<文件>`，先找 `subskills/<skill>/shared/`，没有就读门面根目录 `shared/`。单装本门面包即可完整工作。",
        "",
        "## 二、内嵌原子子技能路由矩阵",
        "",
        "| 子技能名称 | 按需挂载相对路径 | 触发场景与边界摘要 |",
        "| --- | --- | --- |",
        *table_rows,
        "",
    ]
    if len(body) + len(fm_out) + 2 > 150:
        raise RuntimeError(f"门面路由文件超出 150 行上限：{suite_id}")

    open(os.path.join(dst, "SKILL.md"), "w", encoding="utf-8", newline="\n").write(
        "\n".join(["---"] + fm_out + ["---"] + body)
    )
    with open(os.path.join(dst, "suite-manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(
            {
                "suiteId": suite_id,
                "version": suite_ver,
                "side": suite.get("side"),
                "entrypoint": suite["entrypoint"],
                "subskills": [f"subskills/{sk}/SKILL.md" for sk in (suite.get("atomicSkills") or [])],
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
        f.write("\n")

    assert_clean_stage(dst)
    assert_no_build_metadata(dst)
    assert_file_limit(dst)
    return suite_id, display, suite_ver


def main():
    raw_args = sys.argv[1:]
    if "--dry-run" in raw_args and "--verify-clean" in raw_args:
        ver = version()
        sdirs = skill_dirs()
        suites = facade_suites()
        with tempfile.TemporaryDirectory(prefix="xz_stage_verify_") as tmpdir:
            atomic_count = 0
            for name, src in sorted(sdirs.items()):
                stage(name, src, os.path.join(tmpdir, name), ver)
                atomic_count += 1
            facade_count = 0
            for suite in suites:
                stage_facade(suite, sdirs, os.path.join(tmpdir, suite["suiteId"]))
                facade_count += 1
            print(
                f"✅ 净室暂存校验通过：共验证 {atomic_count} 个原子技能包 + {facade_count} 个 9+4 门面套件包，0 个开发脚本或测试样本残留"
            )
        return

    mode = publish_mode_from_argv(raw_args)
    pos_args = [a for a in raw_args if not a.startswith("--")]
    if not pos_args:
        sys.exit(__doc__.strip().split("\n")[-2])
    stage_root = pos_args[0]
    only = pos_args[1] if len(pos_args) > 1 else None
    if only and only.startswith("xiaozhi-suite-") and mode == "atomic":
        mode = "facades"

    ver = version()
    sdirs = skill_dirs()
    suites = facade_suites()
    os.makedirs(stage_root, exist_ok=True)
    done = []

    if mode in ("atomic", "all"):
        for name, src in sorted(sdirs.items()):
            if only and name != only:
                continue
            done.append((name,) + stage(name, src, os.path.join(stage_root, name), ver))

    if mode in ("facades", "all"):
        for suite in suites:
            sid = suite["suiteId"]
            if only and sid != only:
                continue
            done.append((sid,) + stage_facade(suite, sdirs, os.path.join(stage_root, sid)))

    print(f"发布基线 v{ver}（mode={mode}）：按各包独立版本号暂存 {len(done)} 个 -> {stage_root}")
    for n, s, d, v in done[:5]:
        print(f"  {n}@{v} -> slug={s} displayName={d}")
    if len(done) > 5:
        print(f"  …共 {len(done)} 个")


if __name__ == "__main__":
    main()
