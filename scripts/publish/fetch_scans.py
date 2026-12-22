#!/usr/bin/env python3
"""拉取 ClawHub 对各包当前自身版本的安全扫描报告，汇总成 scan_summary_<发布基线版本>.json；可与上一版对比。

每个技能/门面套件拉取它自身目标版本对应的远端扫描报告（内容未变、保持旧版本的技能，拉取其对应版本的全量报告），
使每份汇总都能反映当前全库的完整扫描状态。

用法：
    python fetch_scans.py                              # 拉取 87 个原子技能当前版本扫描
    python fetch_scans.py --facades                    # 拉取 13 个 9+4 门面套件扫描
    python fetch_scans.py --include-facades            # 同时拉取原子技能 + 门面套件扫描
    python fetch_scans.py --compare <上一版 summary.json>  # 拉完顺便打印翻转表
    python fetch_scans.py --only <slug> [<slug>...]    # 只拉指定几个
    python fetch_scans.py --refresh                    # 已有全量报告的也重拉，列出判定被改写的
    python fetch_scans.py --wait 50                    # 刚发布完用：每 2 分半重拉一次没出全的，最多等 50 分钟
    python fetch_scans.py --published                  # 按本机发布记录里的版本拉（仓库已经又升版、线上还是上一版时用）
    python fetch_scans.py --jobs 3                     # 同时拉几份（默认 3，再多容易被限流）
退出码：0 全部拿到且都是全量报告；1 仍有未生成或只有快照的报告（等几分钟再跑一次）
"""
import json, os, subprocess, sys, time, zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import clawhub_cli, clawhub_env, log, publish_mode_from_argv, target_versions, version, workdir  # noqa: E402

MANIFEST = os.path.join(workdir(), "published-clawhub.json")


def summarize(zp):
    z = zipfile.ZipFile(zp)
    names = z.namelist()
    cs = (json.loads(z.read("clawscan.json")) if "clawscan.json" in names else None) or {}
    sp_raw = json.loads(z.read("skillspector.json")) if "skillspector.json" in names else None
    sp = sp_raw or {}
    if not cs.get("status"):
        return None
    issues = []
    for it in sp.get("issues") or []:
        issues.append({k: it.get(k) for k in ("issueId", "severity", "category", "file", "startLine", "explanation", "remediation")})
    return {
        "clawscan": cs.get("status"),
        "dims": {d["name"]: d["rating"] for d in cs.get("dimensions", [])},
        "summary": cs.get("summary"),
        "guidance": cs.get("guidance"),
        "spector_status": sp.get("status"),
        "spector_issues": issues,
        "checkedAt": cs.get("checkedAt"),
        "complete": bool(cs.get("dimensions")) and sp_raw is not None,
    }


def final(e, ver=None):
    """报告是否已出全。给了 ver 时还要求报告就是这个版本的：包升了版，旧版本的报告不能顶替。"""
    if not e or not e.get("clawscan"):
        return False
    if ver is not None and e.get("version") != ver:
        return False
    if "complete" in e:
        return bool(e["complete"])
    return bool(e.get("dims")) and bool(e.get("spector_status"))


def option(argv, name, default):
    return argv[argv.index(name) + 1] if name in argv and argv.index(name) + 1 < len(argv) else default


def download(name, slug, rver, zdir, cli, env):
    """拉一份报告；没生成或失败时返回带 error 的条目。"""
    zp = os.path.join(zdir, f"{slug}-{rver}.zip")
    if os.path.exists(zp):
        os.remove(zp)
    try:
        r = subprocess.run(cli + ["scan", "download", slug, "--version", rver, "-o", zp],
                           capture_output=True, text=True, encoding="utf-8", env=env, timeout=180)
        said = ((r.stdout or "") + (r.stderr or "")).strip()
        s = summarize(zp) if os.path.exists(zp) else None
    except Exception as e:  # 超时、压缩包没写全：下一轮再拉
        said, s = str(e), None
    return name, {**(s or {"clawscan": None, "error": said[:160] or "报告未生成"}), "version": rver}


def main():
    argv = sys.argv[1:]
    mode = publish_mode_from_argv(argv)
    ver = version()
    want = target_versions(mode)
    if not os.path.exists(MANIFEST):
        sys.exit(f"没有发布清单：{MANIFEST}，先跑 publish_clawhub.py")
    pub_raw = json.load(open(MANIFEST, encoding="utf-8"))
    pub = {
        k: v
        for k, v in pub_raw.items()
        if k in want and v.get("ok") and ("--published" in argv or (v.get("skillVersion") or v.get("repoVersion")) == want.get(k))
    }
    only = None
    if "--only" in argv:
        i = argv.index("--only")
        only = set()
        for a in argv[i + 1:]:
            if a.startswith("--"):
                break
            only.update(x for x in a.split(",") if x)
    suffix = f"_{mode}" if mode != "atomic" else ""
    out_json = os.path.join(workdir(), f"scan_summary_{ver}{suffix}.json")
    zdir = workdir("scans", f"{ver}{suffix}")
    res = json.load(open(out_json, encoding="utf-8")) if os.path.exists(out_json) else {}
    env = clawhub_env()
    cli = clawhub_cli()

    refresh = "--refresh" in argv
    target = {k: v["version"] for k, v in pub.items() if not only or k in only}
    scope = sorted(target)
    done = lambda k: final(res.get(k), target[k])
    todo = scope if refresh else [k for k in scope if not done(k)]
    log(f"v{ver}（mode={mode}）：清单 {len(scope)} 个，待拉 {len(todo)}（已有全量报告 {sum(map(done, scope))}）")
    rewritten, deadline = [], time.time() + 60 * float(option(argv, "--wait", 0))
    jobs = max(1, int(option(argv, "--jobs", 3)))
    while todo:
        with ThreadPoolExecutor(jobs) as pool:
            got = pool.map(lambda k: download(k, pub[k]["slug"], target[k], zdir, cli, env), todo)
            for i, (name, s) in enumerate(got, 1):
                head = f"  [{i}/{len(todo)}] {name} @{target[name]}: "
                if not s.get("clawscan"):
                    if not done(name):
                        res[name] = s
                    log(head + "未生成（下次重跑再试）")
                    continue
                before = res[name]["clawscan"] if done(name) else None
                flip = f"  ← 全量报告后被改写：{before}→{s['clawscan']}" if before and before != s["clawscan"] else ""
                if flip:
                    rewritten.append(f"{name}（{before}→{s['clawscan']}）")
                res[name] = s
                log(head + f"{s['clawscan']}  spector={len(s['spector_issues'])}"
                    + ("" if s["complete"] else "  ← 只有快照，全量还没跑完，下次重跑再拉") + flip)
        json.dump(res, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        todo = [k for k in scope if not done(k)]
        if not todo or time.time() + 150 > deadline:
            break
        log(f"还有 {len(todo)} 份没出全，2 分半后再拉")
        time.sleep(150)

    res = {k: res.get(k) or {} for k in scope}  # 只统计这次范围内的，别的包的旧结果不混进来
    dist = Counter((v.get("clawscan") or "PENDING") for v in res.values())
    log(f"v{ver} 分布：{dict(dist)}  → {out_json}")
    sus = sorted(k for k, v in res.items() if v.get("clawscan") == "suspicious")
    if sus:
        log("suspicious：" + ", ".join(sus))
        for k in sus:
            log(f"  {k}：{(res[k].get('summary') or '')[:260]}")
    snap = sorted(k for k in scope if res[k].get("clawscan") and not done(k))
    if snap:
        log(f"只有快照、还没全量 {len(snap)}：" + ", ".join(snap) + "  （等几分钟再跑一次）")
    if refresh:
        log(f"重拉 {len(scope)} 份，判定被改写 {len(rewritten)}" + ("：" + ", ".join(rewritten) if rewritten else ""))

    if "--compare" in argv and argv.index("--compare") + 1 < len(argv):
        prev_path = argv[argv.index("--compare") + 1]
        prev = json.load(open(prev_path, encoding="utf-8"))
        st = lambda d, k: (d.get(k) or {}).get("clawscan") or "PENDING"
        worse = [k for k in res if st(prev, k) == "clean" and st(res, k) == "suspicious"]
        better = [k for k in res if st(prev, k) == "suspicious" and st(res, k) == "clean"]
        both = [k for k in res if st(prev, k) == st(res, k) == "suspicious"]
        pend = [k for k in res if st(res, k) == "PENDING"]
        print(f"\n对比 {os.path.basename(prev_path)} → v{ver}")
        print(f"  转好（suspicious→clean）{len(better)}：{sorted(better)}")
        print(f"  变差（clean→suspicious）{len(worse)}：{sorted(worse)}")
        print(f"  仍 suspicious {len(both)}：{sorted(both)}")
        if pend:
            print(f"  未出报告 {len(pend)}：{sorted(pend)}")
        if snap:
            print(f"  只有快照 {len(snap)}：{sorted(snap)}")
    return 1 if dist.get("PENDING") or snap else 0


if __name__ == "__main__":
    sys.exit(main())
