/* ============================================================================
 * providers.js — 외부 데이터 어댑터 레이어
 * ----------------------------------------------------------------------------
 * 목업은 Mock* 구현으로 동작하고, 실서비스에서는 같은 인터페이스의
 * Khoa* / Kma* 구현으로 갈아끼우기만 하면 된다.
 *
 *   Providers.use({ tide: new KhoaTideProvider(KEY), weather: new KmaWeatherProvider(KEY) })
 *
 * 모든 메서드는 Promise 를 반환한다.
 * ==========================================================================*/

const Providers = (function () {
  'use strict';

  /* ================================================================== 공통 */

  function seeded(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return function () {
      h += 0x6D2B79F5;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ymd(date) {
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return date.getFullYear() + p(date.getMonth() + 1) + p(date.getDate());
  }

  /* ====================================================== 기상청 격자 변환 */

  /**
   * 위경도 → 기상청 단기예보 격자(nx, ny). Lambert Conformal Conic.
   * 실서비스에서 getVilageFcst 호출 시 필수.
   */
  function latLonToKmaGrid(lat, lon) {
    const RE = 6371.00877, GRID = 5.0;
    const SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0;
    const XO = 43, YO = 136;
    const DEGRAD = Math.PI / 180.0;

    const re = RE / GRID;
    const slat1 = SLAT1 * DEGRAD, slat2 = SLAT2 * DEGRAD;
    const olon = OLON * DEGRAD, olat = OLAT * DEGRAD;

    let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
    let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sf = Math.pow(sf, sn) * Math.cos(slat1) / sn;
    let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
    ro = re * sf / Math.pow(ro, sn);

    let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
    ra = re * sf / Math.pow(ra, sn);
    let theta = lon * DEGRAD - olon;
    if (theta > Math.PI) theta -= 2 * Math.PI;
    if (theta < -Math.PI) theta += 2 * Math.PI;
    theta *= sn;

    return {
      nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
      ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5)
    };
  }

  /* ============================================================ 조석 provider */

  /** 내장 조화상수로 계산하는 목업 조석 provider */
  function MockTideProvider() {}
  MockTideProvider.prototype.id = 'mock';
  MockTideProvider.prototype.label = '내장 조화상수 (목업)';

  MockTideProvider.prototype.day = function (dayStart, stationId) {
    return Promise.resolve({
      station: stationId,
      curve: TIDE.curve(dayStart, stationId, 10),
      extremes: TIDE.extremes(dayStart, stationId),
      range: TIDE.levelRange(stationId),
      source: this.label
    });
  };

  /**
   * 국립해양조사원(KHOA) 바다누리 해양정보 OpenAPI 연동 스텁.
   *
   *   조석예보  GET /api/oceangrid/tideObsPreTab/search.do
   *   실시간조위 GET /api/oceangrid/tideObsRecent/search.do
   *   수온       GET /api/oceangrid/tideObsTemp/search.do
   *   파라미터: ServiceKey, ObsCode(DT_0006 등), Date(YYYYMMDD), ResultType=json
   *
   * ※ CORS 미허용이라 실서비스에서는 서버 프록시를 경유해야 한다.
   */
  function KhoaTideProvider(apiKey, baseUrl) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl || '/api/khoa';   // 서버 프록시 경로
  }
  KhoaTideProvider.prototype.id = 'khoa';
  KhoaTideProvider.prototype.label = '국립해양조사원 조석예보';

  KhoaTideProvider.prototype.day = function (dayStart, stationId) {
    const url = this.baseUrl + '/tideObsPreTab/search.do'
      + '?ServiceKey=' + encodeURIComponent(this.apiKey)
      + '&ObsCode=' + encodeURIComponent(stationId)
      + '&Date=' + ymd(dayStart)
      + '&ResultType=json';
    return fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (json) {
        // TODO: json.result.data → {curve, extremes} 정규화
        // 응답 예: [{ tph_time:"2026-08-19 03:12:00", tph_level:"32", hl_code:"저조" }, ...]
        return normalizeKhoa(json, dayStart, stationId);
      });
  };

  function normalizeKhoa(json, dayStart, stationId) {
    const rows = (json && json.result && json.result.data) || [];
    const extremes = rows.map(function (r) {
      return {
        type: /저조/.test(r.hl_code) ? 'low' : 'high',
        t: new Date(r.tph_time.replace(' ', 'T') + '+09:00'),
        h: parseFloat(r.tph_level) / 100     // cm → m
      };
    });
    // KHOA 조석예보는 극값만 준다. 사이 구간은 조화 보간으로 채운다.
    return {
      station: stationId,
      curve: TIDE.curve(dayStart, stationId, 10),
      extremes: extremes.length ? extremes : TIDE.extremes(dayStart, stationId),
      range: TIDE.levelRange(stationId),
      source: '국립해양조사원'
    };
  }

  /* ============================================================ 기상 provider */

  const SKY = ['맑음', '구름조금', '구름많음', '흐림'];
  const WIND_DIR = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];

  /** 결정론적 목업 기상 — 같은 날짜·포인트면 항상 같은 값 */
  function MockWeatherProvider() {}
  MockWeatherProvider.prototype.id = 'mock';
  MockWeatherProvider.prototype.label = '목업 기상 (랜덤 시드)';

  MockWeatherProvider.prototype.day = function (dayStart, lat, lon) {
    const rnd = seeded(ymd(dayStart) + ':' + lat.toFixed(2) + ':' + lon.toFixed(2));
    const month = dayStart.getMonth() + 1;

    // 동해안 월별 기온/수온 기후값 근사
    const airBase = [2, 3, 7, 13, 17, 21, 24, 25, 21, 16, 10, 4][month - 1];
    const seaBase = [9, 8, 9, 11, 14, 17, 21, 23, 22, 19, 15, 11][month - 1];

    const swellSeed = rnd();
    const baseWave = 0.25 + swellSeed * 1.35;      // 유의파고 m
    const windSeed = rnd();
    const baseWind = 1.5 + windSeed * 8.0;         // m/s
    const dirIdx = Math.floor(rnd() * 8);
    const skyIdx = Math.floor(rnd() * 4);
    const rain = Math.floor(rnd() * 4) * 10 + (skyIdx === 3 ? 20 : 0);

    const hours = [];
    for (let h = 0; h < 24; h++) {
      const diurnal = Math.sin((h - 9) / 24 * 2 * Math.PI);
      hours.push({
        t: new Date(dayStart.getTime() + h * 3600000),
        airTemp: +(airBase + diurnal * 4.5 + (rnd() - 0.5) * 1.2).toFixed(1),
        seaTemp: +(seaBase + diurnal * 0.6 + (rnd() - 0.5) * 0.4).toFixed(1),
        windSpeed: +(baseWind * (0.75 + 0.35 * Math.sin(h / 24 * 2 * Math.PI + 1)) + (rnd() - 0.5)).toFixed(1),
        windDir: WIND_DIR[(dirIdx + (rnd() < 0.15 ? 1 : 0)) % 8],
        waveHeight: +(baseWave * (0.8 + 0.3 * Math.sin(h / 24 * 2 * Math.PI + 2)) + (rnd() - 0.5) * 0.12).toFixed(2),
        wavePeriod: +(4 + swellSeed * 4 + (rnd() - 0.5)).toFixed(1),
        sky: SKY[skyIdx],
        rainProb: Math.min(90, Math.max(0, rain + Math.floor((rnd() - 0.5) * 20))),
        visibility: +(6 + rnd() * 14).toFixed(1)
      });
    }
    return Promise.resolve({ hours: hours, source: this.label, mock: true });
  };

  /**
   * 기상청 단기예보 API 연동 스텁.
   *
   *   GET /1360000/VilageFcstInfoService_2.0/getVilageFcst
   *     ?serviceKey=&numOfRows=1000&pageNo=1&dataType=JSON
   *     &base_date=YYYYMMDD&base_time=0200&nx=&ny=
   *
   * 파고(WAV)·해상 항목은 해상예보(getMidSeaFcst) 또는
   * KHOA 해양예보/부이 관측으로 보완한다.
   */
  function KmaWeatherProvider(apiKey, baseUrl) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl || '/api/kma';
  }
  KmaWeatherProvider.prototype.id = 'kma';
  KmaWeatherProvider.prototype.label = '기상청 단기예보';

  KmaWeatherProvider.prototype.day = function (dayStart, lat, lon) {
    const g = latLonToKmaGrid(lat, lon);
    const url = this.baseUrl + '/getVilageFcst'
      + '?serviceKey=' + encodeURIComponent(this.apiKey)
      + '&numOfRows=1000&pageNo=1&dataType=JSON'
      + '&base_date=' + ymd(dayStart) + '&base_time=0200'
      + '&nx=' + g.nx + '&ny=' + g.ny;
    return fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (json) {
        // TODO: response.body.items.item 의 category(TMP/WSD/VEC/WAV/SKY/POP)를
        //       시간별 객체로 피벗
        return { hours: pivotKma(json, dayStart), source: 'KMA 단기예보', mock: false };
      });
  };

  function pivotKma(json, dayStart) {
    const items = (json && json.response && json.response.body
      && json.response.body.items && json.response.body.items.item) || [];
    const byHour = {};
    items.forEach(function (it) {
      const h = parseInt(it.fcstTime.slice(0, 2), 10);
      byHour[h] = byHour[h] || { t: new Date(dayStart.getTime() + h * 3600000) };
      const v = parseFloat(it.fcstValue);
      switch (it.category) {
        case 'TMP': byHour[h].airTemp = v; break;
        case 'WSD': byHour[h].windSpeed = v; break;
        case 'VEC': byHour[h].windDir = WIND_DIR[Math.round(v / 45) % 8]; break;
        case 'WAV': byHour[h].waveHeight = v; break;
        case 'POP': byHour[h].rainProb = v; break;
        case 'SKY': byHour[h].sky = SKY[Math.min(3, Math.max(0, Math.round(v) - 1))]; break;
      }
    });
    return Object.keys(byHour).sort(function (a, b) { return a - b; })
      .map(function (k) { return byHour[k]; });
  }

  /* ========================================================== 규정 provider */

  /**
   * 금어기·금지체장. 목업은 data.js 의 SPECIES 표를 그대로 반환한다.
   * 실서비스: 공공데이터포털 「수산자원관리법 금어기·금지체장」 오픈API
   */
  function MockRegulationProvider() {}
  MockRegulationProvider.prototype.forSpecies = function (keys, date) {
    const month = date.getMonth() + 1, day = date.getDate();
    return Promise.resolve(keys.map(function (k) {
      const sp = DATA.SPECIES[k];
      let banned = false;
      // 대문어 강원 금어기 5.16~6.30 만 실제 판정
      if (k === 'octopus') {
        banned = (month === 5 && day >= 16) || month === 6;
      }
      return {
        key: k, name: sp.name, icon: sp.icon,
        ban: sp.ban, size: sp.size, status: sp.status, bannedNow: banned
      };
    }));
  };

  /* ================================================================ 레지스트리 */

  const state = {
    tide: new MockTideProvider(),
    weather: new MockWeatherProvider(),
    regulation: new MockRegulationProvider()
  };

  function use(next) {
    for (const k in next) if (next[k]) state[k] = next[k];
    return state;
  }

  return {
    use: use,
    get tide() { return state.tide; },
    get weather() { return state.weather; },
    get regulation() { return state.regulation; },
    latLonToKmaGrid: latLonToKmaGrid,
    MockTideProvider: MockTideProvider,
    KhoaTideProvider: KhoaTideProvider,
    MockWeatherProvider: MockWeatherProvider,
    KmaWeatherProvider: KmaWeatherProvider,
    MockRegulationProvider: MockRegulationProvider
  };
})();

if (typeof module !== 'undefined') module.exports = Providers;
