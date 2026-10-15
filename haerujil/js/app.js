/* ============================================================================
 * app.js — 상태 관리 · UI 바인딩 · 하단 조석 스크러버
 * ==========================================================================*/

(function () {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  const hm = function (d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const cm = function (m) { return Math.round(m * 100) + 'cm'; };

  /* ================================================================== 상태 */

  const st = {
    dayStart: null,
    now: null,
    sigungu: 'all',
    selected: null,
    spotObj: null,
    mode: 'wide',
    exag: 1,
    contourStepH: 2,
    playing: false,
    pulse: 0,
    hoverSpot: null,
    hoverCoop: null,
    layers: { contour: true, hourly: true, coop: true, spots: true },

    tide: null,          // {curve, extremes, range}
    weatherBySpot: {},   // spotId -> hours[]
    spots: [],           // [{spot, result}]
    sun: null,
    golden: [],
    effLevel: 0,
    mslDisplay: 0.32
  };

  /* -------------------------------------------------------- 파생 계산 헬퍼 */

  st.dayKey = '';

  /** 특정 시각의 기상 (선택 포인트 기준, 시간 보간) */
  st.weatherAt = function (t, spotId) {
    const hours = st.weatherBySpot[spotId || st.selected];
    if (!hours || !hours.length) return { waveHeight: 0.4, windSpeed: 3, seaTemp: 18, rainProb: 0 };
    const f = (t - st.dayStart) / 3600000;
    const i = Math.max(0, Math.min(hours.length - 1, Math.floor(f)));
    const j = Math.min(hours.length - 1, i + 1);
    const k = Math.max(0, Math.min(1, f - i));
    const a = hours[i], b = hours[j];
    const lerp = function (p) { return a[p] + (b[p] - a[p]) * k; };
    return {
      t: t,
      airTemp: lerp('airTemp'), seaTemp: lerp('seaTemp'),
      windSpeed: lerp('windSpeed'), windDir: a.windDir,
      waveHeight: lerp('waveHeight'), wavePeriod: lerp('wavePeriod'),
      sky: a.sky, rainProb: lerp('rainProb'), visibility: lerp('visibility')
    };
  };

  /** 체감 정선 = 조위 + 너울 런업 */
  st.effLevelAt = function (t, wx) {
    const station = st.spotObj ? st.spotObj.station : 'DT_0006';
    const profile = st.spotObj ? st.spotObj.profile : 'rock';
    const w = wx || st.weatherAt(t);
    return TIDE.level(t, station) + SCORE.runup(w.waveHeight, profile);
  };

  /** 조위(m) → 지형과 비교할 표시 표고(시각화 과장 적용) */
  st.toDisplayElev = function (level) {
    return st.mslDisplay + (level - st.mslDisplay) * st.exag;
  };

  st.isNight = function (t) {
    if (!st.sun || !st.sun.civilDusk || !st.sun.civilDawn) return false;
    return t >= st.sun.civilDusk || t <= st.sun.civilDawn;
  };

  /* ================================================================ 렌더러 */

  let R = null;
  let tideCv = null, tideCtx = null, tideDpr = 1;

  /* ================================================================== 로딩 */

  function localMidnight(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }

  function visibleSpots() {
    return DATA.SPOTS.filter(function (s) {
      return st.sigungu === 'all' || s.sigungu === st.sigungu;
    });
  }

  function load() {
    st.dayKey = st.dayStart.toDateString();
    const list = visibleSpots();
    const anchor = st.spotObj || list[0] || DATA.SPOTS[0];
    const station = anchor.station;

    st.sun = TIDE.sunTimes(st.dayStart, anchor.lat, anchor.lon);
    st.golden = TIDE.goldenWindows(st.dayStart, station, {
      windowH: 2, lat: anchor.lat, lon: anchor.lon
    });

    return Promise.all([
      Providers.tide.day(st.dayStart, station),
      Promise.all(DATA.SPOTS.map(function (s) {
        return Providers.weather.day(st.dayStart, s.lat, s.lon)
          .then(function (w) { st.weatherBySpot[s.id] = w.hours; return w; });
      }))
    ]).then(function (res) {
      st.tide = res[0];
      st.mslDisplay = st.tide.range.msl;
      recompute();
    });
  }

  /** 현재 시각 기준으로 모든 포인트 점수 재계산 */
  function recompute() {
    const night = st.isNight(st.now);
    const illum = TIDE.moonIllumination(st.now);

    st.spots = visibleSpots().map(function (s) {
      const wx = st.weatherAt(st.now, s.id);
      const range = TIDE.levelRange(s.station);
      const level = TIDE.level(st.now, s.station);
      const result = SCORE.evaluate({
        spot: s, tideLevel: level, tideRange: range,
        weather: wx, isNight: night, moonIllum: illum
      });
      return { spot: s, result: result, wx: wx, level: level };
    }).sort(function (a, b) { return b.result.total - a.result.total; });

    if (st.spotObj) {
      const wx = st.weatherAt(st.now, st.spotObj.id);
      st.effLevel = st.effLevelAt(st.now, wx);
    } else {
      st.effLevel = TIDE.level(st.now, 'DT_0006');
    }
  }

  /* ================================================================ UI 렌더 */

  function renderAll() {
    renderSummary();
    renderSpotList();
    renderCourses();
    renderNowBox();
    renderDetail();
    drawTideStrip();
  }

  /* ------------------------------------------------------------ 물때 요약 */

  function renderSummary() {
    const md = TIDE.mulddae(st.now);
    const rng = st.tide.range;
    const ext = st.tide.extremes;

    $('#mulName').textContent = md.name;
    $('#mulSub').textContent = md.label.split('(')[0];
    $('#lunar').textContent = '음력 ' + md.lunarDay + '일';
    $('#moonInfo').textContent = TIDE.moonIcon(st.now) + ' ' + TIDE.moonName(st.now)
      + ' · 밝기 ' + Math.round(TIDE.moonIllumination(st.now) * 100) + '%';
    $('#rangeInfo').textContent = cm(rng.range) + ' (대조차)';
    $('#sunInfo').textContent = (st.sun.sunrise ? hm(st.sun.sunrise) : '-')
      + ' / ' + (st.sun.sunset ? hm(st.sun.sunset) : '-');

    const lows = ext.filter(function (e) { return e.type === 'low'; }).slice(0, 2);
    const highs = ext.filter(function (e) { return e.type === 'high'; }).slice(0, 2);
    let html = '';
    lows.forEach(function (e) {
      html += '<div class="hl-item low"><div class="k">간조</div>'
        + '<div class="v">' + hm(e.t) + '</div><div class="h">' + cm(e.h) + '</div></div>';
    });
    highs.forEach(function (e) {
      html += '<div class="hl-item high"><div class="k">만조</div>'
        + '<div class="v">' + hm(e.t) + '</div><div class="h">' + cm(e.h) + '</div></div>';
    });
    $('#hlList').innerHTML = html;

    // 기상 (선택 포인트 or 목록 1위)
    const ref = st.spotObj || (st.spots[0] && st.spots[0].spot) || DATA.SPOTS[0];
    const wx = st.weatherAt(st.now, ref.id);
    const cells = [
      { ic: '🌊', v: wx.waveHeight.toFixed(1) + 'm', k: '유의파고',
        cls: wx.waveHeight >= 1.5 ? 'bad' : wx.waveHeight >= 1.0 ? 'warn' : '' },
      { ic: '💨', v: wx.windSpeed.toFixed(1), k: wx.windDir + '풍 m/s',
        cls: wx.windSpeed >= 9 ? 'bad' : wx.windSpeed >= 6 ? 'warn' : '' },
      { ic: '🌡️', v: wx.airTemp.toFixed(0) + '°', k: '기온', cls: '' },
      { ic: '🧊', v: wx.seaTemp.toFixed(1) + '°', k: '수온',
        cls: wx.seaTemp < 13 ? 'warn' : '' },
      { ic: '☁️', v: wx.sky, k: '하늘', cls: '' },
      { ic: '☔', v: Math.round(wx.rainProb) + '%', k: '강수확률',
        cls: wx.rainProb >= 60 ? 'warn' : '' }
    ];
    $('#wxGrid').innerHTML = cells.map(function (c) {
      return '<div class="wx ' + c.cls + '"><div class="ic">' + c.ic + '</div>'
        + '<div class="v">' + c.v + '</div><div class="k">' + c.k + '</div></div>';
    }).join('');
    $('#wxRef').textContent = ref.name + ' 기준';
  }

  /* ------------------------------------------------------------ 포인트 목록 */

  function renderSpotList() {
    $('#spotCount').textContent = st.spots.length + '곳';
    $('#spotList').innerHTML = st.spots.map(function (item, i) {
      const s = item.spot, r = item.result;
      const sg = DATA.SIGUNGU.filter(function (g) { return g.id === s.sigungu; })[0];
      const coop = s.coop ? DATA.coopById(s.coop) : null;
      const rule = coop ? DATA.RULE_META[coop.rule] : null;
      return '<div class="spot-card' + (st.selected === s.id ? ' active' : '')
        + '" data-id="' + s.id + '">'
        + '<div class="no">' + (i + 1) + '</div>'
        + '<div class="body"><div class="nm">' + s.name + '</div>'
        + '<div class="sub">' + sg.name + ' · ' + FIELD.PROFILES[s.profile].label
        + (rule ? ' · <span style="color:' + rule.color + '">' + rule.short + '</span>' : '')
        + '</div></div>'
        + '<div class="sc" style="background:' + MapView.hexA(r.grade.color, .13)
        + ';color:' + r.grade.color + '">' + r.total + '<small>' + r.grade.grade + '</small></div>'
        + '</div>';
    }).join('');

    [].forEach.call(document.querySelectorAll('.spot-card'), function (el) {
      el.addEventListener('click', function () { selectSpot(el.dataset.id, true); });
    });
  }

  function renderCourses() {
    $('#courseList').innerHTML = DATA.COURSES.map(function (c) {
      return '<div class="course" data-course="' + c.id + '">'
        + '<div class="top"><span class="bd">' + c.badge + '</span>'
        + '<span class="nm">' + c.name + '</span></div>'
        + '<div class="ds">' + c.desc + '</div>'
        + '<div class="mt"><span>📍 ' + c.stops.length + '개 포인트</span>'
        + '<span>🗓 ' + c.season + '</span><span>⏱ ' + c.duration + '</span></div></div>';
    }).join('');
    [].forEach.call(document.querySelectorAll('.course'), function (el) {
      el.addEventListener('click', function () {
        const c = DATA.COURSES.filter(function (x) { return x.id === el.dataset.course; })[0];
        const first = DATA.spotById(c.stops[0]);
        // 지역 필터가 코스와 다르면 코스 쪽으로 맞춰준다.
        // (안 그러면 목록에 없는 포인트가 선택돼 사이드바와 상세가 어긋난다)
        if (first && st.sigungu !== 'all' && first.sigungu !== st.sigungu) {
          st.sigungu = first.sigungu;
          $('#sigunguSel').value = first.sigungu;
        }
        selectSpot(c.stops[0], true);
      });
    });
  }

  /* -------------------------------------------------------------- 상세 패널 */

  function renderDetail() {
    const app = $('#app');
    if (!st.spotObj) { app.classList.remove('detail-open'); return; }
    app.classList.add('detail-open');

    const s = st.spotObj;
    const item = st.spots.filter(function (x) { return x.spot.id === s.id; })[0];
    const r = item ? item.result : null;
    const wx = st.weatherAt(st.now, s.id);
    const sg = DATA.SIGUNGU.filter(function (g) { return g.id === s.sigungu; })[0];
    const coop = s.coop ? DATA.coopById(s.coop) : null;

    $('#dtSigungu').textContent = sg.name + ' · ' + FIELD.PROFILES[s.profile].label;
    $('#dtName').textContent = s.name;
    $('#dtSummary').textContent = s.summary;

    let html = '';

    if (r) {
      html += '<div class="score-big">'
        + '<div class="num" style="color:' + r.grade.color + '">' + r.total + '</div>'
        + '<div class="rt"><div class="gr" style="color:' + r.grade.color + '">'
        + r.grade.grade + ' · ' + r.grade.label + '</div>'
        + '<div class="ms">' + r.grade.msg + '</div>'
        + '<div class="demo-tag">샘플 기상 데이터 기준 · 실제 예보 아님</div>'
        + '</div></div>';

      html += '<div class="card"><h3>지표 분해 <span class="tag">'
        + hm(st.now) + ' 기준</span></h3><div class="bars">';
      Object.keys(SCORE.PART_LABEL).forEach(function (k) {
        const v = r.parts[k];
        const col = v > .7 ? '#3ddc97' : v > .45 ? '#4fd2ff' : v > .25 ? '#ffb020' : '#ff5470';
        html += '<div class="bar"><span class="lb">' + SCORE.PART_LABEL[k] + '</span>'
          + '<span class="tr"><span class="fl" style="width:' + (v * 100).toFixed(0)
          + '%;background:' + col + '"></span></span>'
          + '<span class="vl">' + Math.round(v * 100) + '</span></div>';
      });
      html += '</div></div>';

      html += '<div class="alert info"><b>체감 정선 = 조위 + 너울 런업</b>'
        + '조위 ' + cm(TIDE.level(st.now, s.station)) + ' 에 너울 런업 '
        + '+' + cm(r.runup) + ' 를 더해 <b style="display:inline">' + cm(r.effLevel)
        + '</b> 지점에 물가가 형성된다. '
        + (r.runup * 100 > st.tide.range.range * 100 * 0.6
            ? '오늘은 <b style="display:inline">너울 보정치가 하루 조차보다 크다</b> — 물때보다 파도를 먼저 봐야 한다.'
            : '오늘은 조위 변화가 너울보다 우세하다.')
        + '</div>';
    }

    (s.warnings || []).forEach(function (w) {
      html += '<div class="alert red"><b>⚠ 주의</b>' + w + '</div>';
    });

    if (coop) {
      const meta = DATA.RULE_META[coop.rule];
      html += '<div class="card"><h3>어촌계 <span class="tag" style="color:' + meta.color
        + '">' + meta.label + '</span></h3>'
        + '<dl class="kv"><dt>구역명</dt><dd>' + coop.name + '</dd>'
        + '<dt>규정</dt><dd style="color:' + meta.color + '">' + meta.label + '</dd>'
        + '<dt>비고</dt><dd>' + coop.note + '</dd>'
        + '<dt>문의</dt><dd>' + coop.contact + '</dd></dl></div>';
    }

    html += '<div class="card"><h3>주요 어획물 <span class="tag">금어기·금지체장</span></h3>'
      + '<div class="chips">'
      + s.species.map(function (k) {
          const sp = DATA.SPECIES[k];
          const month = st.now.getMonth() + 1, day = st.now.getDate();
          const banned = k === 'octopus' && ((month === 5 && day >= 16) || month === 6);
          const cls = banned ? 'ban' : sp.status === 'verify' ? 'vfy' : '';
          return '<span class="chip ' + cls + '" title="' + sp.ban + ' / ' + sp.size + '">'
            + sp.icon + ' ' + sp.name + (banned ? ' 금어기' : '') + '</span>';
        }).join('')
      + '</div>'
      + '<div style="font-size:10px;color:var(--txt-3);margin-top:8px;line-height:1.6">'
      + '노란 테두리 = 지자체 조례 확인 필요 항목. 실서비스에서는 '
      + '수산자원관리법 금어기·금지체장 API로 자동 판정한다.</div></div>';

    html += '<div class="card"><h3>접근 정보</h3><dl class="kv">'
      + '<dt>난이도</dt><dd>' + '★'.repeat(s.difficulty) + '☆'.repeat(5 - s.difficulty) + '</dd>'
      + '<dt>물때 의존</dt><dd>' + '●'.repeat(s.tideDep) + '○'.repeat(5 - s.tideDep) + '</dd>'
      + '<dt>너울 위험</dt><dd style="color:' + (s.swellRisk >= 4 ? 'var(--rose)' : 'inherit') + '">'
      + '●'.repeat(s.swellRisk) + '○'.repeat(5 - s.swellRisk) + '</dd>'
      + '<dt>주차</dt><dd>' + s.parking + '</dd>'
      + '<dt>진입</dt><dd>' + s.access + '</dd>'
      + '<dt>야간</dt><dd>' + (s.night ? '가능' : '통제/비권장') + '</dd>'
      + '</dl></div>';

    if (s.tips && s.tips.length) {
      html += '<div class="card"><h3>현장 팁</h3><ul class="tips">'
        + s.tips.map(function (t) { return '<li>' + t + '</li>'; }).join('')
        + '</ul></div>';
    }

    html += '<div class="alert amber"><b>목업 데이터 고지</b>'
      + '좌표·어촌계 구역·규정 표기는 UI 검증용 예시다. 실제 조업 판단에 사용하지 말 것.</div>';

    $('#dtBody').innerHTML = html;
  }

  /* ------------------------------------------------------------ 하단 시계 */

  function renderNowBox() {
    $('#nowTime').textContent = hm(st.now);
    const wd = ['일', '월', '화', '수', '목', '금', '토'][st.now.getDay()];
    $('#nowDate').textContent = (st.now.getMonth() + 1) + '월 ' + st.now.getDate() + '일 ('
      + wd + ') ' + (st.isNight(st.now) ? '🌙 야간' : '☀️ 주간');
    const station = st.spotObj ? st.spotObj.station : 'DT_0006';
    const lv = TIDE.level(st.now, station);
    const tr = TIDE.trend(st.now, station);
    $('#nowLevel').innerHTML = '조위 <b>' + cm(lv) + '</b> <i>'
      + (tr.dir === 'ebb' ? '▼ 날물' : '▲ 들물') + ' '
      + Math.abs(tr.rateCmPerHour).toFixed(1) + 'cm/h</i>';
  }

  /* ================================================== 하단 조석 스크러버 */

  function resizeTideStrip() {
    const r = tideCv.getBoundingClientRect();
    tideDpr = Math.min(2, window.devicePixelRatio || 1);
    tideCv.width = Math.round(r.width * tideDpr);
    tideCv.height = Math.round(r.height * tideDpr);
    tideCtx.setTransform(tideDpr, 0, 0, tideDpr, 0, 0);
  }

  function drawTideStrip() {
    if (!st.tide) return;
    const g = tideCtx;
    const W = tideCv.width / tideDpr, H = tideCv.height / tideDpr;
    g.clearRect(0, 0, W, H);

    const PAD_T = 14, PAD_B = 18;
    const t0 = st.dayStart.getTime(), t1 = t0 + 86400000;
    const X = function (t) { return ((t - t0) / 86400000) * W; };

    const station = st.spotObj ? st.spotObj.station : 'DT_0006';
    const rng = TIDE.levelRange(station);
    // 체감 정선(조위+너울)까지 담기게 y축 상단을 확장. 미선택 시엔 여유를 줄인다.
    let head = 0.10;
    if (st.spotObj) {
      let mx = 0;
      const hrs = st.weatherBySpot[st.spotObj.id] || [];
      hrs.forEach(function (h) { if (h.waveHeight > mx) mx = h.waveHeight; });
      head = SCORE.runup(mx, st.spotObj.profile) + 0.10;
    }
    const yTop = rng.max + head, yBot = rng.min - 0.06;
    const Y = function (h) { return PAD_T + (yTop - h) / (yTop - yBot) * (H - PAD_T - PAD_B); };

    /* 야간 음영 */
    g.fillStyle = 'rgba(12,20,38,0.75)';
    if (st.sun.sunrise) g.fillRect(0, 0, X(st.sun.sunrise.getTime()), H);
    if (st.sun.sunset) g.fillRect(X(st.sun.sunset.getTime()), 0, W, H);

    /* 골든타임 밴드 */
    st.golden.forEach(function (gw) {
      const x0 = X(Math.max(t0, gw.start.getTime()));
      const x1 = X(Math.min(t1, gw.end.getTime()));
      if (x1 <= x0) return;
      const grd = g.createLinearGradient(x0, 0, x1, 0);
      const c = gw.night ? '61,220,151' : '79,210,255';
      grd.addColorStop(0, 'rgba(' + c + ',0.02)');
      grd.addColorStop(0.5, 'rgba(' + c + ',0.20)');
      grd.addColorStop(1, 'rgba(' + c + ',0.02)');
      g.fillStyle = grd;
      g.fillRect(x0, PAD_T - 8, x1 - x0, H - PAD_T - PAD_B + 12);
      if (x1 - x0 > 66) {
        g.font = '9px sans-serif';
        g.fillStyle = 'rgba(' + c + ',0.9)';
        g.textAlign = 'center';
        g.fillText(gw.night ? '골든타임 · 야간' : '골든타임', (x0 + x1) / 2, PAD_T - 4);
        g.textAlign = 'left';
      }
    });

    /* 시간 눈금 */
    g.strokeStyle = 'rgba(120,150,190,0.12)';
    g.lineWidth = 1;
    g.font = '9px ui-monospace, monospace';
    const tickStep = W < 380 ? 6 : W < 620 ? 4 : 3;
    for (let h = 0; h <= 24; h += tickStep) {
      const x = (h / 24) * W;
      g.beginPath(); g.moveTo(x, PAD_T - 6); g.lineTo(x, H - PAD_B + 2); g.stroke();
      g.fillStyle = 'rgba(150,175,205,0.5)';
      g.textAlign = h === 0 ? 'left' : h === 24 ? 'right' : 'center';
      g.fillText(pad2(h) + ':00', x, H - 5);
    }
    g.textAlign = 'left';

    /* 조위 곡선 */
    const pts = [];
    for (let i = 0; i <= 144; i++) {
      const t = t0 + (i / 144) * 86400000;
      pts.push([X(t), Y(TIDE.level(new Date(t), station))]);
    }
    g.beginPath();
    pts.forEach(function (p, i) { i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
    g.lineTo(W, H - PAD_B); g.lineTo(0, H - PAD_B); g.closePath();
    const fg = g.createLinearGradient(0, PAD_T, 0, H - PAD_B);
    fg.addColorStop(0, 'rgba(79,210,255,0.22)');
    fg.addColorStop(1, 'rgba(79,210,255,0.02)');
    g.fillStyle = fg; g.fill();

    g.beginPath();
    pts.forEach(function (p, i) { i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
    g.strokeStyle = '#4fd2ff'; g.lineWidth = 1.8; g.stroke();

    /* 체감 정선 (조위 + 너울 런업) */
    if (st.spotObj) {
      g.beginPath();
      for (let i = 0; i <= 144; i++) {
        const t = new Date(t0 + (i / 144) * 86400000);
        const wx = st.weatherAt(t, st.spotObj.id);
        const y = Y(TIDE.level(t, station) + SCORE.runup(wx.waveHeight, st.spotObj.profile));
        i ? g.lineTo(X(t.getTime()), y) : g.moveTo(X(t.getTime()), y);
      }
      g.strokeStyle = 'rgba(255,176,32,0.85)';
      g.lineWidth = 1.5;
      g.setLineDash([5, 4]);
      g.stroke();
      g.setLineDash([]);
      if (W > 420) {
        g.font = '9px sans-serif';
        g.fillStyle = 'rgba(255,176,32,0.9)';
        g.fillText('체감 정선(조위+너울)', 6, PAD_T + 8);
      }
    }

    /* 만조/간조 마커 */
    st.tide.extremes.forEach(function (e) {
      const x = X(e.t.getTime()), y = Y(e.h);
      g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2);
      g.fillStyle = e.type === 'low' ? '#3ddc97' : '#a68cff';
      g.fill();
      g.font = '9px ui-monospace, monospace';
      g.fillStyle = e.type === 'low' ? 'rgba(61,220,151,0.95)' : 'rgba(166,140,255,0.9)';
      g.textAlign = 'center';
      g.fillText((e.type === 'low' ? '↓' : '↑') + hm(e.t), x, y + (e.type === 'low' ? 14 : -8));
      g.textAlign = 'left';
    });

    /* 현재 시각 핸들 */
    const nx = X(st.now.getTime());
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(nx, PAD_T - 8); g.lineTo(nx, H - PAD_B); g.stroke();
    const ny = Y(TIDE.level(st.now, station));
    g.beginPath(); g.arc(nx, ny, 5, 0, Math.PI * 2);
    g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.arc(nx, ny, 5, 0, Math.PI * 2);
    g.strokeStyle = '#0a1120'; g.lineWidth = 2; g.stroke();
  }

  /* ================================================================ 이벤트 */

  function selectSpot(id, focus) {
    st.selected = id;
    st.spotObj = DATA.spotById(id);
    if (st.spotObj) {
      st.sun = TIDE.sunTimes(st.dayStart, st.spotObj.lat, st.spotObj.lon);
      st.golden = TIDE.goldenWindows(st.dayStart, st.spotObj.station, {
        windowH: 2, lat: st.spotObj.lat, lon: st.spotObj.lon
      });
      Providers.tide.day(st.dayStart, st.spotObj.station).then(function (t) {
        st.tide = t;
        st.mslDisplay = t.range.msl;
        recompute();
        renderAll();
      });
      if (focus && st.mode === 'wide') R.focusSpot(st.spotObj, 4.5);
    }
    recompute();
    renderAll();
  }

  function setMode(m) {
    if (m === 'local' && !st.spotObj) return;
    st.mode = m;
    [].forEach.call(document.querySelectorAll('.map-tabs button'), function (b) {
      b.classList.toggle('on', b.dataset.mode === m);
    });
    $('#mapNote').textContent = m === 'local'
      ? '포인트 뷰: 시간별 정선(汀線)을 등고선으로 겹쳐 그린다. 밝은 청록 = 현재 물가, 노란 라벨 = 해당 시각의 물가 위치.'
      : '광역 뷰: 점선은 등심선(수심), 색면은 어촌계 구역. 핀 색은 현재 시각 기준 해루질 지수.';
    if (m === 'wide' && st.spotObj) R.focusSpot(st.spotObj, Math.max(R.zoom, 3.2));
  }

  function setTime(t) {
    const clamped = Math.max(st.dayStart.getTime(),
      Math.min(st.dayStart.getTime() + 86399000, t));
    st.now = new Date(clamped);
    recompute();
    renderAll();
  }

  function bind() {
    /* 지역 */
    $('#sigunguSel').addEventListener('change', function (e) {
      st.sigungu = e.target.value;
      if (st.sigungu !== 'all') {
        const sg = DATA.SIGUNGU.filter(function (g) { return g.id === st.sigungu; })[0];
        R.zoom = 3.4;
        const s = R.baseScale() * R.zoom;
        R.panX = -(DATA.coastLonAt(sg.lat) - MapView.VIEW.lonC)
                 * Math.cos(MapView.VIEW.latC * Math.PI / 180) * s;
        R.panY = (sg.lat - MapView.VIEW.latC) * s;
      } else {
        R.resetView();
      }
      recompute();
      renderAll();
    });

    /* 날짜 */
    $('#dateInput').addEventListener('change', function (e) {
      const parts = e.target.value.split('-');
      const d = new Date(+parts[0], +parts[1] - 1, +parts[2], st.now.getHours(), st.now.getMinutes());
      st.dayStart = localMidnight(d);
      st.now = d;
      load().then(renderAll);
    });

    /* 뷰 탭 */
    [].forEach.call(document.querySelectorAll('.map-tabs button'), function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });

    /* 레이어 */
    [].forEach.call(document.querySelectorAll('[data-layer]'), function (cb) {
      cb.addEventListener('change', function () {
        st.layers[cb.dataset.layer] = cb.checked;
      });
    });
    $('#exag').addEventListener('input', function (e) {
      st.exag = +e.target.value;
      $('#exagVal').textContent = '×' + st.exag.toFixed(1);
    });

    /* 레이어 패널 접기 (모바일) */
    const layerBox = $('#layerBox');
    if (window.matchMedia('(max-width: 900px)').matches) layerBox.classList.add('collapsed');
    $('#layerToggle').addEventListener('click', function () {
      layerBox.classList.toggle('collapsed');
    });

    /* 상세 닫기 */
    $('#dtClose').addEventListener('click', function () {
      st.selected = null; st.spotObj = null;
      if (st.mode === 'local') setMode('wide');
      recompute(); renderAll();
    });

    /* 지도 인터랙션 */
    const cv = $('#mapCanvas');
    let dragging = false, lastX = 0, lastY = 0, moved = 0;

    cv.addEventListener('mousedown', function (e) {
      if (st.mode !== 'wide') return;
      dragging = true; moved = 0;
      lastX = e.offsetX; lastY = e.offsetY;
    });
    window.addEventListener('mouseup', function () { dragging = false; });
    cv.addEventListener('mousemove', function (e) {
      if (dragging) {
        R.panX += e.offsetX - lastX;
        R.panY += e.offsetY - lastY;
        moved += Math.abs(e.offsetX - lastX) + Math.abs(e.offsetY - lastY);
        lastX = e.offsetX; lastY = e.offsetY;
        return;
      }
      if (st.mode !== 'wide') { hideTip(); return; }
      const hit = R.hitSpot(e.offsetX, e.offsetY, st.spots);
      st.hoverSpot = hit;
      st.hoverCoop = hit ? null : R.hitCoop(e.offsetX, e.offsetY);
      cv.style.cursor = (hit || st.hoverCoop) ? 'pointer' : 'grab';
      showTip(e.offsetX, e.offsetY);
    });
    cv.addEventListener('mouseleave', function () {
      st.hoverSpot = null; st.hoverCoop = null; hideTip();
    });
    cv.addEventListener('click', function (e) {
      if (moved > 6) return;
      if (st.mode !== 'wide') return;
      const hit = R.hitSpot(e.offsetX, e.offsetY, st.spots);
      if (hit) selectSpot(hit, false);
    });
    cv.addEventListener('dblclick', function (e) {
      if (st.mode !== 'wide') return;
      const hit = R.hitSpot(e.offsetX, e.offsetY, st.spots);
      if (hit) { selectSpot(hit, false); setMode('local'); }
    });
    cv.addEventListener('wheel', function (e) {
      if (st.mode !== 'wide') return;
      e.preventDefault();
      R.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });

    /* 스크러버 */
    let scrubbing = false;
    function scrubTo(clientX) {
      const r = tideCv.getBoundingClientRect();
      const k = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      setTime(st.dayStart.getTime() + k * 86400000);
    }
    tideCv.addEventListener('mousedown', function (e) { scrubbing = true; scrubTo(e.clientX); });
    window.addEventListener('mousemove', function (e) { if (scrubbing) scrubTo(e.clientX); });
    window.addEventListener('mouseup', function () { scrubbing = false; });
    tideCv.addEventListener('touchstart', function (e) {
      scrubbing = true; scrubTo(e.touches[0].clientX);
    }, { passive: true });
    tideCv.addEventListener('touchmove', function (e) {
      if (scrubbing) scrubTo(e.touches[0].clientX);
    }, { passive: true });
    tideCv.addEventListener('touchend', function () { scrubbing = false; });

    /* 재생 / 지금 */
    $('#playBtn').addEventListener('click', function () {
      st.playing = !st.playing;
      $('#playBtn').classList.toggle('on', st.playing);
      $('#playBtn').textContent = st.playing ? '⏸ 정지' : '▶ 하루 재생';
    });
    $('#nowBtn').addEventListener('click', function () {
      const n = new Date();
      st.dayStart = localMidnight(n);
      st.now = n;
      $('#dateInput').value = fmtDateInput(n);
      load().then(renderAll);
    });
    $('#nextGolden').addEventListener('click', function () {
      const next = st.golden.filter(function (g) { return g.low > st.now; })[0] || st.golden[0];
      if (next) setTime(next.low.getTime());
    });

    window.addEventListener('resize', function () {
      R.resize(); resizeTideStrip(); drawTideStrip();
    });
  }

  /* --------------------------------------------------------------- 툴팁 */

  function showTip(x, y) {
    const tip = $('#tip');
    if (st.hoverSpot) {
      const item = st.spots.filter(function (i) { return i.spot.id === st.hoverSpot; })[0];
      if (!item) { hideTip(); return; }
      tip.innerHTML = '<b>' + item.spot.name + '</b>'
        + '<div class="r">해루질 지수 ' + item.result.total + ' · ' + item.result.grade.label + '</div>'
        + '<div class="r">파고 ' + item.wx.waveHeight.toFixed(1) + 'm · '
        + item.wx.windDir + '풍 ' + item.wx.windSpeed.toFixed(1) + 'm/s</div>'
        + '<div class="r" style="color:#61748f">더블클릭 → 포인트 뷰</div>';
    } else if (st.hoverCoop) {
      const c = DATA.coopById(st.hoverCoop);
      const m = DATA.RULE_META[c.rule];
      tip.innerHTML = '<b style="color:' + m.color + '">' + c.name + '</b>'
        + '<div class="r">' + m.label + '</div>'
        + '<div class="r">' + c.note + '</div>';
    } else { hideTip(); return; }
    tip.style.display = 'block';
    const mapRect = $('#map').getBoundingClientRect();
    tip.style.left = Math.min(x + 14, mapRect.width - 260) + 'px';
    tip.style.top = Math.max(6, y - 10) + 'px';
  }
  function hideTip() { $('#tip').style.display = 'none'; }

  /* ------------------------------------------------------------ 진입 고지 */

  /**
   * 공개 배포용 데모 고지.
   * 첫 방문에 한 번 강제 노출하고, 이후에는 헤더 칩으로 언제든 다시 열 수 있다.
   * localStorage 는 시크릿 창·차단 환경에서 throw 하므로 전부 감싼다.
   */
  const GATE_KEY = 'muldaegil.gate.v1';

  function gateSeen() {
    try { return localStorage.getItem(GATE_KEY) === 'ok'; } catch (e) { return false; }
  }
  function markGateSeen() {
    try { localStorage.setItem(GATE_KEY, 'ok'); } catch (e) { /* 저장 실패해도 동작엔 지장 없음 */ }
  }

  function openGate() {
    const el = $('#gate');
    el.hidden = false;
    // 뒤쪽 스크롤 잠금 (모바일에서 body 가 스크롤되는 레이아웃이라 필요)
    document.documentElement.style.overflow = 'hidden';
    const ok = $('#gateOk');
    if (ok) ok.focus();
  }

  function closeGate() {
    $('#gate').hidden = true;
    document.documentElement.style.overflow = '';
    markGateSeen();
  }

  function bindGate() {
    $('#gateOk').addEventListener('click', closeGate);
    $('#demoChip').addEventListener('click', openGate);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#gate').hidden) closeGate();
    });
    if (!gateSeen()) openGate();
  }

  /* ---------------------------------------------------------------- 루프 */

  function loop(ts) {
    st.pulse = ts / 400;
    if (st.playing) {
      setTime(st.now.getTime() + 6 * 60000);   // 1프레임 = 6분
      if (st.now.getTime() >= st.dayStart.getTime() + 86390000) {
        setTime(st.dayStart.getTime());
      }
    }
    R.render(st);
    requestAnimationFrame(loop);
  }

  /* ---------------------------------------------------------------- 초기화 */

  function fmtDateInput(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function init() {
    const now = new Date();
    st.dayStart = localMidnight(now);
    st.now = now;

    R = new MapView.Renderer($('#mapCanvas'));
    R.resize();
    tideCv = $('#tideCanvas');
    tideCtx = tideCv.getContext('2d');
    resizeTideStrip();

    $('#dateInput').value = fmtDateInput(now);
    $('#sigunguSel').innerHTML = '<option value="all">강원 전체</option>'
      + DATA.SIGUNGU.map(function (g) {
          return '<option value="' + g.id + '">' + g.name + '</option>';
        }).join('');
    $('#srcLabel').textContent = Providers.tide.label + ' + ' + Providers.weather.label;

    bind();
    bindGate();
    setMode('wide');
    load().then(function () {
      renderAll();
      requestAnimationFrame(loop);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
