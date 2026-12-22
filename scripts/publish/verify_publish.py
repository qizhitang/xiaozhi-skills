#!/usr/bin/env python3
"""核对 SkillHub 线上版本与仓库各包独立 SemVer（含可选 9+4 门面套件）是否一致。

凭据运行时从 SkillHub CLI 自己的 ~/.skillhub/credentials.json 读取——本文件不存任何密钥，
也不把 token 打印或写入任何地方。

用法：
    python verify_publish.py                    # 核对 87 个原子技能（打印报告并写 <work>/verify-report.md）
    python verify_publish.py --facades          # 仅核对 13 个 9+4 门面套件
    python verify_publish.py --include-facades  # 同时核对 87 个原子技能 + 13 个门面套件
    python verify_publish.py --quiet            # 只写文件，打印一行结论
    python verify_publish.py --only a,b,c       # 只核对这几个包
    python verify_publish.py --wait 90          # 等到都有审核结论再出报告，最多等 90 分钟（刚发布完用）
退出码：0 全一致；1 有落后、缺失或审核未通过；2 查询失败
"""
import json, os, sys, time, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import HERE, publish_mode_from_argv, target_versions, version, workdir  # noqa: E402

CRED = os.path.expanduser("~/.skillhub/credentials.json")
REPORT = os.path.join(workdir(), "verify-report.md")

# 安全整改改动最大的老师端技能：这些没上线才是真风险（与 publish_skillhub.py 同一份）
PRIORITY = {
    "xiaozhi-teach-student-intake", "xiaozhi-teach-renewal-report",
    "xiaozhi-teach-review-planner", "xiaozhi-teach-math-exam-designer",
    "xiaozhi-teach-physics-lesson-planner", "xiaozhi-teach-parent-communication",
    "xiaozhi-teach-solo-dashboard", "xiaozhi-time-focus-coach",
    "xiaozhi-teach-schedule-manager", "xiaozhi-teach-physics-experiment-coach",
    "xiaozhi-teach-resource-library", "xiaozhi-teach-student-analyzer",
    "xiaozhi-teach-math-lesson-planner", "xiaozhi-weekly-review",
    "xiaozhi-teach-assignment-designer", "xiaozhi-teach-physics-problem-guide",
}


def _cred():
    with open(CRED, encoding="utf-8") as f:
        cred = json.load(f)["user"]
    return cred["token"], cred.get("host", "https://api.skillhub.cn").rstrip("/")


def _get(host, tok, path):
    req = urllib.request.Request(f"{host}{path}", headers={"Authorization": f"Bearer {tok}"})
    for attempt in range(3):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=60).read().decode())
        except Exception:
            if attempt == 2:
                raise
            time.sleep(5)


def reject_label(host, tok, slug, ver):
    """平台给被拒版本打的具体标签（如“内容含涉政内容”）。"""
    try:
        d = _get(host, tok, f"/api/v1/dashboard/skills/{urllib.parse.quote(slug, safe='')}/versions")
    except Exception:
        return ""
    for v in d.get("versions") or []:
        if str(v.get("version")) == ver:
            return str(v.get("contentAuditRejectLabel") or "")
    return ""


def _page(host, tok, page):
    d = _get(host, tok, f"/api/v1/dashboard/skills?limit=100&page={page}")
    items = d.get("data", {}).get("skills") if isinstance(d.get("data"), dict) else None
    return items or d.get("skills") or (d.get("data") if isinstance(d.get("data"), list) else []) or []


def live_versions(passes=5):
    """返回 {slug: {"version": 已提交版本, "approved": 已审核通过版本, "review": 审核状态, "note": 平台审核说明}}。"""
    tok, host = _cred()
    union = {}
    for _ in range(passes):
        seen, dup = {}, 0
        for page in range(1, 12):
            items = _page(host, tok, page)
            if not items:
                break
            for s in items:
                dup += s.get("slug") in seen
                seen[s.get("slug")] = {
                    "version": str(s.get("version") or s.get("latestVersion") or s.get("currentVersion")),
                    "approved": str(s.get("latestApprovedVersion") or ""),
                    "review": str(s.get("reviewStatus") or ""),
                    "note": str(s.get("reviewNote") or s.get("reviewRejectReason") or ""),
                }
            if len(items) < 20:
                break
        union.update(seen)
        if not dup:
            return seen
        time.sleep(5)
    return union


def waiting(want, live):
    """已提交到目标版本、但还没有审核结论的包。没提交上去的不算，等也没用。"""
    return [
        k for k, ver in want.items()
        if (v := live.get(k)) and v["version"] == ver and v["approved"] != ver and v["review"].lower() != "rejected"
    ]


def main():
    argv = sys.argv[1:]
    quiet = "--quiet" in argv
    mode = publish_mode_from_argv(argv)
    release = version()
    want = target_versions(mode)
    opt = lambda name: argv[argv.index(name) + 1] if name in argv and argv.index(name) + 1 < len(argv) else None
    if opt("--only"):
        names = {n for n in opt("--only").split(",") if n}
        if names - set(want):
            print(f"--only 里有不在当前模式（{mode}）范围内的包名：{sorted(names - set(want))}")
            return 2
        want = {k: v for k, v in want.items() if k in names}
    try:
        live = live_versions()
        deadline = time.time() + 60 * float(opt("--wait") or 0)
        while waiting(want, live) and time.time() + 45 < deadline:
            time.sleep(45)
            try:
                live = live_versions()
            except Exception:
                pass  # 偶发网络错误：沿用上一次的结果，下一轮再查
    except Exception as e:
        line = f"查询失败：{e}"
        open(REPORT, "w", encoding="utf-8").write(f"# SkillHub 核对（{time.strftime('%Y-%m-%d %H:%M')}）\n\n{line}\n")
        print(line)
        return 2

    ok = sorted(k for k, v in live.items() if k in want and v["version"] == want[k])
    stale = sorted((k, v["version"]) for k, v in live.items() if k in want and v["version"] != want[k])
    unapproved = [(k, v) for k, v in live.items() if k in want and v["version"] == want[k] and v["approved"] != want[k]]
    rejected = sorted((k, v["approved"], v["note"]) for k, v in unapproved if v["review"].lower() == "rejected")
    labels = {}
    if rejected:
        tok, host = _cred()
        labels = {k: reject_label(host, tok, k, want[k]) for k, _, _ in rejected}
    pending = sorted((k, v["approved"]) for k, v in unapproved if v["review"].lower() != "rejected")
    missing = sorted(set(want) - set(live))
    pri_bad = sorted(({k for k, _ in stale} | set(missing)) & PRIORITY)

    at_release = sum(1 for v in want.values() if v == release)
    L = [
        f"# SkillHub 核对（{time.strftime('%Y-%m-%d %H:%M')}）",
        "",
        f"发布基线 **v{release}**（mode={mode}），应上架 {len(want)} 个包；每个包对照各自的目标版本号"
        f"（其中 {at_release} 个为 {release}，其余保持各自最后改动的版本）。",
        f"线上已检索到 {len(live)} 个，其中 **{len(ok)} 个已达自身目标版本**，落后 {len(stale)} 个，缺失 {len(missing)} 个。",
        "",
    ]
    if not stale and not missing:
        head = "✅ **全部一致**" if not rejected else f"⚠️ **都已提交，但 {len(rejected)} 个审核未通过**"
        L += [f"{head}：{len(want)} 个包都已提交到各自目标版本。", ""]
    else:
        if stale:
            L += [f"## 落后的 {len(stale)} 个", "", "| 包名 | 线上版本 | 应为版本 | 优先 |", "|---|---|---|---|"]
            L += [f"| `{k}` | {v} | {want[k]} | {'★' if k in PRIORITY else ''} |" for k, v in stale] + [""]
        if missing:
            L += [f"## 线上没有的 {len(missing)} 个", ""] + [f"- `{k}`（应为 `{want[k]}`）{'　★' if k in PRIORITY else ''}" for k in missing] + [""]
        if pri_bad:
            L += ["> ★ 是安全整改改动最大的老师端技能。这些没上线，意味着线上仍是整改前的行为。", ""]
    if rejected:
        L += [
            f"## 审核未通过的 {len(rejected)} 个",
            "",
            "平台已判定不通过：用户安装到的仍是下表的已通过版本。这不会自己好转——可用 `bisect_review.py` 二分定位触发句后改内容升版重发，或在平台申诉。",
            "",
            "| 包名 | 目标版本 | 已通过版本 | 平台说明 | 拒绝标签 |",
            "|---|---|---|---|---|",
        ]
        L += [f"| `{k}` | {want[k]} | {a or '—'} | {n or '—'} | {labels.get(k) or '—'} |" for k, a, n in rejected] + [""]
    if pending:
        L += [
            f"## 已提交、平台审核中的 {len(pending)} 个",
            "",
            "SkillHub 对新版本做异步审核；审核通过前，用户安装到的仍是下表的已通过版本。稍后重跑核对即可。",
            "",
            "| 包名 | 目标版本 | 已通过版本 |",
            "|---|---|---|",
        ] + [f"| `{k}` | {want[k]} | {a or '—'} |" for k, a in pending] + [""]
    L += ["---", "", f"重跑发布：`python {os.path.join(HERE, 'publish_skillhub.py')}`"]
    open(REPORT, "w", encoding="utf-8").write("\n".join(L) + "\n")

    if quiet:
        why = "；未通过：" + "、".join(f"{k}（{labels.get(k) or n or '无说明'}）" for k, _, n in rejected) if rejected else ""
        print(
            f"SkillHub 核对（mode={mode}）：{len(ok)}/{len(want)} 已达各自目标版本（审核中 {len(pending)}，未通过 {len(rejected)}），落后 {len(stale)}，缺失 {len(missing)}{why} → {REPORT}"
        )
    else:
        print("\n".join(L))
    return 0 if (not stale and not missing and not rejected) else 1


if __name__ == "__main__":
    sys.exit(main())
