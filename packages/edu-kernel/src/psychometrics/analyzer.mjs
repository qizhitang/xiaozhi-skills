// packages/edu-kernel/src/psychometrics/analyzer.mjs
// xz-psychometrics：老师端确定性班级考试测量统计引擎（难度 P、27%分组区分度 D、题总相关 r、Cronbach alpha）

export function analyzeClassExam({ items, rosterScores }) {
  if (!Array.isArray(items) || !Array.isArray(rosterScores) || rosterScores.length < 2 || items.length < 1) {
    throw new Error("E_INVALID_INPUT: 至少需要 2 名学生与 1 道题目方可计算教育测量统计指标");
  }

  const n = rosterScores.length;
  const k = items.length;
  const fullTotal = items.reduce((s, it) => s + Number(it.maxScore), 0);

  const studentTotals = rosterScores.map((st) => {
    const total = items.reduce((s, it) => s + Number(st.scores?.[it.itemId] ?? 0), 0);
    return { ...st, total };
  });

  const sorted = [...studentTotals].sort((a, b) => b.total - a.total);
  const groupSize = Math.max(1, Math.round(n * 0.27));
  const highGroup = sorted.slice(0, groupSize);
  const lowGroup = sorted.slice(n - groupSize);

  const meanTotal = studentTotals.reduce((s, x) => s + x.total, 0) / n;
  const varTotal = studentTotals.reduce((s, x) => s + Math.pow(x.total - meanTotal, 2), 0) / n;

  let sumItemVar = 0;
  const itemStats = items.map((it) => {
    const maxScore = Number(it.maxScore);
    const vals = studentTotals.map((st) => Number(st.scores?.[it.itemId] ?? 0));
    const mean = vals.reduce((s, v) => s + v, 0) / n;
    const variance = vals.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / n;
    sumItemVar += variance;

    const difficultyP = mean / maxScore;
    const highMean = highGroup.reduce((s, st) => s + Number(st.scores?.[it.itemId] ?? 0), 0) / groupSize;
    const lowMean = lowGroup.reduce((s, st) => s + Number(st.scores?.[it.itemId] ?? 0), 0) / groupSize;
    const disc27 = (highMean - lowMean) / maxScore;

    const stdItem = Math.sqrt(variance);
    const stdTotal = Math.sqrt(varTotal);
    let itemTotalR = 0;
    if (stdItem > 1e-9 && stdTotal > 1e-9) {
      const cov =
        studentTotals.reduce(
          (s, st) => s + (Number(st.scores?.[it.itemId] ?? 0) - mean) * (st.total - meanTotal),
          0
        ) / n;
      itemTotalR = cov / (stdItem * stdTotal);
    }

    const qualityFlag =
      disc27 < 0.15
        ? "REVISE_LOW_DISCRIMINATION"
        : difficultyP < 0.25
        ? "HARD_BOTTLENECK"
        : difficultyP > 0.90
        ? "WARMUP_EASY"
        : "HEALTHY";

    return {
      itemId: it.itemId,
      kp: it.kp || "未分类知识点",
      cognitiveDim: it.cognitiveDim || "M",
      maxScore,
      mean: Number(mean.toFixed(2)),
      difficultyP: Number(difficultyP.toFixed(4)),
      discriminationD27: Number(disc27.toFixed(4)),
      itemTotalR: Number(itemTotalR.toFixed(4)),
      smallSampleNotice: n < 30,
      qualityFlag,
    };
  });

  const cronbachAlpha =
    k > 1 && varTotal > 1e-9 ? (k / (k - 1)) * (1 - sumItemVar / varTotal) : null;

  const kpMap = new Map();
  for (const stat of itemStats) {
    const cur = kpMap.get(stat.kp) || { kp: stat.kp, full: 0, earned: 0, items: [] };
    cur.full += stat.maxScore;
    cur.earned += stat.mean;
    cur.items.push(stat.itemId);
    kpMap.set(stat.kp, cur);
  }

  const weaknessRank = Array.from(kpMap.values())
    .map((x) => ({
      kp: x.kp,
      items: x.items,
      lossRate: Number((1 - x.earned / x.full).toFixed(4)),
    }))
    .sort((a, b) => b.lossRate - a.lossRate);

  return {
    summary: {
      studentCount: n,
      itemCount: k,
      fullTotal,
      meanTotal: Number(meanTotal.toFixed(2)),
      stdTotal: Number(Math.sqrt(varTotal).toFixed(2)),
      cronbachAlpha: cronbachAlpha !== null ? Number(cronbachAlpha.toFixed(4)) : null,
    },
    itemStats,
    weaknessRank,
  };
}
