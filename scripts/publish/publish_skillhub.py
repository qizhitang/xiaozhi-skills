#!/usr/bin/env python3
"""发布到 SkillHub（v3.0 单技能独立 SemVer + 9+4 门面套件兼容版）：只发线上还不是目标版本的包。

多轮制：SkillHub 滚动 24 小时配额约 100 次，单轮限流后采取「尽力发一轮 → 休 30 分钟 → 再来一轮」。
采用单技能独立 SemVer 后，日常补丁仅重发 metadata.version 递增过的几个包，不再耗尽全库配额。
凭据由 SkillHub CLI 自己维护（~/.skillhub/credentials.json），本脚本不碰 token。

用法：
    python publish_skillhub.py                         # 发线上还不是自身版本的原子技能（默认 87 个范围）
    python publish_skillhub.py --facades               # 仅发 13 个 9+4 门面聚合套件（xiaozhi-suite-*）
    python publish_skillhub.py --include-facades       # 同时覆盖 87 个原子技能 + 13 个门面套件
    python publish_skillhub.py --since <上次发布ref>    # 发布前校验自 ref 以来改动的包均已递增 metadata.version
    python publish_skillhub.py --dry-run               # 严格自检 + 暂存打包，列出待发包及各自目标版本
    python publish_skillhub.py --once                  # 只跑一轮（探配额用）
    python publish_skillhub.py --first a,b,c           # 指定优先排最前
    python publish_skillhub.py --only a,b,c            # 只发指定包（先拿审核结论探路）
"""
import json, os, shutil, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import (  # noqa: E402
    HERE,
    REPO,
    log,
    publish_mode_from_argv,
    run_review_risk_strict,
    skillhub_cli,
    skillhub_env,
    skillhub_quota_line,
    target_versions,
    verify_no_unbumped_changes,
    version,
    workdir,
)

DONE_FILE = os.path.join(workdir(), "published-skillhub.json")
LOG = os.path.join(workdir(), "publish.log")
WAVE_GAP, OK_GAP, MAX_WAVES = 1800, 20, 40

# 安全整改改动最大的老师端技能：配额不足时排最前
PRIORITY = [
    "xiaozhi-teach-student-intake", "xiaozhi-teach-renewal-report",
    "xiaozhi-teach-review-planner", "xiaozhi-teach-math-exam-designer",
    "xiaozhi-teach-physics-lesson-planner", "xiaozhi-teach-parent-communication",
    "xiaozhi-teach-solo-dashboard", "xiaozhi-time-focus-coach",
    "xiaozhi-teach-schedule-manager", "xiaozhi-teach-physics-experiment-coach",
    "xiaozhi-teach-resource-library", "xiaozhi-teach-student-analyzer",
    "xiaozhi-teach-math-lesson-planner", "xiaozhi-weekly-review",
    "xiaozhi-teach-assignment-designer", "xiaozhi-teach-physics-problem-guide",
]


def stage_dir_for_mode(mode):
    suffix = "staged-facades" if mode == "facades" else ("staged-all" if mode == "all" else "staged")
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


def publish(path, changelog):
    try:
        r = subprocess.run([sys.executable, skillhub_cli(), "publish", path,
                            "--changelog", changelog, "--json"],
                           capture_output=True, text=True, encoding="utf-8",
                           env=skillhub_env(), timeout=300)
    except subprocess.TimeoutExpired:
        return "neterr", "timeout"
    body = {}
    for line in reversed((r.stdout or "").strip().splitlines()):
        if line.startswith("{"):
            try:
                body = json.loads(line)
                break
            except Exception:
                pass
    if body.get("ok") or body.get("success"):
        return "ok", body
    err = str(body.get("error") or (r.stdout or r.stderr or "")[:200])
    if "频率过高" in err or body.get("status") == 429 or "RATE_LIMITED" in err:
        return "rate", err
    if "网络错误" in err or "10060" in err or "timed out" in err.lower():
        return "neterr", err
    return "fail", err


def recorded_version(entry):
    return entry.get("skillVersion") or entry.get("version")


def live_versions_or_none():
    """查询线上各包已提交版本 {slug: version}；无凭据或网络不通时返回 None，退回仅按本机记录跳过。"""
    try:
        from verify_publish import live_versions
        return {k: v["version"] for k, v in live_versions().items()}
    except Exception as e:
        log(f"查线上版本跳过（{str(e)[:80]}），仅按本机发布记录判重", LOG)
        return None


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
    allnames = sorted(n for n in os.listdir(stage_dir) if n in want)

    first = []
    if "--first" in argv and argv.index("--first") + 1 < len(argv):
        first = [n for n in argv[argv.index("--first") + 1].split(",") if n in allnames]
    order = (
        first
        + [n for n in PRIORITY if n in allnames and n not in first]
        + [n for n in allnames if n not in PRIORITY and n not in first]
    )
    if "--only" in argv and argv.index("--only") + 1 < len(argv):
        only = set(argv[argv.index("--only") + 1].split(","))
        order = [n for n in order if n in only]
        if len(order) != len(only):
            log(f"--only 里有不在当前模式 ({mode}) 范围内的包名：{sorted(only - set(order))}", LOG)
            return 1
        allnames = order

    done_raw = json.load(open(DONE_FILE, encoding="utf-8")) if os.path.exists(DONE_FILE) else {}
    done = {k: v for k, v in done_raw.items() if k in want and v.get("ok") and recorded_version(v) == want[k]}

    if "--dry-run" in argv:
        todo_preview = [n for n in order if n not in done]
        log(
            f"dry-run（mode={mode}）：范围 {len(allnames)} 个，待发 {len(todo_preview)} 个（本机已发同版本 {len(allnames) - len(todo_preview)} 个）",
            LOG,
        )
        log(skillhub_quota_line(len(todo_preview), LOG), LOG)
        for n in todo_preview[:25]:
            print(("  * " if n in PRIORITY else "    ") + f"{n} @{want[n]}")
        if len(todo_preview) > 25:
            print(f"    …其余 {len(todo_preview) - 25} 个略")
        return 0

    live = live_versions_or_none()
    if live:
        for n in allnames:
            if n not in done and live.get(n) == want[n]:
                done[n] = {"ok": True, "skillVersion": want[n], "version": want[n], "slug": n, "note": "线上已是该版本"}

    log(skillhub_quota_line(len([n for n in order if n not in done or not done[n].get("ok")]), LOG), LOG)
    waves = 1 if "--once" in argv else MAX_WAVES
    for wave in range(1, waves + 1):
        todo = [n for n in order if done.get(n, {}).get("ok") is not True]
        if not todo:
            log(f"全部完成：{len(allnames)}/{len(allnames)} 已达各自目标版本（发布基线 v{release}）", LOG)
            break
        log(f"第 {wave} 轮开始：待发 {len(todo)}（优先 {len([n for n in todo if n in PRIORITY])}）", LOG)
        streak = 0
        for i, name in enumerate(todo, 1):
            pkg_ver = want[name]
            changelog = f"v{pkg_ver}：详见仓库 docs/changelog.md"
            st, info = publish(os.path.join(stage_dir, name), changelog)
            if st == "neterr":
                time.sleep(20)
                st, info = publish(os.path.join(stage_dir, name), changelog)
            mark = "*" if name in PRIORITY else " "
            if st == "ok":
                done[name] = {
                    "ok": True,
                    "skillVersion": pkg_ver,
                    "release": release,
                    "version": info.get("version") or pkg_ver,
                    "slug": info.get("slug") or name,
                    "files": info.get("fileCount"),
                }
                log(f"  [{wave}.{i}] {mark} OK {name} @{done[name]['version']}", LOG)
                streak = 0
            else:
                done[name] = {"ok": False, "skillVersion": pkg_ver, "release": release, "version": pkg_ver, "error": str(info)[:200]}
                streak = streak + 1 if st == "rate" else 0
                log(f"  [{wave}.{i}] {mark} {st} {name} @{pkg_ver}: {str(info)[:70]}", LOG)
            merged_out = {**done_raw, **done}
            json.dump(merged_out, open(DONE_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
            if streak >= 3:
                log("  连续 3 次限流，本轮收尾", LOG)
                break
            time.sleep(OK_GAP if st == "ok" else 3)
        left = [n for n in order if done.get(n, {}).get("ok") is not True]
        log(f"第 {wave} 轮结束：成功 {len(allnames) - len(left)}/{len(allnames)}，剩 {len(left)}", LOG)
        if left and wave < waves:
            time.sleep(WAVE_GAP)

    ok = [n for n in allnames if done.get(n, {}).get("ok")]
    log(f"收工：成功 {len(ok)}/{len(allnames)}（发布基线 v{release}，mode={mode}）", LOG)
    bad = [n for n in PRIORITY if n in allnames and not done.get(n, {}).get("ok")]
    if bad:
        log(f"优先项仍未发出（{len(bad)}）：{bad}", LOG)
    try:
        v_cmd = [sys.executable, os.path.join(HERE, "verify_publish.py"), "--quiet"]
        if mode == "facades":
            v_cmd.append("--facades")
        elif mode == "all":
            v_cmd.append("--include-facades")
        r = subprocess.run(v_cmd, capture_output=True, text=True, encoding="utf-8", timeout=300)
        log((r.stdout or r.stderr or "").strip() or "核对无输出", LOG)
    except Exception as e:
        log(f"核对失败：{e}", LOG)
    return 0 if len(ok) == len(allnames) else 1


if __name__ == "__main__":
    sys.exit(main())
