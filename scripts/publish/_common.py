#!/usr/bin/env python3
"""发布脚本的公共部分：仓库定位、单技能独立 SemVer、9+4 门面套件元数据、CLI 查找、审核风险门禁与日志。

设计原则：**脚本进仓库，凭据留在仓库外。**
两个市场的 CLI 各自维护自己的凭据文件，本目录下的脚本只通过环境变量指路，
不读取、不复制、不打印任何 token。
"""
import io, json, os, re, shutil, subprocess, sys, time

if hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
# 中间产物默认放仓库外：放仓库内会被 check-references / check-skills 当成真技能扫到
WORK = os.environ.get("XIAOZHI_PUBLISH_WORK") or os.path.join(
    os.path.expanduser("~/.xiaozhi-publish"), "work")

CLAWHUB_PINNED = "clawhub@0.23.3"
# 凭据默认位置（仓库外）。SkillHub CLI 自己维护 ~/.skillhub/credentials.json。
DEFAULT_TOOLS = os.path.expanduser("~/.xiaozhi-publish")

# M1 §2.3：ClawHub 历史纪元偏移显式映射表（仅限被历史大版本号占位的旧条目，严禁向新技能扩散）
# xiaozhi-chinese-classical-revival 在 ClawHub 上的 slug 被重定向到审核隐藏的旧条目 chinese-classical-revival，
# 其历史版本为 1000000.0.0，需单调映射至 >1000000 的版本号才能成为 latest。
CLAWHUB_LEGACY_EPOCH_SKILLS = {
    "xiaozhi-chinese-classical-revival": {
        "slug": "chinese-classical-revival",
        "epoch_base": 1000000,
    },
}

_VERSION_LINE_RE = re.compile(r"^[ \t]*version:[ \t]*[\"']?(\d+\.\d+\.\d+)[\"']?[ \t]*$", re.M)


def parse_semver_tuple(ver):
    parts = [int(x) for x in str(ver).strip().split(".")[:3]]
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)


def version():
    """仓库发行基线版本（package.json 的 version，与根 VERSION 对齐）。"""
    with open(os.path.join(REPO, "package.json"), encoding="utf-8") as f:
        return json.load(f)["version"]


def protocol_version():
    """跨技能通信与主 Schema 协议版本（根 PROTOCOL_VERSION）。"""
    p = os.path.join(REPO, "PROTOCOL_VERSION")
    if os.path.exists(p):
        return open(p, encoding="utf-8").read().strip()
    return ".".join(version().split(".")[:2])


def clawhub_remote_version(ver, epoch_base=1000000):
    """计算 ClawHub 历史纪元条目的远端单调递增版本号：
    2.1.N -> 1000000.N.0，2.M.N -> (1000000 + M - 1).N.0，3.0.0 -> 1001000.0.0。
    """
    major, minor, patch = parse_semver_tuple(ver)
    assert major >= 2, f"历史纪元映射要求主版本 >= 2：{ver}"
    epoch_offset = (major - 2) * 1000 + minor - (1 if major == 2 else 0)
    return f"{epoch_base + epoch_offset}.{patch}.0"


def clawhub_target(name, ver):
    """返回 (线上 slug, 线上版本号, 是否应用了历史纪元映射)。"""
    legacy = CLAWHUB_LEGACY_EPOCH_SKILLS.get(name)
    if legacy:
        return legacy["slug"], clawhub_remote_version(ver, legacy["epoch_base"]), True
    return name, ver, False


def workdir(*parts):
    p = os.path.join(WORK, *parts)
    os.makedirs(os.path.dirname(p) if os.path.splitext(p)[1] else p, exist_ok=True)
    return p


def log(msg, logfile=None):
    line = f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {msg}"
    print(line, flush=True)
    if logfile:
        os.makedirs(os.path.dirname(logfile), exist_ok=True)
        with open(logfile, "a", encoding="utf-8") as f:
            f.write(line + "\n")


SKILLHUB_QUOTA = 100
SKILLHUB_WINDOW = 24 * 3600


def skillhub_quota(stamps, now):
    """按成功发布的时间戳估算当前额度窗口：返回 (已用, 剩余, 重置时间戳或 None)。

    窗口是固定的 24 小时：上一个窗口过期后的第一次发布开启新窗口（2026-09 起核对过三个窗口）。
    只认本机记录，别处发过的包算不进来，所以只作提示，真正限流仍由平台返回决定。
    """
    start, used = None, 0
    for t in sorted(stamps):
        if t > now:
            continue
        if start is None or t >= start + SKILLHUB_WINDOW:
            start, used = t, 0
        used += 1
    if start is None or now >= start + SKILLHUB_WINDOW:
        return 0, SKILLHUB_QUOTA, None
    return used, max(0, SKILLHUB_QUOTA - used), start + SKILLHUB_WINDOW


def skillhub_publish_stamps(logfile):
    """从 publish.log 取每次成功发布的时间戳。"""
    if not os.path.exists(logfile):
        return []
    pat = re.compile(r"^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\]\s+\[\d+\.\d+\]\s+\*?\s*OK ")
    out = []
    with open(logfile, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = pat.match(line)
            if m:
                out.append(time.mktime(time.strptime(m.group(1), "%Y-%m-%d %H:%M:%S")))
    return out


def skillhub_quota_line(todo, logfile, now=None):
    used, left, reset = skillhub_quota(skillhub_publish_stamps(logfile), time.time() if now is None else now)
    when = time.strftime("%m-%d %H:%M", time.localtime(reset)) if reset else "尚未开始"
    line = f"SkillHub 额度（按本机记录估算）：本窗口已用 {used}/{SKILLHUB_QUOTA}，剩 {left}，重置 {when}；待发 {todo}"
    if todo > left:
        line += f" → 这一窗口发不完，约 {todo - left} 个要等重置；急的用 --first 排前面，或用 --only 分批"
    return line


def skill_dirs():
    """仓库里所有原子 SKILL 目录：{目录名: 绝对路径}。"""
    out = {}
    for side in ("student", "teacher", "tools"):
        base = os.path.join(REPO, side)
        if not os.path.isdir(base):
            continue
        for r, ds, fs in os.walk(base):
            if "SKILL.md" in fs and "shared" not in r.replace("\\", "/").split("/"):
                out[os.path.basename(r)] = r
    return out


def skill_version_from_text(text, label="SKILL.md"):
    norm = text.replace("\r\n", "\n")
    m = re.match(r"^---\n(.*?)\n---(\n|$)", norm, re.S)
    v = _VERSION_LINE_RE.search(m.group(1)) if m else None
    if not v:
        sys.exit(f"{label} 的 frontmatter 里没有合法的 SemVer version 字段")
    return v.group(1)


def skill_version(path):
    """读取单个技能目录 SKILL.md 的 metadata.version（支持单技能独立 SemVer）。"""
    sk_md = os.path.join(path, "SKILL.md")
    return skill_version_from_text(open(sk_md, encoding="utf-8").read(), sk_md)


def skill_versions():
    """{原子技能名: metadata.version}。两个市场上每个原子技能的目标版本以各自 SKILL.md 为准。"""
    return {name: skill_version(path) for name, path in sorted(skill_dirs().items())}


def facade_suites():
    """读取 facades/suites.manifest.json 并计算 13 套门面套件各自的目标版本号。
    门面套件版本取三者最大：仓库基线版本、内嵌原子子技能的最高版本、清单里该套件的显式 version（可省）。
    只看前两个会卡住：子技能 3.0.6 → 3.0.7 时，套件若已因别的子技能发过 3.0.8，版本不动，新内容发不出去。
    这种情况由 bump_version.py --affected 给套件写显式 version。
    """
    mp = os.path.join(REPO, "facades", "suites.manifest.json")
    if not os.path.exists(mp):
        return []
    manifest = json.load(open(mp, encoding="utf-8"))
    s_vers = skill_versions()
    repo_v = version()
    suites = []
    for raw in list(manifest.get("studentSuites") or []) + list(manifest.get("teacherSuites") or []):
        suites.append({**raw, "version": suite_version(raw, s_vers, repo_v)})
    return suites


def suite_version(raw, s_vers, repo_v):
    """单个套件的版本号；raw 为清单条目，s_vers 为 {技能: 版本}。"""
    candidates = [repo_v] + [s_vers[sk] for sk in (raw.get("atomicSkills") or []) if sk in s_vers]
    if raw.get("version"):
        candidates.append(raw["version"])
    return max(candidates, key=parse_semver_tuple)


def _git_show(ref, rel):
    r = subprocess.run(["git", "-C", REPO, "show", f"{ref}:{rel}"], capture_output=True, text=True, encoding="utf-8")
    return r.stdout if r.returncode == 0 else None


def stale_suites(since_ref, affected, s_vers=None):
    """内容变了、版本却没超过 since_ref 时版本的套件：[(套件 ID, since_ref 时的版本, 现在的版本)]。

    affected 为 since_ref 以来随包内容变过的技能；套件自己的清单条目（名称、简介、技能名单）变了也算。
    """
    rel = "facades/suites.manifest.json"
    old_text = _git_show(since_ref, rel)
    if old_text is None:
        return []
    entries = lambda m: list(m.get("studentSuites") or []) + list(m.get("teacherSuites") or [])
    old = {s["suiteId"]: s for s in entries(json.loads(old_text))}
    with open(os.path.join(REPO, *rel.split("/")), encoding="utf-8") as f:
        now = entries(json.load(f))
    s_vers, repo_v = s_vers or skill_versions(), version()
    old_repo_v = json.loads(_git_show(since_ref, "package.json"))["version"]
    sdirs, affected, cache, out = skill_dirs(), set(affected), {}, []

    def old_skill_version(name):
        if name not in cache:
            text = None
            if name in sdirs:
                text = _git_show(since_ref, os.path.relpath(os.path.join(sdirs[name], "SKILL.md"), REPO).replace(os.sep, "/"))
            cache[name] = skill_version_from_text(text, f"{since_ref}:{name}") if text else None
        return cache[name]

    bare = lambda s: {k: v for k, v in s.items() if k != "version"}
    for s in now:
        was = old.get(s["suiteId"])
        if was is None or not (affected & set(s["atomicSkills"]) or bare(s) != bare(was)):
            continue
        old_v = suite_version(was, {n: v for n in was["atomicSkills"] if (v := old_skill_version(n))}, old_repo_v)
        new_v = suite_version(s, s_vers, repo_v)
        if parse_semver_tuple(new_v) <= parse_semver_tuple(old_v):
            out.append((s["suiteId"], old_v, new_v))
    return out


def facade_versions():
    """{门面套件 ID: 目标版本号}（共 13 个 xiaozhi-suite-*）。"""
    return {s["suiteId"]: s["version"] for s in facade_suites()}


def publish_mode_from_argv(argv):
    if "--facades" in argv:
        return "facades"
    if "--include-facades" in argv:
        return "all"
    return "atomic"


def target_versions(mode="atomic"):
    """按发布范围返回 {包名: 目标 SemVer}：
    - atomic（默认）：87 个原子技能
    - facades（--facades）：13 个 9+4 门面聚合套件
    - all（--include-facades）：87 + 13 = 100 个包
    """
    if mode == "facades":
        return facade_versions()
    if mode == "all":
        merged = skill_versions()
        merged.update(facade_versions())
        return merged
    return skill_versions()


def verify_no_unbumped_changes(since_ref):
    """若传入 --since <上次发布提交/标签>，核对所有随包内容发生实质变化的技能是否已递增 metadata.version。"""
    from changed import compute_affected_skills

    affected = compute_affected_skills(since_ref)
    sdirs = skill_dirs()
    cur_vers = skill_versions()
    unbumped = []
    for name in affected:
        if name not in sdirs:
            continue
        rel_sk = os.path.relpath(os.path.join(sdirs[name], "SKILL.md"), REPO).replace(os.sep, "/")
        r = subprocess.run(
            ["git", "-C", REPO, "show", f"{since_ref}:{rel_sk}"],
            capture_output=True, text=True, encoding="utf-8"
        )
        if r.returncode != 0:
            continue  # 新增技能无旧版本，无需升旧号
        old_v = skill_version_from_text(r.stdout, f"{since_ref}:{rel_sk}")
        new_v = cur_vers[name]
        if parse_semver_tuple(new_v) <= parse_semver_tuple(old_v):
            unbumped.append(f"{name}（仍为 {new_v}，基准 {since_ref} 为 {old_v}）")
    unbumped += [f"{sid}（套件内容变了，版本仍为 {new_v}）" for sid, _, new_v in stale_suites(since_ref, affected)]
    if unbumped:
        sys.exit(
            f"检测到 {len(unbumped)} 个随包内容已改动但尚未升版的技能或套件，拒绝覆盖旧版本发布：\n  - "
            + "\n  - ".join(unbumped)
            + f"\n请先运行：python scripts/publish/bump_version.py --affected --since {since_ref}"
        )


def _find_node_binary():
    for cand in (
        shutil.which("node"),
        shutil.which("node.exe"),
        os.path.expanduser("~/.local/share/node/current/bin/node"),
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ):
        if cand and os.path.exists(cand):
            try:
                r = subprocess.run([cand, "-v"], capture_output=True, timeout=5)
                if r.returncode == 0:
                    return cand
            except Exception:
                continue
    return None


def _python_review_risk_strict():
    """当受限环境找不到 node 时的等价纯 Python 严格审核风险自检回退。"""
    data_path = os.path.join(REPO, "scripts", "review-risk.json")
    base_path = os.path.join(REPO, "scripts", "snapshots", "review-risk-baseline.json")
    if not os.path.exists(data_path):
        return
    data = json.load(open(data_path, encoding="utf-8"))
    baseline = json.load(open(base_path, encoding="utf-8")) if os.path.exists(base_path) else {"entries": []}
    base_keys = {f"{e['file']}\0{e['term']}\0{e['line']}" for e in baseline.get("entries") or []}

    try:
        out = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "student", "teacher", "tools", "shared"],
            cwd=REPO
        ).decode("utf-8")
        files = sorted(
            f for f in out.split("\0")
            if f and f.endswith((".md", ".json")) and ("/shared/" not in f or f.startswith("shared/"))
            and os.path.exists(os.path.join(REPO, f))
        )
    except Exception:
        files = []
        for top in ("student", "teacher", "tools", "shared"):
            tdir = os.path.join(REPO, top)
            if not os.path.isdir(tdir):
                continue
            for r, ds, fs in os.walk(tdir):
                ds[:] = [d for d in ds if not d.startswith(".") and d not in ("node_modules", "__pycache__")]
                for fn in fs:
                    if fn.endswith((".md", ".json")):
                        rel = os.path.relpath(os.path.join(r, fn), REPO).replace(os.sep, "/")
                        if "/shared/" not in rel or rel.startswith("shared/"):
                            files.append(rel)
        files.sort()

    terms = [term for lst in (data.get("watch") or {}).values() for term in lst]
    trig_hits, fresh_hits = [], []
    for f in files:
        for lineno, line in enumerate(open(os.path.join(REPO, f), encoding="utf-8").read().replace("\r\n", "\n").split("\n"), 1):
            flat = re.sub(r"\s+", "", line)
            if not flat:
                continue
            for t in data.get("triggers") or []:
                for m in t.get("match") or []:
                    if re.sub(r"\s+", "", m) in flat:
                        trig_hits.append(f"{f}:{lineno} 含已查实触发句“{m}”")
            matched_terms = [tm for tm in terms if tm in flat]
            if matched_terms and any(f"{f}\0{tm}\0{flat}" not in base_keys for tm in matched_terms):
                fresh_hits.append(f"{f}:{lineno} [{','.join(matched_terms)}]")
    if trig_hits or fresh_hits:
        msgs = trig_hits + fresh_hits
        sys.exit("❌ 发布前审核风险严格自检未通过：\n  " + "\n  ".join(msgs[:20]))


def run_review_risk_strict():
    """发布前强制执行 scripts/check-review-risk.mjs --strict，拦截已查实触发句与未确认的新观察词。"""
    script = os.path.join(REPO, "scripts", "check-review-risk.mjs")
    if not os.path.exists(script):
        return
    node = _find_node_binary()
    if node:
        r = subprocess.run([node, script, "--strict"], capture_output=True, text=True, encoding="utf-8", cwd=REPO, timeout=120)
        if r.returncode != 0:
            sys.exit(((r.stdout or "") + (r.stderr or "")).strip() or "check-review-risk --strict 未通过")
        return
    _python_review_risk_strict()


def skillhub_cli():
    """SkillHub CLI（Python）。它不在仓库里——是市场方发的工具包，会自升级。"""
    p = os.environ.get("SKILLHUB_CLI") or os.path.join(DEFAULT_TOOLS, "kit", "cli", "skills_store_cli.py")
    if not os.path.exists(p):
        sys.exit(f"找不到 SkillHub CLI：{p}\n"
                 f"设 SKILLHUB_CLI 指向 skills_store_cli.py，或把工具包放到 {DEFAULT_TOOLS}/kit/")
    return p


def clawhub_cli():
    """ClawHub CLI（npm）。优先仓库 node_modules，其次全局，最后 npx 按固定版本拉。"""
    env = os.environ.get("CLAWHUB_BIN")
    if env and os.path.exists(env):
        return [env]
    for base in (REPO, DEFAULT_TOOLS):
        for name in ("clawhub.cmd", "clawhub"):
            p = os.path.join(base, "node_modules", ".bin", name)
            if os.path.exists(p):
                return [p]
    if shutil.which("clawhub"):
        return ["clawhub"]
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if npx:
        return [npx, "-y", CLAWHUB_PINNED]
    sys.exit("找不到 ClawHub CLI：装 npm 后重试，或设 CLAWHUB_BIN 指向可执行文件")


def clawhub_env():
    """ClawHub CLI 的配置文件（含 token）必须在仓库外。"""
    cfg = os.environ.get("CLAWHUB_CONFIG_PATH") or os.path.join(DEFAULT_TOOLS, "clawhub-config.json")
    if not os.path.exists(cfg):
        sys.exit(f"找不到 ClawHub 配置：{cfg}\n设 CLAWHUB_CONFIG_PATH，或先 clawhub login --token <token>")
    if os.path.abspath(cfg).startswith(os.path.abspath(REPO) + os.sep):
        sys.exit(f"拒绝运行：ClawHub 配置在仓库内（{cfg}），里面是明文 token。请移到仓库外。")
    return dict(os.environ, CLAWHUB_CONFIG_PATH=cfg, CLAWHUB_DISABLE_TELEMETRY="1")


def skillhub_env():
    cfg = os.environ.get("SKILLHUB_CONFIG_PATH") or os.path.join(DEFAULT_TOOLS, "skillhub-config.json")
    e = dict(os.environ)
    if os.path.exists(cfg):
        if os.path.abspath(cfg).startswith(os.path.abspath(REPO) + os.sep):
            sys.exit(f"拒绝运行：SkillHub 配置在仓库内（{cfg}）。请移到仓库外。")
        e["SKILLHUB_CONFIG_PATH"] = cfg
    return e
