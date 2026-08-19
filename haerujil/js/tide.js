/* ============================================================================
 * tide.js — 조석 / 물때 / 천문 계산
 * ----------------------------------------------------------------------------
 * 목업 단계에서는 조화상수(harmonic constants)를 내장 값으로 근사한다.
 * 실서비스에서는 국립해양조사원(KHOA) 조석예보 API 값으로 교체한다.
 *   → providers.js 의 KhoaTideProvider 참고
 * ==========================================================================*/

const TIDE = (function () {
  'use strict';

  const D2R = Math.PI / 180;
  const SYNODIC = 29.530588853;      // 삭망월(일)
  const NEW_MOON_JD = 2451550.1;     // 2000-01-06 18:14 UTC 삭(신월)

  /* ---------------------------------------------------------------- 기본 유틸 */

  function toJD(date) {
    return date.getTime() / 86400000 + 2440587.5;
  }

  // 조화 계산의 기준 시각: 2000-01-01T00:00:00Z
  const EPOCH_MS = Date.UTC(2000, 0, 1, 0, 0, 0);

  function hoursSinceEpoch(date) {
    return (date.getTime() - EPOCH_MS) / 3600000;
  }

  /* ------------------------------------------------------------------ 월령 */

  /** 삭(신월)으로부터 경과일. 0 = 삭, 14.77 ≈ 망(보름) */
  function moonAge(date) {
    let a = (toJD(date) - NEW_MOON_JD) % SYNODIC;
    if (a < 0) a += SYNODIC;
    return a;
  }

  /** 음력 일자(근사). 1 ~ 30 */
  function lunarDay(date) {
    return Math.floor(moonAge(date)) + 1;
  }

  /** 달의 밝기 비율 0(삭) ~ 1(망). 야간 해루질에서 중요한 지표. */
  function moonIllumination(date) {
    return (1 - Math.cos(2 * Math.PI * moonAge(date) / SYNODIC)) / 2;
  }

  const MOON_ICONS = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  function moonIcon(date) {
    const idx = Math.floor((moonAge(date) / SYNODIC) * 8 + 0.5) % 8;
    return MOON_ICONS[idx];
  }
  function moonName(date) {
    const a = moonAge(date);
    if (a < 1.5 || a > SYNODIC - 1.5) return '삭(그믐달)';
    if (a < 6.5) return '초승달';
    if (a < 9.0) return '상현달';
    if (a < 13.0) return '상현망간';
    if (a < 16.5) return '보름달';
    if (a < 20.5) return '하현망간';
    if (a < 23.0) return '하현달';
    return '그믐달';
  }

  /* ------------------------------------------------------------------ 물때 */

  // 서해(7물)식 물때표. 음력 1일 = 7물, 8일 = 조금, 10일 = 1물 ...
  const MUL_TABLE = [
    '7물', '8물', '9물', '10물', '11물', '12물', '13물',
    '조금', '무시', '1물', '2물', '3물', '4물', '5물', '6물'
  ];

  /**
   * 물때 이름과 세기.
   * strength: 0(조금) ~ 1(사리). 조차의 상대 크기.
   */
  function mulddae(date) {
    const ld = lunarDay(date);
    const idx = (ld - 1) % 15;
    const name = MUL_TABLE[idx];
    // 사리(삭·망) 근처에서 1, 조금(상현·하현) 근처에서 0
    const strength = Math.abs(Math.cos(2 * Math.PI * moonAge(date) / SYNODIC));
    let label = '중조';
    if (strength > 0.72) label = '사리(대조)';
    else if (strength < 0.28) label = '조금(소조)';
    return { name: name, lunarDay: ld, strength: strength, label: label };
  }

  /* ------------------------------------------------------------- 조화 조석 */

  /**
   * 조화상수 세트.
   * amp 단위 = m, phase 단위 = deg (2000-01-01T00:00Z 기준 지각)
   * speed = 각속도 (deg/h)
   *
   * 동해안(강원)은 반일주조(M2)가 작고 일주조(K1/O1) 비중이 커서
   * 일조부등(하루 두 번의 간조 깊이가 크게 다름)이 뚜렷하다.
   */
  const CONSTITUENTS = {
    M2: { speed: 28.9841042 },  // 주태음반일주조
    S2: { speed: 30.0000000 },  // 주태양반일주조
    K1: { speed: 15.0410686 },  // 일월합성일주조
    O1: { speed: 13.9430356 }   // 주태음일주조
  };

  // S2 지각을 -140.5° 로 두면 M2-S2 맥놀이(사리/조금 주기)가 실제 삭망과 맞물린다.
  const BASE_PHASE = { M2: 0, S2: -140.5, K1: 60, O1: 20 };

  /**
   * 관측소 프리셋. amp 단위 m.
   * 강원(동해) 값은 실제 대조차 0.2~0.35m 수준을 재현하도록 잡았다.
   * ※ 목업 근사값. 실제 값은 KHOA 조화상수 API로 교체할 것.
   */
  const STATIONS = {
    'DT_0006': { name: '속초',   amp: { M2: 0.062, S2: 0.026, K1: 0.052, O1: 0.036 }, msl: 0.32 },
    'DT_0007': { name: '묵호',   amp: { M2: 0.058, S2: 0.024, K1: 0.050, O1: 0.035 }, msl: 0.31 },
    'DT_0092': { name: '강릉',   amp: { M2: 0.060, S2: 0.025, K1: 0.051, O1: 0.035 }, msl: 0.31 },
    'DT_0093': { name: '삼척',   amp: { M2: 0.056, S2: 0.023, K1: 0.049, O1: 0.034 }, msl: 0.30 },
    'DT_0094': { name: '고성',   amp: { M2: 0.064, S2: 0.027, K1: 0.053, O1: 0.036 }, msl: 0.33 },
    // 비교용 서해 관측소 — 왜 등고선 표현이 서해에서 강력한지 보여주기 위한 참고 프리셋
    'REF_WEST': { name: '태안(참고)', amp: { M2: 2.10, S2: 0.80, K1: 0.35, O1: 0.25 }, msl: 3.60 }
  };

  /**
   * 조위(m, 약최저저조면 DL 기준).
   * @param {Date} date
   * @param {string} stationId
   */
  function level(date, stationId) {
    const st = STATIONS[stationId] || STATIONS['DT_0006'];
    const t = hoursSinceEpoch(date);
    let h = st.msl;
    for (const key in CONSTITUENTS) {
      const ang = (CONSTITUENTS[key].speed * t + BASE_PHASE[key]) * D2R;
      h += st.amp[key] * Math.cos(ang);
    }
    return h;
  }

  /** 해당 관측소의 이론 최저/최고 조위 (그래프 축 스케일용) */
  function levelRange(stationId) {
    const st = STATIONS[stationId] || STATIONS['DT_0006'];
    let sum = 0;
    for (const key in st.amp) sum += st.amp[key];
    return { min: st.msl - sum, max: st.msl + sum, msl: st.msl, range: sum * 2 };
  }

  /**
   * 하루치 조위 곡선 샘플링.
   * @returns {{t:Date, h:number}[]}
   */
  function curve(dayStart, stationId, stepMin) {
    stepMin = stepMin || 10;
    const out = [];
    const n = Math.floor(24 * 60 / stepMin) + 1;
    for (let i = 0; i < n; i++) {
      const d = new Date(dayStart.getTime() + i * stepMin * 60000);
      out.push({ t: d, h: level(d, stationId) });
    }
    return out;
  }

  /**
   * 만조/간조 시각 추출. 1분 간격 샘플 후 극값 판정.
   * @returns {{type:'high'|'low', t:Date, h:number}[]}
   */
  function extremes(dayStart, stationId) {
    const step = 60000; // 1분
    const n = 24 * 60;
    const hs = new Float64Array(n + 3);
    for (let i = -1; i <= n + 1; i++) {
      hs[i + 1] = level(new Date(dayStart.getTime() + i * step), stationId);
    }
    const out = [];
    for (let i = 1; i <= n; i++) {
      const prev = hs[i], cur = hs[i + 1], next = hs[i + 2];
      if (cur > prev && cur >= next) {
        out.push({ type: 'high', t: new Date(dayStart.getTime() + i * step), h: cur });
      } else if (cur < prev && cur <= next) {
        out.push({ type: 'low', t: new Date(dayStart.getTime() + i * step), h: cur });
      }
    }
    return out;
  }

  /**
   * 물이 드나드는 방향과 속도.
   * @returns {{dir:'ebb'|'flood', rateCmPerHour:number}}
   */
  function trend(date, stationId) {
    const a = level(new Date(date.getTime() - 900000), stationId);
    const b = level(new Date(date.getTime() + 900000), stationId);
    const rate = (b - a) * 2 * 100; // cm/h
    return { dir: rate < 0 ? 'ebb' : 'flood', rateCmPerHour: rate };
  }

  /* ---------------------------------------------------------------- 일출/일몰 */

  /**
   * NOAA 태양 위치 근사.
   * @returns {{sunrise:Date|null, sunset:Date|null, civilDusk:Date|null, civilDawn:Date|null}}
   */
  function sunTimes(date, lat, lon) {
    // 해당 날짜의 "지역 달력일"을 기준으로 계산한다.
    // (브라우저 로컬 타임존 = 한국 기준이라 가정. 지역 정오를 앵커로 잡아 날짜 밀림을 막는다.)
    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
    // n = J2000(2000-01-01 12:00 UTC) 이후 경과 일수(정수). lon 은 동경 +.
    const n = Math.round(toJD(noon) + lon / 360 - 2451545.0 + 0.0008);
    const Jstar = n - lon / 360;
    const M = (357.5291 + 0.98560028 * Jstar) % 360;
    const C = 1.9148 * Math.sin(M * D2R) + 0.0200 * Math.sin(2 * M * D2R)
            + 0.0003 * Math.sin(3 * M * D2R);
    const lambda = (M + C + 180 + 102.9372) % 360;
    const Jtransit = 2451545.0 + Jstar + 0.0053 * Math.sin(M * D2R)
                   - 0.0069 * Math.sin(2 * lambda * D2R);
    const decl = Math.asin(Math.sin(lambda * D2R) * Math.sin(23.44 * D2R));

    function eventAt(angleDeg) {
      const cosW = (Math.sin(angleDeg * D2R) - Math.sin(lat * D2R) * Math.sin(decl))
                 / (Math.cos(lat * D2R) * Math.cos(decl));
      if (cosW > 1 || cosW < -1) return null;
      const w = Math.acos(cosW) / D2R;
      return w / 360; // 일 단위 반각
    }

    function jdToDate(j) {
      return new Date((j - 2440587.5) * 86400000);
    }

    const wSun = eventAt(-0.833);
    const wCivil = eventAt(-6);
    return {
      sunrise: wSun === null ? null : jdToDate(Jtransit - wSun),
      sunset: wSun === null ? null : jdToDate(Jtransit + wSun),
      civilDawn: wCivil === null ? null : jdToDate(Jtransit - wCivil),
      civilDusk: wCivil === null ? null : jdToDate(Jtransit + wCivil)
    };
  }

  /* ------------------------------------------------------- 골든타임 산출 */

  /**
   * 해루질 골든타임 = 간조 전후 ±windowH 시간.
   * nightOnly 가 true면 시민박명(civil twilight) 이후 구간만 남긴다.
   *
   * @returns {{start:Date, end:Date, low:Date, night:boolean}[]}
   */
  function goldenWindows(dayStart, stationId, opts) {
    opts = opts || {};
    const windowH = opts.windowH != null ? opts.windowH : 2;
    const lat = opts.lat != null ? opts.lat : 37.8;
    const lon = opts.lon != null ? opts.lon : 128.9;
    const sun = sunTimes(dayStart, lat, lon);

    const lows = extremes(dayStart, stationId).filter(function (e) { return e.type === 'low'; });
    return lows.map(function (e) {
      const start = new Date(e.t.getTime() - windowH * 3600000);
      const end = new Date(e.t.getTime() + windowH * 3600000);
      const isNight = sun.civilDusk && sun.civilDawn
        ? (e.t >= sun.civilDusk || e.t <= sun.civilDawn)
        : false;
      return { start: start, end: end, low: e.t, h: e.h, night: isNight };
    });
  }

  /* ------------------------------------------------------------------ export */

  return {
    STATIONS: STATIONS,
    toJD: toJD,
    moonAge: moonAge,
    lunarDay: lunarDay,
    moonIllumination: moonIllumination,
    moonIcon: moonIcon,
    moonName: moonName,
    mulddae: mulddae,
    level: level,
    levelRange: levelRange,
    curve: curve,
    extremes: extremes,
    trend: trend,
    sunTimes: sunTimes,
    goldenWindows: goldenWindows
  };
})();

if (typeof module !== 'undefined') module.exports = TIDE;
