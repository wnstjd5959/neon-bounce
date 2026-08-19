/* ============================================================================
 * score.js — 해루질 지수(0~100) 산출
 * ----------------------------------------------------------------------------
 * ★ 이 파일이 앱의 핵심 판단 로직이다. 가중치는 전부 여기 모아뒀으니
 *   현장 경험에 맞춰 WEIGHTS 만 조정하면 된다.
 *
 * 동해안 설계 원칙:
 *   서해형 앱은 "물때"가 절대 지표지만, 동해는 조차가 20~35cm에 불과해
 *   물때 단독으로는 의미가 약하다. 대신 너울(swell)이 진입 가능 여부를
 *   사실상 결정한다. 그래서 기본 가중치를 너울 > 물때 로 잡았다.
 * ==========================================================================*/

const SCORE = (function () {
  'use strict';

  /** 지표별 가중치 (합 1.0 기준으로 정규화됨) */
  const WEIGHTS = {
    swell: 0.30,     // 너울/파고 — 동해 1순위
    tide:  0.22,     // 조위 (간조 근접도)
    wind:  0.15,     // 풍속
    night: 0.13,     // 야간 여부
    moon:  0.10,     // 달 밝기 (어두울수록 유리)
    sea:   0.06,     // 수온
    rain:  0.04      // 강수확률
  };

  /**
   * 너울 런업(run-up) 보정.
   * 파고가 있으면 실제 물가 선은 조위보다 높은 위치에서 형성된다.
   * 동해에서 "조위는 빠졌는데 못 들어가는" 상황을 설명하는 값.
   *
   * @param {number} waveHeight 유의파고 m
   * @param {string} profile FIELD.PROFILES 키
   * @returns {number} 조위에 더할 보정값 m
   */
  const RUNUP_K = {
    rock: 0.45, reef: 0.38, gravel: 0.42, sand: 0.30, breakwater: 0.55, estuary: 0.25
  };
  function runup(waveHeight, profile) {
    const k = RUNUP_K[profile] != null ? RUNUP_K[profile] : 0.40;
    return Math.max(0, waveHeight) * k;
  }

  /** 체감 정선 = 조위 + 너울 런업 */
  function effectiveWaterLevel(tideLevel, waveHeight, profile) {
    return tideLevel + runup(waveHeight, profile);
  }

  /* ------------------------------------------------------------- 개별 지표 */

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /** 파고 → 0~1. 스팟의 너울 취약도(swellRisk 1~5)를 반영 */
  function swellScore(waveHeight, swellRisk) {
    // 취약한 곳일수록 허용 파고가 낮다: risk 1 → 1.6m, risk 5 → 0.6m 에서 0점
    const limit = 1.75 - (swellRisk - 1) * 0.28;
    return clamp01(1 - waveHeight / limit);
  }

  /** 조위 → 0~1. 그날 최저~최고 범위에서 낮을수록 1 */
  function tideScore(level, range, tideDep) {
    const span = Math.max(0.02, range.max - range.min);
    const pos = clamp01((level - range.min) / span);   // 0 = 최저
    const raw = 1 - pos;
    // 물때 의존도가 낮은 포인트(방파제 등)는 조위 영향을 줄인다
    const dep = clamp01((tideDep - 1) / 4);
    return raw * dep + 0.5 * (1 - dep);
  }

  /** 풍속 m/s → 0~1 */
  function windScore(windSpeed) {
    return clamp01(1 - Math.max(0, windSpeed - 2) / 9);
  }

  /** 달 밝기 0~1 → 0~1 (어두울수록 고득점). 낮에는 영향 없음 */
  function moonScore(illum, isNight) {
    if (!isNight) return 0.5;
    return clamp01(1 - illum * 0.85);
  }

  /** 수온 → 0~1. 15~24℃ 최적 */
  function seaScore(seaTemp) {
    if (seaTemp >= 15 && seaTemp <= 24) return 1;
    if (seaTemp < 15) return clamp01(1 - (15 - seaTemp) / 9);
    return clamp01(1 - (seaTemp - 24) / 6);
  }

  function rainScore(rainProb) {
    return clamp01(1 - rainProb / 100);
  }

  /* -------------------------------------------------------------- 종합 산출 */

  const GRADES = [
    { min: 82, grade: 'S', label: '최상', color: '#3ddc97', msg: '조건이 다 맞았다. 나갈 만하다.' },
    { min: 66, grade: 'A', label: '좋음', color: '#5ee7c8', msg: '무난하게 진행 가능한 조건.' },
    { min: 50, grade: 'B', label: '보통', color: '#4fd2ff', msg: '가능은 하지만 기대치는 낮춰라.' },
    { min: 34, grade: 'C', label: '나쁨', color: '#ffb020', msg: '숙련자만. 진입 전 현장 확인 필수.' },
    { min: 0,  grade: 'D', label: '위험', color: '#ff5470', msg: '들어가지 마라. 다음 물때를 노려라.' }
  ];

  function gradeOf(v) {
    for (let i = 0; i < GRADES.length; i++) if (v >= GRADES[i].min) return GRADES[i];
    return GRADES[GRADES.length - 1];
  }

  /**
   * @param {object} ctx
   *   spot        DATA.SPOTS 항목
   *   tideLevel   현재 조위 m
   *   tideRange   {min,max}
   *   weather     {waveHeight, windSpeed, seaTemp, rainProb}
   *   isNight     시민박명 이후 여부
   *   moonIllum   0~1
   * @returns {{total:number, grade:object, parts:object, effLevel:number, runup:number}}
   */
  function evaluate(ctx) {
    const w = ctx.weather || {};
    const parts = {
      swell: swellScore(w.waveHeight != null ? w.waveHeight : 0.5, ctx.spot.swellRisk),
      tide:  tideScore(ctx.tideLevel, ctx.tideRange, ctx.spot.tideDep),
      wind:  windScore(w.windSpeed != null ? w.windSpeed : 3),
      night: ctx.isNight ? 1 : 0.35,
      moon:  moonScore(ctx.moonIllum, ctx.isNight),
      sea:   seaScore(w.seaTemp != null ? w.seaTemp : 18),
      rain:  rainScore(w.rainProb != null ? w.rainProb : 10)
    };

    let total = 0, norm = 0;
    for (const k in WEIGHTS) {
      total += parts[k] * WEIGHTS[k];
      norm += WEIGHTS[k];
    }
    total = Math.round((total / norm) * 100);

    // 안전 하드캡: 파고가 위험 수준이면 등급 상한을 강제로 내린다
    const wave = w.waveHeight != null ? w.waveHeight : 0;
    if (wave >= 1.5) total = Math.min(total, 30);
    else if (wave >= 1.0) total = Math.min(total, 48);

    const r = runup(wave, ctx.spot.profile);
    return {
      total: total,
      grade: gradeOf(total),
      parts: parts,
      runup: r,
      effLevel: ctx.tideLevel + r
    };
  }

  /** 지표별 한 줄 진단 — 점수가 낮은 순으로 반환 */
  const PART_LABEL = {
    swell: '너울·파고', tide: '조위', wind: '바람', night: '시간대',
    moon: '달빛', sea: '수온', rain: '강수'
  };
  function diagnose(result, limit) {
    return Object.keys(result.parts)
      .map(function (k) { return { key: k, label: PART_LABEL[k], v: result.parts[k] }; })
      .sort(function (a, b) { return a.v - b.v; })
      .slice(0, limit || 3);
  }

  return {
    WEIGHTS: WEIGHTS,
    RUNUP_K: RUNUP_K,
    PART_LABEL: PART_LABEL,
    GRADES: GRADES,
    runup: runup,
    effectiveWaterLevel: effectiveWaterLevel,
    evaluate: evaluate,
    diagnose: diagnose,
    gradeOf: gradeOf
  };
})();

if (typeof module !== 'undefined') module.exports = SCORE;
