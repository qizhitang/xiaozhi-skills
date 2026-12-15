// WorkBuddy 开放平台 v3 分学段·分学科/教师身份打包门禁测试：
// 1) 20 款免费专家包（1 小高 + 7 初中 + 7 高中 + 5 学科老师）规范校验、物理级跨学段参考库裁剪与 20 款头像哈希互异断言
// 2) 3 套批量评测集（理科单科伴学 / 文科与小高习惯伴学 / 校内学科老师备课）header.json + cases.jsonl 规范校验
// 3) stage.py 原子技能与 12 门面套件的学段/教师角色前缀投影及【试试这样用】双语案例校验
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FREE_EXPERT_SPECS,
  buildWorkBuddyFreeExperts,
  renderDistinctExpertAvatarPng,
  validateExpertPackage,
} from "../publish/build_workbuddy_experts.mjs";
import {
  FREE_TEAM_SPECS,
  buildWorkBuddyFreeTeams,
  validateExpertTeamPackage,
} from "../publish/build_workbuddy_teams.mjs";
import { createHash } from "node:crypto";
import { exportWorkBuddyEvalDatasets } from "../publish/export_workbuddy_evals.mjs";
import { findPython } from "../lib/python.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("WorkBuddy v3/v4 免费专家矩阵：34 款分学段·分学科/港系/教师/班主任专家全部通过规范校验、头像哈希零重复且物理裁剪跨学段专卷", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-wb-v4-experts-"));
  try {
    assert.equal(FREE_EXPERT_SPECS.length, 34);
    const res = buildWorkBuddyFreeExperts({ repoRoot: root, outRoot: tmp, writeZip: true });
    assert.equal(res.length, 34);

    // 校验 1 小高 + 10 初中 + 12 高中/方法/DSE + 11 校内学科老师与班主任结构分布
    assert.equal(res.filter((r) => r.stageMode === "primary_upper").length, 1);
    assert.equal(res.filter((r) => r.stageMode === "junior").length, 10);
    assert.equal(res.filter((r) => r.stageMode === "senior").length, 12);
    assert.equal(res.filter((r) => r.stageMode === "teacher").length, 11);

    // 校验 34 张 512x512 头像哈希全部互异（公约 2.2.2）
    const uniqueHashes = new Set(res.map((r) => r.avatarSha256));
    assert.equal(uniqueHashes.size, 34);

    // 校验物理级参考专卷裁剪（公约 2.6.2 实质差异）
    const jrPhysLabRefs = readdirSync(join(tmp, "junior-physics-circuit-coach", "skills", "xiaozhi-physics-lab-coach", "references"));
    const srPhysLabRefs = readdirSync(join(tmp, "senior-physics-coach", "skills", "xiaozhi-physics-lab-coach", "references"));
    assert.equal(jrPhysLabRefs.some((f) => f.includes("-hs")), false, "初中物理专家必须物理剥离全部 physics-hs* 高中专卷");
    assert.equal(srPhysLabRefs.some((f) => f.includes("-hs1-")), true, "高中物理专家必须保留 physics-hs* 高中专卷");

    const primMathRefs = readdirSync(
      join(tmp, "primary-upper-study-coach", "skills", "xiaozhi-math-problem-solving-coach", "references")
    );
    const jrMathRefs = readdirSync(
      join(tmp, "junior-math-geometry-coach", "skills", "xiaozhi-math-problem-solving-coach", "references")
    );
    assert.equal(primMathRefs.includes("primary-upper-arithmetic-modeling.md"), true, "小高专家必须保留五六年级算理线段图专卷");
    assert.equal(jrMathRefs.includes("primary-upper-arithmetic-modeling.md"), false, "初中数学专家应剥离小高线段图专卷");

    // 校验初中历史含开卷索引技能，高中史地物理剔除初中开卷技能
    assert.equal(existsSync(join(tmp, "junior-history-openbook-coach", "skills", "xiaozhi-openbook-coach", "SKILL.md")), true);
    assert.equal(existsSync(join(tmp, "xb-senior-histgeo-coach", "skills", "xiaozhi-openbook-coach")), false);

    // 校验初中科学专家内置四领域路由映射表
    const jrSciAgent = readFileSync(join(tmp, "junior-science-biogeo-coach", "agents", "junior-science-biogeo-coach.md"), "utf-8");
    assert.match(jrSciAgent, /《初中科学》四大核心模块/);

    // 校验全部 20 个包通过 validateExpertPackage 与 ZIP 生成，且四波次清单合计 20 款
    for (const r of res) {
      assert.ok(existsSync(r.zipPath) && r.zipKB > 50);
      const check = validateExpertPackage(join(tmp, r.name), { repoRoot: root });
      assert.equal(check.ok, true, `${r.name}: ${check.errors.join("; ")}`);
    }
    const waveManifest = JSON.parse(readFileSync(join(tmp, "wave-manifest.json"), "utf-8"));
    assert.equal(waveManifest.totalFreeExperts, 34);
    const waveCountSum = waveManifest.waves.reduce((s, w) => s + w.experts.length, 0);
    assert.equal(waveCountSum, 34);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("WorkBuddy 批量评测集导出器：理科单科 / 文科习惯 / 学科老师 3 套评测集权重合计为 1 且用例合法自包含", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-wb-evals-"));
  try {
    const res = exportWorkBuddyEvalDatasets({ repoRoot: root, outRoot: tmp, maxPerDataset: 15, writeZip: true });
    assert.equal(res.length, 3);
    for (const ds of res) {
      assert.ok(ds.casesCount >= 10, `${ds.dataset} 用例数不足 10 条 (${ds.casesCount})`);
      assert.ok(existsSync(ds.zip));
      const header = JSON.parse(readFileSync(join(ds.dir, "header.json"), "utf-8"));
      const weightSum = header.profile.dimensions.reduce((s, d) => s + d.weight, 0);
      assert.ok(Math.abs(weightSum - 1) < 1e-6);

      const lines = readFileSync(join(ds.dir, "cases.jsonl"), "utf-8").trim().split("\n");
      assert.equal(lines.length, ds.casesCount);
      for (const line of lines) {
        const obj = JSON.parse(line);
        assert.ok(obj.case_name && obj.user_question && obj.expected);
        assert.ok(!obj.user_question.startsWith("[图片]"));
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("WorkBuddy 技能市场 ASO 学段/角色投影：stage.py 同时为门面套件与原子技能注入学段或『XX老师·』身份前缀", () => {
  const py = findPython();
  assert.ok(py);
  const tmp = mkdtempSync(join(tmpdir(), "xz-wb-stage-meta-"));
  try {
    execFileSync(py.cmd, [...py.args, join(root, "scripts/publish/stage.py"), tmp, "--facades", "xiaozhi-suite-math"], {
      cwd: root,
      encoding: "utf-8",
    });
    const facadeMd = readFileSync(join(tmp, "xiaozhi-suite-math", "SKILL.md"), "utf-8");
    assert.match(facadeMd, /^display_name: 小高与初高中数学·解题建模与思维导师$/m);
    assert.match(facadeMd, /^examples_zh:\n  - /m);
    assert.match(facadeMd, /^examples_en:\n  - /m);

    execFileSync(py.cmd, [...py.args, join(root, "scripts/publish/stage.py"), tmp, "xiaozhi-openbook-coach"], {
      cwd: root,
      encoding: "utf-8",
    });
    const openbookMd = readFileSync(join(tmp, "xiaozhi-openbook-coach", "SKILL.md"), "utf-8");
    assert.match(openbookMd, /^slug: xiaozhi-openbook-coach$/m);
    assert.match(openbookMd, /^display_name: 初中·开卷答题教练$/m);

    execFileSync(py.cmd, [...py.args, join(root, "scripts/publish/stage.py"), tmp, "xiaozhi-teach-physics-experiment-coach"], {
      cwd: root,
      encoding: "utf-8",
    });
    const teacherMd = readFileSync(join(tmp, "xiaozhi-teach-physics-experiment-coach", "SKILL.md"), "utf-8");
    assert.match(teacherMd, /^slug: xiaozhi-teach-physics-experiment-coach$/m);
    assert.match(teacherMd, /^display_name: 初高中物理与科学老师·/m);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("WorkBuddy 免费专家团矩阵：5 支专家团符合 expertType=team 铁律、采用团队原创工作流技能零触发 GitHub 查重且 25 张头像与 34 款单专家跨库零碰撞", () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-wb-free-teams-"));
  try {
    assert.equal(FREE_TEAM_SPECS.length, 5);
    const res = buildWorkBuddyFreeTeams({ repoRoot: root, outRoot: tmp, writeZip: true });
    assert.equal(res.length, 5);

    // 校验 34 款免费单专家头像 + 5 支免费专家团全部 25 张(团队+主理人+成员)头像 = 59 张 PNG SHA-256 100% 互异
    const allHashes = new Set();
    for (const s of FREE_EXPERT_SPECS) {
      const h = createHash("sha256").update(renderDistinctExpertAvatarPng(s.avatarTheme)).digest("hex");
      allHashes.add(h);
    }
    assert.equal(allHashes.size, 34);
    for (const r of res) {
      assert.equal(r.avatarSha256List.length, 5);
      for (const th of r.avatarSha256List) {
        assert.equal(allHashes.has(th), false, `专家团 ${r.name} 头像与既有资产哈希冲突`);
        allHashes.add(th);
      }
      // 校验技能目录全部为团队原创工作流技能，零原样拷贝公开仓 xiaozhi-* 原子技能
      const skDirs = readdirSync(join(r.dir, "skills"));
      assert.ok(skDirs.length >= 3);
      assert.equal(
        skDirs.some((d) => d.startsWith("xiaozhi-")),
        false,
        `${r.name} 不得直接拷贝公开仓 xiaozhi-* 技能目录`
      );
    }
    assert.equal(allHashes.size, 59);

    // 校验初三升高一衔接专家团精准包含高一必修一衔接边界专卷且零 hs2/hs3 选必专卷
    const bridgeTeam = res.find((r) => r.name === "junior-senior-bridge-team");
    assert.ok(bridgeTeam);
    const bridgeRefs = readdirSync(join(bridgeTeam.dir, "skills", "g9g10-stem-cliff-scan", "references"));
    assert.equal(bridgeRefs.includes("g10-hs1-bridge-scope.md"), true, "初升高衔接团应包含高一必修一衔接边界专卷");
    assert.equal(bridgeRefs.some((f) => f.includes("-hs2-") || f.includes("-hs3-")), false, "初升高衔接团应剥离高二高三专卷");

    for (const r of res) {
      assert.ok(existsSync(r.zipPath) && r.zipKB > 30);
      const check = validateExpertTeamPackage(r.dir, { repoRoot: root });
      assert.equal(check.ok, true, `${r.name}: ${check.errors.join("; ")}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
