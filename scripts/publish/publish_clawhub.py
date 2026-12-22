#!/usr/bin/env python3
"""发布到 ClawHub（v3.0 单技能独立 SemVer + 9+4 门面套件兼容版）：只发尚未以目标版本发过的包。

没有配额问题，一轮发完；已成功的按各自 metadata.version 跳过，可断点续跑。
历史大版本号条目通过 _common.CLAWHUB_LEGACY_EPOCH_SKILLS 显式映射并打印双版本对照。
ClawHub 的 token 由其 CLI 配置文件持有（默认 ~/.xiaozhi-publish/clawhub-config.json），本脚本不读其内容。

用法：
    python publish_clawhub.py                         # 发尚未达自身版本的原子技能（默认 87 个范围）
    python publish_clawhub.py --facades               # 仅发 13 个 9+4 门面套件（xiaozhi-suite-*）
    python publish_clawhub.py --include-facades       # 同时发 87 个原子技能 + 13 个门面套件
    python publish_clawhub.py --only a,b,c            # 只发指定包
    python publish_clawhub.py --since <上次发布ref>    # 发布前校验自 ref 以来改动的包均已递增 metadata.version
    python publish_clawhub.py --dry-run               # 严格自检 + 打包并列出目标版本映射（无需 ClawHub 凭据）
    python publish_clawhub.py --tag-latest            # 发完后把本次发布的包标为 latest
"""
import json, os, re, shutil, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import (  # noqa: E402
    HERE,
    REPO,
    clawhub_cli,
    clawhub_env,
    clawhub_target,
    log,
    publish_mode_from_argv,
    run_review_risk_strict,
    target_versions,
    verify_no_unbumped_changes,
    version,
    workdir,
)

DONE_FILE = os.path.join(workdir(), "published-clawhub.json")
LOG = os.path.join(workdir(), "publish-clawhub.log")


def stage_dir_for_mode(mode):
    suffix = (
        "staged-clawhub-facades"
        if mode == "facades"
        else ("staged-clawhub-all" if mode == "all" else "staged-clawhub")
    )
    return workdir(suffix)


def restage(release, mode):
    stage_dir = stage_dir_for_mode(mode)
    shutil.rmtree(stage_dir, ignore_errors=True)
    cmd = [sys.executable, os.path.join(HERE, "stage.py"), stage_dir]
    if mode == "facades":
        cmd.append("--facades")
    elif mode == "all":
        cmd.append("--include-facades")
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", cwd=REPO, timeout=600)
    if r.returncode != 0 or not os.path.isdir(stage_dir) or not os.listdir(stage_dir):
        log("打包失败：" + ((r.stdout or "") + (r.stderr or ""))[:400], LOG)
        sys.exit(1)
    log(f"发布基线 v{release}（mode={mode}）：按各包独立版本号打包 {len(os.listdir(stage_dir))} 个 -> {stage_dir}", LOG)
    return stage_dir


def display_name(path):
    fm = open(os.path.join(path, "SKILL.md"), encoding="utf-8").read().split("---")[1]
    m = re.search(r"^display_name:\s*(.+)$", fm, re.M)
    return m.group(1).strip() if m else os.path.basename(path)


def run_cli(args, env, timeout=300):
    cmd = clawhub_cli() + args
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", env=env, timeout=timeout)
    except subprocess.TimeoutExpired:
        return 124, "", f"Error: CLI 超过 {timeout} 秒没有返回，已终止"
    return r.returncode, (r.stdout or ""), (r.stderr or "")


NET_ERROR_RE = re.compile(r"timed out|Network request failed|超过 \d+ 秒没有返回|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|\b50[234]\b", re.I)


def publish_once(args, env):
    """发一次，返回 (是否成功, 错误文本)。"""
    code, out, err = run_cli(args, env)
    body = {}
    for line in reversed(out.strip().splitlines()):
        if line.startswith("{"):
            try:
                body = json.loads(line)
                break
            except Exception:
                pass
    ok = code == 0 and not body.get("error")
    return ok, "" if ok else str(body.get("error") or err or out)


def publish_with_retry(send, retries=2, wait=20):
    """网络错误才重试；版本已存在、内容不合格这类错误重试也没用。send() 返回 (是否成功, 错误文本)。"""
    ok, error = send()
    for _ in range(retries):
        if ok or not NET_ERROR_RE.search(error):
            break
        time.sleep(wait)
        ok, error = send()
    return ok, error


def already_live(slug, rver, path, env):
    """报 “Version X already exists” 时核实线上 latest 为 rver 且 SKILL.md 与打包一致。"""
    try:
        _, out, _ = run_cli(["inspect", slug, "--json"], env, timeout=120)
        if ((json.loads(out[out.index("{"):]).get("latestVersion") or {}).get("version")) != rver:
            return False
        _, out, _ = run_cli(["inspect", slug, "--version", rver, "--file", "SKILL.md"], env, timeout=120)
    except Exception:
        return False
    online = out.split("SKILL.md:", 1)[1] if "SKILL.md:" in out else out
    staged = open(os.path.join(path, "SKILL.md"), encoding="utf-8").read()
    norm = lambda s: s.replace("\r\n", "\n").strip()
    return norm(online) == norm(staged)


def recorded_version(entry):
    return entry.get("skillVersion") or entry.get("repoVersion")


def main():
    argv = sys.argv[1:]
    mode = publish_mode_from_argv(argv)
    if "--since" in argv and argv.index("--since") + 1 < len(argv):
        verify_no_unbumped_changes(argv[argv.index("--since") + 1])
    if "--skip-review-check" not in argv:
        run_review_risk_strict()

    release = version()
    want = target_versions(mode)
    stage_dir = restage(release, mode)
    names = sorted(n for n in os.listdir(stage_dir) if n in want)

    if "--only" in argv and argv.index("--only") + 1 < len(argv):
        only = set(argv[argv.index("--only") + 1].split(","))
        names = [n for n in names if n in only]
        if len(names) != len(only):
            log(f"--only 里有不在当前模式 ({mode}) 范围内的包名：{sorted(only - set(names))}", LOG)
            return 1

    done_raw = json.load(open(DONE_FILE, encoding="utf-8")) if os.path.exists(DONE_FILE) else {}
    done = {k: v for k, v in done_raw.items() if k in want and v.get("ok") and recorded_version(v) == want[k]}
    todo = [n for n in names if n not in done]

    if "--dry-run" in argv:
        log(f"dry-run（mode={mode}）：范围 {len(names)} 个，待发 {len(todo)} 个（已发同版本 {len(names) - len(todo)} 个）", LOG)
        for n in todo[:25]:
            slug, rver, is_epoch = clawhub_target(n, want[n])
            tag = f" [legacy-epoch: local {want[n]} -> remote {rver}]" if is_epoch else ""
            print(f"  {n} -> slug={slug} version={rver}{tag}")
        if len(todo) > 25:
            print(f"  …其余 {len(todo) - 25} 个略")
        return 0

    env = clawhub_env()
    log(f"本次待发 {len(todo)} 个，其余 {len(names) - len(todo)} 个已按自身版本发过", LOG)

    for i, name in enumerate(todo, 1):
        path = os.path.join(stage_dir, name)
        pkg_ver = want[name]
        changelog = f"v{pkg_ver}：详见仓库 docs/changelog.md"
        slug, rver, is_epoch = clawhub_target(name, pkg_ver)
        disp = display_name(path)
        args = ["skill", "publish", path, "--version", rver, "--slug", slug, "--name", disp, "--changelog", changelog, "--json"]
        ok, error = publish_with_retry(lambda: publish_once(args, env))
        note = None
        if not ok and "already exists" in error and already_live(slug, rver, path, env):
            ok, note = True, "线上已有同版本且 SKILL.md 与打包一致（多为首次上传成功、客户端重试时报 already exists）"
        done[name] = {
            "ok": ok,
            "skillVersion": pkg_ver,
            "release": release,
            "version": rver,
            "slug": slug,
            "name": disp,
            "error": None if ok else error[:200],
        }
        if note:
            done[name]["note"] = note
        ver_label = f"{pkg_ver}->remote:{rver}" if is_epoch else rver
        log(
            f"[{i}/{len(todo)}] {'OK' if ok else 'x '} {name} @{ver_label}"
            + ("" if ok else f": {done[name]['error'][:80]}")
            + (f"（{note[:24]}…）" if note else ""),
            LOG,
        )
        merged_out = {**done_raw, **done}
        json.dump(merged_out, open(DONE_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        time.sleep(1.5)

    ok_n = sum(1 for n in names if done.get(n, {}).get("ok"))
    log(f"收工：本次待发 {len(todo)} 个，现共 {ok_n}/{len(names)} 个已达自身版本（发布基线 v{release}）", LOG)
    failed = [n for n in names if not done.get(n, {}).get("ok")]
    if failed:
        log(f"没发成的 {len(failed)} 个，重跑本命令会接着发：{'、'.join(failed)}", LOG)

    if "--tag-latest" in argv:
        for name in todo:
            v = done.get(name) or {}
            if not v.get("ok"):
                continue
            code, out, err = run_cli(["skill", "tag", v["slug"], v["version"], "--tag", "latest", "--yes"], env)
            log(f"  tag latest {v['slug']} {v['version']}: {'OK' if code == 0 else (err or out)[:80]}", LOG)
    return 0 if ok_n == len(names) else 1


if __name__ == "__main__":
    sys.exit(main())
