// packages/edu-kernel/src/store/fsrs.mjs
// FSRS-6（21参数生产标准版）确定性记忆动力学调度器
// 参考规范：https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm

export const FSRS6_DEFAULT_WEIGHTS = Object.freeze([
  0.212,  // w[0]: Initial stability for Again (G=1)
  1.2931, // w[1]: Initial stability for Hard  (G=2)
  2.3065, // w[2]: Initial stability for Good  (G=3)
  8.2956, // w[3]: Initial stability for Easy  (G=4)
  6.4133, // w[4]: Initial difficulty anchor D_0(1)
  0.8334, // w[5]: Initial difficulty exponent
  3.0194, // w[6]: Difficulty delta step
  0.001,  // w[7]: Mean reversion weight toward D_0(4)
  1.8722, // w[8]: Recall stability growth base exponent
  0.1666, // w[9]: Stability saturation power
  0.796,  // w[10]: Spacing effect (1 - R) exponent
  1.4835, // w[11]: Post-lapse stability base
  0.0614, // w[12]: Post-lapse difficulty power
  0.2629, // w[13]: Post-lapse prior stability power
  1.6483, // w[14]: Post-lapse (1 - R) exponent
  0.6014, // w[15]: Hard penalty multiplier (< 1)
  1.8729, // w[16]: Easy bonus multiplier (> 1)
  0.5425, // w[17]: Same-day review grade slope
  0.0912, // w[18]: Same-day review grade offset
  0.0658, // w[19]: Same-day review stability damping exponent
  0.1542, // w[20]: Trainable forgetting curve decay
]);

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

export function nextIntervalDaysFsrs6(
  stability,
  desiredRetention = 0.90,
  maxInterval = 180,
  w = FSRS6_DEFAULT_WEIGHTS
) {
  const w20 = w[20];
  const factor = curveFactor(w20);
  const raw = (stability / factor) * (Math.pow(desiredRetention, -1 / w20) - 1);
  return clamp(Math.round(raw), 1, maxInterval);
}

function initialDifficulty(rating, w) {
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

/**
 * FSRS-6 核心卡片状态更新函数（原生支持同日同构变式巩固与跨日正式间隔复习）
 * @param {object|null} prev - 既有 fsrsState，首次录入传 null
 * @param {1|2|3|4} rating - 1=Again, 2=Hard, 3=Good, 4=Easy
 * @param {Date|string} nowInput - 当前复习时间
 * @param {object} opts - 可选 { desiredRetention, maxInterval, weights }
 */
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
    // FSRS-6 同日短时变式巩固更新（elapsedDays < 1）
    let sInc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(prev.stability, -w[19]);
    if (rating >= 2) {
      sInc = Math.max(1, sInc);
    }
    nextS = prev.stability * sInc;
    if (rating === 1) {
      lapses += 1;
      state = 3;
    } else {
      state = 2;
    }
  } else {
    const r = retrievabilityFsrs6(elapsedDays, prev.stability, w);
    if (rating === 1) {
      lapses += 1;
      state = 3;
      const sFail =
        w[11] *
        Math.pow(nextD, -w[12]) *
        (Math.pow(prev.stability + 1, w[13]) - 1) *
        Math.exp(w[14] * (1 - r));
      nextS = Math.min(prev.stability, sFail);
    } else {
      state = 2;
      const hardPenalty = rating === 2 ? w[15] : 1;
      const easyBonus = rating === 4 ? w[16] : 1;
      const growth =
        1 +
        Math.exp(w[8]) *
          (11 - nextD) *
          Math.pow(prev.stability, -w[9]) *
          (Math.exp(w[10] * (1 - r)) - 1) *
          hardPenalty *
          easyBonus;
      nextS = prev.stability * growth;
    }
  }

  nextS = clamp(nextS, 0.05, 365);
  const interval = rating === 1 ? 1 : nextIntervalDaysFsrs6(nextS, desiredRetention, maxInterval, w);
  const nextDate = new Date(now.getTime() + interval * 86400000).toISOString().slice(0, 10);

  return {
    schedulerVersion: "fsrs-6",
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
