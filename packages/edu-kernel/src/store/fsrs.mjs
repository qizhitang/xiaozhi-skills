// packages/edu-kernel/src/store/fsrs.mjs
// FSRS-6（21参数生产标准版）确定性记忆动力学调度器 + K12 学科遗忘斜率预设档与个人自适应拟合钩子

export const FSRS6_DEFAULT_WEIGHTS = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
  0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
  0.1542,
]);

export const FSRS6_SUBJECT_PRESETS = Object.freeze({
  declarative_verbatim: Object.freeze({
    presetId: "declarative_verbatim",
    label: "陈述性逐字记忆档（古诗文默写/英语拼写/史地年代/化学方程式）",
    w20: 0.215,
    weights: Object.freeze([...FSRS6_DEFAULT_WEIGHTS.slice(0, 20), 0.215]),
  }),
  balanced_hybrid: Object.freeze({
    presetId: "balanced_hybrid",
    label: "综合理解辨析档（语篇阅读/语法辨析/生物概念网络）",
    w20: 0.1542,
    weights: FSRS6_DEFAULT_WEIGHTS,
  }),
  procedural_reasoning: Object.freeze({
    presetId: "procedural_reasoning",
    label: "程序性数理推导档（数学压轴模型/物理受力与电磁建模）",
    w20: 0.108,
    weights: Object.freeze([...FSRS6_DEFAULT_WEIGHTS.slice(0, 20), 0.108]),
  }),
});

export function getWeightsForSubject(subject = "", domainHint = "") {
  const s = String(subject).toLowerCase();
  const h = String(domainHint).toLowerCase();
  if (
    ["vocab", "recitation", "dictation", "notation", "memorization"].some((k) => h.includes(k)) ||
    ["history", "english_vocab", "chinese_classical"].includes(s)
  ) {
    return [...FSRS6_SUBJECT_PRESETS.declarative_verbatim.weights];
  }
  if (["math", "physics"].includes(s)) {
    return [...FSRS6_SUBJECT_PRESETS.procedural_reasoning.weights];
  }
  if (["english", "chinese", "chemistry"].includes(s) && /默写|词汇|单词|方程式|古文/.test(h)) {
    return [...FSRS6_SUBJECT_PRESETS.declarative_verbatim.weights];
  }
  return [...FSRS6_SUBJECT_PRESETS.balanced_hybrid.weights];
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function curveFactor(w20 = FSRS6_DEFAULT_WEIGHTS[20]) {
  return Math.pow(0.9, -1 / w20) - 1;
}

export function retrievabilityFsrs6(elapsedDays, stability, w = FSRS6_DEFAULT_WEIGHTS) {
  if (stability <= 0) return 0;
  const w20 = w[20];
  const factor = curveFactor(w20);
  return Math.pow(1 + (factor * Math.max(0, elapsedDays)) / stability, -w20);
}

export function nextIntervalDaysFsrs6(stability, desiredRetention = 0.90, maxInterval = 180, w = FSRS6_DEFAULT_WEIGHTS) {
  const w20 = w[20];
  const factor = curveFactor(w20);
  const raw = (stability / factor) * (Math.pow(desiredRetention, -1 / w20) - 1);
  return clamp(Math.round(raw), 1, maxInterval);
}

export function fitPersonalizedW20(reviewLogs = [], baseWeights = FSRS6_DEFAULT_WEIGHTS) {
  const priorW20 = baseWeights[20] ?? FSRS6_DEFAULT_WEIGHTS[20];
  const valid = (reviewLogs || []).filter(
    (r) => r && typeof r.elapsedDays === "number" && r.elapsedDays >= 1 && r.stability > 0
  );
  if (valid.length === 0) {
    return { w20: priorW20, sampleCount: 0, shrunkTowardPrior: true, weights: [...baseWeights.slice(0, 20), priorW20] };
  }

  let bestW20 = priorW20;
  let bestLoss = Infinity;
  const regLambda = 4.0;

  for (let cand = 0.06; cand <= 0.3601; cand += 0.002) {
    let nll = 0;
    const trialW = [...baseWeights.slice(0, 20), cand];
    for (const item of valid) {
      const p = clamp(retrievabilityFsrs6(item.elapsedDays, item.stability, trialW), 1e-6, 1 - 1e-6);
      const y = item.recalled ? 1 : 0;
      nll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    }
    const totalLoss = nll + regLambda * Math.pow(cand - priorW20, 2);
    if (totalLoss < bestLoss) {
      bestLoss = totalLoss;
      bestW20 = cand;
    }
  }

  const alpha = Math.min(1, valid.length / 20);
  const blended = Number((alpha * bestW20 + (1 - alpha) * priorW20).toFixed(4));
  return {
    w20: blended,
    sampleCount: valid.length,
    shrunkTowardPrior: valid.length < 20,
    weights: [...baseWeights.slice(0, 20), blended],
  };
}

function initialDifficulty(rating, w) {
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

export function updateFsrs6Card(prev, rating, nowInput = new Date(), opts = {}) {
  if (![1, 2, 3, 4].includes(rating)) {
    throw new Error(`E_INVALID_INPUT: rating 必须为 1|2|3|4，收到 ${rating}`);
  }
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const w = opts.weights?.length === 21 ? opts.weights : FSRS6_DEFAULT_WEIGHTS;
  const desiredRetention = opts.desiredRetention ?? 0.90;
  const maxInterval = opts.maxInterval ?? 180;
  const nowIso = now.toISOString();

  if (!prev || prev.reps === 0) {
    const s0 = clamp(w[rating - 1], 0.05, maxInterval);
    const d0 = initialDifficulty(rating, w);
    const interval = rating === 1 ? 1 : nextIntervalDaysFsrs6(s0, desiredRetention, maxInterval, w);
    const nextDate = new Date(now.getTime() + interval * 86400000).toISOString().slice(0, 10);
    return {
      schedulerVersion: "fsrs-6",
      w20: w[20],
      stability: Number(s0.toFixed(4)),
      difficulty: Number(d0.toFixed(4)),
      reps: 1,
      lapses: rating === 1 ? 1 : 0,
      state: rating === 1 ? 1 : 2,
      lastReview: nowIso,
      nextReviewDate: nextDate,
    };
  }

  const lastMs = new Date(prev.lastReview).getTime();
  const elapsedDays = Math.max(0, (now.getTime() - lastMs) / 86400000);

  const d0Easy = initialDifficulty(4, w);
  const deltaD = -w[6] * (rating - 3);
  const dPrime = prev.difficulty + deltaD * ((10 - prev.difficulty) / 9);
  const nextD = clamp(w[7] * d0Easy + (1 - w[7]) * dPrime, 1, 10);

  let nextS;
  let lapses = prev.lapses;
  let state = prev.state;

  if (elapsedDays < 1) {
    let sInc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(prev.stability, -w[19]);
    if (rating >= 2) sInc = Math.max(1, sInc);
    nextS = prev.stability * sInc;
    if (rating === 1) { lapses += 1; state = 3; } else { state = 2; }
  } else {
    const r = retrievabilityFsrs6(elapsedDays, prev.stability, w);
    if (rating === 1) {
      lapses += 1;
      state = 3;
      const sFail = w[11] * Math.pow(nextD, -w[12]) * (Math.pow(prev.stability + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
      nextS = Math.min(prev.stability, sFail);
    } else {
      state = 2;
      const hardPenalty = rating === 2 ? w[15] : 1;
      const easyBonus = rating === 4 ? w[16] : 1;
      const growth = 1 + Math.exp(w[8]) * (11 - nextD) * Math.pow(prev.stability, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hardPenalty * easyBonus;
      nextS = prev.stability * growth;
    }
  }

  nextS = clamp(nextS, 0.05, 365);
  const interval = rating === 1 ? 1 : nextIntervalDaysFsrs6(nextS, desiredRetention, maxInterval, w);
  const nextDate = new Date(now.getTime() + interval * 86400000).toISOString().slice(0, 10);

  return {
    schedulerVersion: "fsrs-6",
    w20: w[20],
    stability: Number(nextS.toFixed(4)),
    difficulty: Number(nextD.toFixed(4)),
    reps: prev.reps + 1,
    lapses,
    state,
    lastReview: nowIso,
    nextReviewDate: nextDate,
  };
}

export function migrateWeightsToFsrs6(legacyWeights) {
  if (!Array.isArray(legacyWeights)) return [...FSRS6_DEFAULT_WEIGHTS];
  if (legacyWeights.length === 21) return [...legacyWeights];
  if (legacyWeights.length === 19) return [...legacyWeights, 0.0, 0.5];
  return [...FSRS6_DEFAULT_WEIGHTS];
}
