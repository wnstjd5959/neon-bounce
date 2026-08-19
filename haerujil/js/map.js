/* ============================================================================
 * map.js — 지도 렌더러
 * ----------------------------------------------------------------------------
 * 두 가지 뷰를 하나의 캔버스에 그린다.
 *   1) 광역 뷰(wide)  : 강원 해안 전체 + 등심선 + 어촌계 구역 + 포인트 핀
 *   2) 포인트 뷰(local): 선택 포인트의 조간대 지형 + 시간별 정선(汀線) 등고선
 *
 * 목업이라 캔버스 자체 투영을 쓴다. 실서비스에서는 이 레이어를
 * MapLibre/Leaflet 커스텀 레이어로 옮기고 배경만 VWorld 타일로 바꾸면 된다.
 * ==========================================================================*/

const MapView = (function () {
  'use strict';

  const DEG = Math.PI / 180;

  /* ======================================================== 광역 뷰 파라미터 */

  const VIEW = { lonC: 128.90, latC: 37.83, spanLat: 1.62 };

  /**
   * 외해 수심 근사 (m, 음수). 동해는 대륙붕이 좁아 실제로는 급강하하지만,
   * 그대로 그리면 등심선이 해안선에 다 뭉쳐 읽히지 않는다.
   * 광역 뷰는 "모식 수심대"로 완만하게 펴서 표기한다.
   * (실서비스에서는 전자해도 실측 등심선으로 교체 → 이 근사는 제거)
   */
  const DEPTH_K = 14;
  function offshoreDepth(dkm) {
    if (dkm <= 0) return 0;
    return -Math.pow(dkm, 1.4) * DEPTH_K;
  }
  /** 특정 수심의 해안선 이격거리(km) */
  function depthToKm(depth) {
    return Math.pow(Math.abs(depth) / DEPTH_K, 1 / 1.4);
  }
  const ISOBATHS = [-20, -50, -100, -200, -500, -1000];

  /* ================================================================ Renderer */

  function Renderer(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = 0; this.H = 0;

    this.mode = 'wide';
    this.zoom = 1; this.panX = 0; this.panY = 0;

    // 로컬 뷰 캐시
    this.cache = null;

    // 오프스크린 (로컬 지형 픽셀 렌더링용)
    this.off = document.createElement('canvas');
    this.offCtx = this.off.getContext('2d');
  }

  Renderer.prototype.resize = function () {
    const r = this.cv.getBoundingClientRect();
    this.W = Math.max(320, Math.round(r.width));
    this.H = Math.max(240, Math.round(r.height));
    this.cv.width = Math.round(this.W * this.dpr);
    this.cv.height = Math.round(this.H * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.cache) this.cache.dirtyGeom = true;
  };

  /* -------------------------------------------------------------- 투영/좌표 */

  Renderer.prototype.baseScale = function () {
    return (this.H * 0.92) / VIEW.spanLat;
  };

  Renderer.prototype.project = function (lon, lat) {
    const s = this.baseScale() * this.zoom;
    const cosC = Math.cos(VIEW.latC * DEG);
    return {
      x: this.W / 2 + (lon - VIEW.lonC) * cosC * s + this.panX,
      y: this.H / 2 - (lat - VIEW.latC) * s + this.panY
    };
  };

  Renderer.prototype.unproject = function (x, y) {
    const s = this.baseScale() * this.zoom;
    const cosC = Math.cos(VIEW.latC * DEG);
    return {
      lon: (x - this.W / 2 - this.panX) / (cosC * s) + VIEW.lonC,
      lat: VIEW.latC - (y - this.H / 2 - this.panY) / s
    };
  };

  Renderer.prototype.zoomAt = function (x, y, factor) {
    const before = this.unproject(x, y);
    this.zoom = Math.max(0.7, Math.min(9, this.zoom * factor));
    const after = this.unproject(x, y);
    const s = this.baseScale() * this.zoom;
    const cosC = Math.cos(VIEW.latC * DEG);
    this.panX += (after.lon - before.lon) * cosC * s;
    this.panY -= (after.lat - before.lat) * s;
  };

  Renderer.prototype.focusSpot = function (spot, targetZoom) {
    this.zoom = targetZoom || 4.5;
    const s = this.baseScale() * this.zoom;
    const cosC = Math.cos(VIEW.latC * DEG);
    this.panX = -(spot.lon - VIEW.lonC) * cosC * s;
    this.panY = (spot.lat - VIEW.latC) * s;
  };

  Renderer.prototype.resetView = function () {
    this.zoom = 1; this.panX = 0; this.panY = 0;
  };

  /* ============================================================== 광역 뷰 */

  Renderer.prototype.drawWide = function (st) {
    const g = this.ctx, W = this.W, H = this.H;
    const self = this;

    // 배경 바다
    const bg = g.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, '#071426');
    bg.addColorStop(1, '#03101d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // 화면 밖까지 해안선을 연장해 면 채우기 시 삼각형 아티팩트가 생기지 않게 한다
    const EXT = extendedCoast();

    function coastPath(offsetLon) {
      g.beginPath();
      for (let i = 0; i < EXT.length; i++) {
        const c = EXT[i];
        const p = self.project(c[0] + (offsetLon || 0), c[1]);
        if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
      }
    }

    /* --- 등심선(isobath) : 해도 느낌의 등고선 --- */
    if (st.layers.contour) {
      // 얕은 곳 → 깊은 곳 순으로 덮어 그려야 외해로 갈수록 어두워진다
      const shades = ['#0e3a58', '#0a2c46', '#08243a', '#071c2d', '#051523', '#040f19'];
      for (let i = 0; i < ISOBATHS.length; i++) {
        const km = depthToKm(ISOBATHS[i]);
        const dlon = km / (111 * Math.cos(VIEW.latC * DEG));
        coastPath(dlon);
        // 오른쪽(외해)으로 닫아서 면 채우기
        g.lineTo(W + 400, H + 400);
        g.lineTo(W + 400, -400);
        g.closePath();
        g.fillStyle = shades[i] || '#04101a';
        g.fill();
      }
      // 등심선 라인 + 라벨
      g.lineWidth = 1;
      g.setLineDash([5, 5]);
      for (let i = 0; i < ISOBATHS.length; i++) {
        const km = depthToKm(ISOBATHS[i]);
        const dlon = km / (111 * Math.cos(VIEW.latC * DEG));
        coastPath(dlon);
        g.strokeStyle = 'rgba(110,190,235,0.16)';
        g.stroke();
        const mid = DATA.COASTLINE[Math.floor(DATA.COASTLINE.length * 0.22) + i];
        if (mid) {
          const p = this.project(mid[0] + dlon, mid[1]);
          if (p.x > 0 && p.x < W - 30 && p.y > 20 && p.y < H - 10) {
            g.setLineDash([]);
            g.font = '9px ' + MONO;
            g.fillStyle = 'rgba(140,205,240,0.45)';
            g.fillText(ISOBATHS[i] + 'm', p.x + 3, p.y - 2);
            g.setLineDash([5, 5]);
          }
        }
      }
      g.setLineDash([]);
    }

    /* --- 육지 --- */
    coastPath(0);
    g.lineTo(-400, H + 400);
    g.lineTo(-400, -400);
    g.closePath();
    const lg = g.createLinearGradient(0, 0, W * 0.5, 0);
    lg.addColorStop(0, '#131a1b');
    lg.addColorStop(1, '#1b2426');
    g.fillStyle = lg;
    g.fill();

    // 태백산맥 릿지 — 가이드맵의 지형 해칭 느낌 (모식 표현)
    g.lineWidth = 1;
    for (let r = 0; r < 7; r++) {
      g.beginPath();
      const off = 0.055 + r * 0.052;
      for (let lat = 38.60; lat >= 37.05; lat -= 0.02) {
        const wob = FIELD.fbm(r * 3.1, lat * 6.2, 909 + r * 17, 3) * 0.030;
        const p = self.project(DATA.coastLonAt(lat) - off + wob, lat);
        if (lat === 38.60) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
      }
      g.strokeStyle = 'rgba(150,180,170,' + (0.10 - r * 0.008).toFixed(3) + ')';
      g.stroke();
    }

    // 해안선
    coastPath(0);
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(160,215,240,0.55)';
    g.stroke();

    /* --- 어촌계 구역 --- */
    if (st.layers.coop) {
      // 줌아웃 상태에서도 구역이 보이도록 화면상 최소 폭(px)을 보장한다
      const sNow = this.baseScale() * this.zoom;
      const minLon = 20 / (Math.cos(VIEW.latC * DEG) * sNow);
      DATA.COOPS.forEach(function (c) {
        const poly = DATA.coopPolygon(c, minLon);
        const meta = DATA.RULE_META[c.rule];
        g.beginPath();
        poly.forEach(function (pt, i) {
          const p = self.project(pt[0], pt[1]);
          if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
        });
        g.closePath();
        g.fillStyle = hexA(meta.color, st.hoverCoop === c.id ? 0.30 : 0.15);
        g.fill();
        g.lineWidth = st.hoverCoop === c.id ? 2 : 1.1;
        g.strokeStyle = hexA(meta.color, 0.75);
        if (c.rule === 'permit') g.setLineDash([6, 4]);
        g.stroke();
        g.setLineDash([]);

        // 라벨
        const midLat = (c.span[0] + c.span[1]) / 2;
        const p = self.project(DATA.coastLonAt(midLat) + Math.max(c.width, minLon) + 0.006, midLat);
        if (self.zoom > 1.6 && p.x < W - 4) {
          g.font = '10px ' + SANS;
          g.fillStyle = hexA(meta.color, 0.9);
          g.fillText(c.name + ' · ' + meta.short, p.x, p.y + 3);
        }
      });
    }

    /* --- 시군 라벨 (육지쪽) --- */
    g.textAlign = 'right';
    DATA.SIGUNGU.forEach(function (sg) {
      const p = self.project(DATA.coastLonAt(sg.lat) - 0.05, sg.lat);
      if (p.y < 8 || p.y > H - 8) return;
      g.font = '600 13px ' + SANS;
      g.fillStyle = st.sigungu === sg.id ? sg.color : 'rgba(200,220,240,0.5)';
      g.fillText(sg.name, p.x, p.y);
      g.strokeStyle = hexA(sg.color, 0.25);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p.x + 6, p.y - 4);
      const q = self.project(DATA.coastLonAt(sg.lat), sg.lat);
      g.lineTo(q.x - 3, q.y);
      g.stroke();
    });
    g.textAlign = 'left';

    /* --- 포인트 핀 --- */
    if (st.layers.spots) {
      st.spots.forEach(function (item, i) {
        const s = item.spot;
        const p = self.project(s.lon, s.lat);
        if (p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) return;
        const sel = st.selected === s.id;
        const hov = st.hoverSpot === s.id;
        const col = item.result ? item.result.grade.color : '#8fa5c4';
        const R = sel ? 15 : hov ? 13 : 11;

        if (sel) {
          g.beginPath();
          g.arc(p.x, p.y, R + 8 + Math.sin(st.pulse) * 3, 0, Math.PI * 2);
          g.strokeStyle = hexA(col, 0.35);
          g.lineWidth = 2;
          g.stroke();
        }
        g.beginPath();
        g.arc(p.x, p.y, R, 0, Math.PI * 2);
        g.fillStyle = '#0a1220';
        g.fill();
        g.lineWidth = sel ? 2.6 : 1.8;
        g.strokeStyle = col;
        g.stroke();

        g.font = '700 ' + (sel ? 12 : 10) + 'px ' + MONO;
        g.fillStyle = col;
        g.textAlign = 'center';
        g.fillText(String(i + 1), p.x, p.y + (sel ? 4 : 3.5));
        g.textAlign = 'left';

        if (sel || hov || self.zoom > 2.4 || i < 5) {
          const label = s.name;
          g.font = '600 11px ' + SANS;
          const tw = g.measureText(label).width;
          const bx = p.x + R + 6, by = p.y - 9;
          g.fillStyle = 'rgba(8,14,26,0.88)';
          roundRect(g, bx, by, tw + 12, 18, 5);
          g.fill();
          g.strokeStyle = hexA(col, 0.5);
          g.lineWidth = 1;
          roundRect(g, bx, by, tw + 12, 18, 5);
          g.stroke();
          g.fillStyle = '#dceaf8';
          g.fillText(label, bx + 6, by + 12.5);
        }
      });
    }

    /* --- 스케일바 --- */
    this.drawScaleBarGeo(st);
  };

  Renderer.prototype.drawScaleBarGeo = function () {
    const g = this.ctx;
    const s = this.baseScale() * this.zoom;   // px per degree lat
    const pxPerKm = s / 111;
    let km = 20;
    const targets = [1, 2, 5, 10, 20, 50, 100];
    for (let i = 0; i < targets.length; i++) {
      if (targets[i] * pxPerKm > 60) { km = targets[i]; break; }
      km = targets[i];
    }
    const w = km * pxPerKm;
    const x = this.W - w - 22, y = this.H - 26;
    g.strokeStyle = 'rgba(200,225,245,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y - 4); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 4);
    g.stroke();
    g.font = '10px ' + MONO;
    g.fillStyle = 'rgba(200,225,245,0.7)';
    g.textAlign = 'center';
    g.fillText(km + ' km', x + w / 2, y - 7);
    g.textAlign = 'left';
  };

  /* ============================================================ 포인트 뷰 */

  /** 스팟/날짜가 바뀔 때만 무거운 계산을 수행 */
  Renderer.prototype.prepareLocal = function (st) {
    const spot = st.spotObj;
    const key = spot.id + '|' + this.W + 'x' + this.H + '|' + st.dayKey + '|' + st.exag;
    if (this.cache && this.cache.key === key) return this.cache;

    const fw = Math.max(160, Math.round(this.W / 2));
    const fh = Math.max(110, Math.round(this.H / 2));
    const field = new FIELD.Field({
      seed: spot.seed, profile: spot.profile,
      coastAngle: spot.coastAngle, spanM: 420
    });
    const fine = field.bake(fw, fh);
    const coarse = field.bake(Math.round(fw / 3), Math.round(fh / 3));

    // 시간별 정선(汀線) 등고선 — 등고선 표현의 핵심
    const hourly = [];
    for (let h = 0; h < 24; h += st.contourStepH) {
      const t = new Date(st.dayStart.getTime() + h * 3600000);
      const wx = st.weatherAt(t);
      const lvl = st.effLevelAt(t, wx);
      const disp = st.toDisplayElev(lvl);
      hourly.push({
        h: h, t: t, level: lvl, disp: disp,
        segs: FIELD.contour(coarse, disp)
      });
    }

    // 고정 등심선 (수심 기준)
    const iso = [];
    [-0.5, -1.0, -1.5, -2.0, -3.0].forEach(function (d) {
      iso.push({ d: d, segs: FIELD.contour(coarse, st.toDisplayElev(st.mslDisplay + d)) });
    });

    this.cache = {
      key: key, field: field, fine: fine, coarse: coarse,
      hourly: hourly, iso: iso, img: null, dirtyGeom: false
    };
    return this.cache;
  };

  Renderer.prototype.drawLocal = function (st) {
    const g = this.ctx, W = this.W, H = this.H;
    const c = this.prepareLocal(st);
    const fine = c.fine;

    /* --- 지형 픽셀 렌더링 --- */
    if (this.off.width !== fine.w || this.off.height !== fine.h) {
      this.off.width = fine.w;
      this.off.height = fine.h;
      c.img = null;
    }
    if (!c.img) c.img = this.offCtx.createImageData(fine.w, fine.h);

    const img = c.img.data;
    const water = st.toDisplayElev(st.effLevel);
    const goldenDepth = 0.65;      // 도보 진입 가능 수심 (m)

    for (let i = 0, n = fine.w * fine.h; i < n; i++) {
      const e = fine.data[i];
      const o = i * 4;
      let r, gr, b;
      if (e > water) {
        // 노출된 지형
        const up = e - water;
        if (up < 0.06) { r = 122; gr = 108; b = 62; }        // 방금 드러난 물가
        else if (up < 0.35) { r = 92; gr = 82; b = 55; }
        else if (up < 1.2) { r = 74; gr = 67; b = 52; }
        else { r = 58 + Math.min(40, up * 8); gr = 53 + Math.min(34, up * 7); b = 44; }
      } else {
        const depth = water - e;
        if (depth < goldenDepth) {
          // 골든존 — 걸어 들어갈 수 있는 수심
          const k = depth / goldenDepth;
          r = Math.round(30 + 20 * (1 - k));
          gr = Math.round(150 - 40 * k);
          b = Math.round(140 - 20 * k);
        } else if (depth < 2.0) {
          const k = (depth - goldenDepth) / (2.0 - goldenDepth);
          r = Math.round(20 - 6 * k); gr = Math.round(105 - 45 * k); b = Math.round(128 - 25 * k);
        } else if (depth < 5) {
          const k = (depth - 2) / 3;
          r = Math.round(12 - 5 * k); gr = Math.round(58 - 30 * k); b = Math.round(100 - 35 * k);
        } else {
          const k = Math.min(1, (depth - 5) / 8);
          r = 6; gr = Math.round(28 - 16 * k); b = Math.round(64 - 28 * k);
        }
      }
      img[o] = r; img[o + 1] = gr; img[o + 2] = b; img[o + 3] = 255;
    }
    this.offCtx.putImageData(c.img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.off, 0, 0, W, H);

    const sx = W / (c.coarse.w - 1), sy = H / (c.coarse.h - 1);
    function drawSegs(segs, style, width, dash) {
      g.beginPath();
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        g.moveTo(s[0] * sx, s[1] * sy);
        g.lineTo(s[2] * sx, s[3] * sy);
      }
      g.strokeStyle = style;
      g.lineWidth = width;
      if (dash) g.setLineDash(dash); else g.setLineDash([]);
      g.stroke();
      g.setLineDash([]);
    }

    /* --- 고정 등심선 --- */
    if (st.layers.contour) {
      c.iso.forEach(function (o) {
        drawSegs(o.segs, 'rgba(120,200,235,0.16)', 1, [4, 5]);
      });
    }

    /* --- 시간별 정선 등고선 --- */
    if (st.layers.hourly) {
      c.hourly.forEach(function (o) {
        const past = o.t <= st.now;
        const near = Math.abs(o.t - st.now) < 3600000 * 1.2;
        drawSegs(o.segs,
          near ? 'rgba(255,232,150,0.55)'
               : past ? 'rgba(255,255,255,0.15)' : 'rgba(140,210,255,0.20)',
          near ? 1.6 : 1);
      });

      // 라벨: 시각별로 서로 다른 높이에 배치하고, 겹치면 건너뛴다
      g.font = '9px ' + MONO;
      const placed = [];
      c.hourly.forEach(function (o, idx) {
        if (!o.segs.length) return;
        // 등고선 진행 방향을 따라 인덱스를 흩뿌려 라벨이 한 점에 몰리지 않게 한다
        const frac = 0.10 + (idx / Math.max(1, c.hourly.length - 1)) * 0.78;
        const s = o.segs[Math.min(o.segs.length - 1, Math.floor(o.segs.length * frac))];
        const x = s[0] * sx, y = s[1] * sy;
        if (x < 30 || x > W - 36 || y < 14 || y > H - 40) return;
        for (let k = 0; k < placed.length; k++) {
          const dx = placed[k][0] - x, dy = placed[k][1] - y;
          if (dx * dx + dy * dy < 30 * 30) return;
        }
        placed.push([x, y]);
        const near = Math.abs(o.t - st.now) < 3600000 * 1.2;
        g.fillStyle = 'rgba(6,12,22,0.7)';
        g.fillRect(x + 2, y - 11, 30, 12);
        g.fillStyle = near ? 'rgba(255,232,150,0.95)' : 'rgba(190,215,240,0.55)';
        g.fillText(pad2(o.h) + ':00', x + 4, y - 2);
      });
    }

    /* --- 현재 정선 (굵게) --- */
    const cur = FIELD.contour(c.coarse, water);
    drawSegs(cur, 'rgba(120,255,235,0.95)', 2.6);
    drawSegs(cur, 'rgba(120,255,235,0.25)', 7);

    /* --- 어촌계 경계 (포인트 뷰) --- */
    if (st.layers.coop && st.spotObj.coop) {
      const coop = DATA.coopById(st.spotObj.coop);
      const meta = DATA.RULE_META[coop.rule];
      const bx = W * 0.62;
      g.save();
      g.beginPath();
      g.moveTo(bx, 0);
      g.lineTo(bx + W * 0.05, H);
      g.lineTo(W, H); g.lineTo(W, 0);
      g.closePath();
      g.fillStyle = hexA(meta.color, 0.13);
      g.fill();
      g.strokeStyle = hexA(meta.color, 0.7);
      g.lineWidth = 2;
      g.setLineDash([8, 5]);
      g.beginPath();
      g.moveTo(bx, 0); g.lineTo(bx + W * 0.05, H);
      g.stroke();
      g.setLineDash([]);
      // 라벨은 우상단 레이어 패널을 피해 경계선 하단에 붙인다
      const label = coop.name + ' · ' + meta.label;
      g.font = '600 11px ' + SANS;
      const tw = g.measureText(label).width;
      const lx = bx + W * 0.04 + 10, ly = H - 78;
      g.fillStyle = 'rgba(8,14,26,0.85)';
      roundRect(g, lx, ly, tw + 16, 22, 6); g.fill();
      g.strokeStyle = hexA(meta.color, 0.6); g.lineWidth = 1;
      roundRect(g, lx, ly, tw + 16, 22, 6); g.stroke();
      g.fillStyle = hexA(meta.color, 0.95);
      g.fillText(label, lx + 8, ly + 15);
      g.restore();
    }

    /* --- 골든존 안내 --- */
    this.drawLocalScale(st);
  };

  Renderer.prototype.drawLocalScale = function (st) {
    const g = this.ctx;
    const spanM = 420;
    const pxPerM = this.W / spanM;
    let m = 50;
    [10, 20, 50, 100, 200].forEach(function (t) { if (t * pxPerM < 140) m = t; });
    const w = m * pxPerM;
    const x = this.W - w - 22, y = this.H - 26;
    g.strokeStyle = 'rgba(200,225,245,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y - 4); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 4);
    g.stroke();
    g.font = '10px ' + MONO;
    g.fillStyle = 'rgba(200,225,245,0.7)';
    g.textAlign = 'center';
    g.fillText(m + ' m', x + w / 2, y - 7);
    g.textAlign = 'left';

    if (st.exag > 1) {
      g.font = '10px ' + SANS;
      g.fillStyle = 'rgba(255,176,32,0.85)';
      g.fillText('조위 강조 ×' + st.exag.toFixed(1) + ' (시각화용 과장)', 14, this.H - 14);
    }
  };

  /* ------------------------------------------------------------------ 진입점 */

  Renderer.prototype.render = function (st) {
    if (st.mode === 'local' && st.spotObj) this.drawLocal(st);
    else this.drawWide(st);
  };

  /** 화면 좌표에서 가장 가까운 포인트 찾기 (광역 뷰 히트테스트) */
  Renderer.prototype.hitSpot = function (x, y, spots) {
    let best = null, bd = 18 * 18;
    const self = this;
    spots.forEach(function (item) {
      const p = self.project(item.spot.lon, item.spot.lat);
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bd) { bd = d; best = item.spot.id; }
    });
    return best;
  };

  /** 어촌계 구역 히트테스트 */
  Renderer.prototype.hitCoop = function (x, y) {
    const pt = this.unproject(x, y);
    for (let i = 0; i < DATA.COOPS.length; i++) {
      const poly = DATA.coopPolygon(DATA.COOPS[i]);
      if (pointInPoly(pt.lon, pt.lat, poly)) return DATA.COOPS[i].id;
    }
    return null;
  };

  /* ------------------------------------------------------------------- 유틸 */

  const SANS = "'Pretendard', -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  const MONO = "ui-monospace, Menlo, monospace";

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** 해안선 양 끝을 진행 방향으로 크게 연장한 좌표열 (fill 아티팩트 방지) */
  let _extCache = null;
  function extendedCoast() {
    if (_extCache) return _extCache;
    const C = DATA.COASTLINE;
    const a0 = C[0], a1 = C[1];
    const b0 = C[C.length - 1], b1 = C[C.length - 2];
    const head = [a0[0] + (a0[0] - a1[0]) * 40, a0[1] + (a0[1] - a1[1]) * 40];
    const tail = [b0[0] + (b0[0] - b1[0]) * 40, b0[1] + (b0[1] - b1[1]) * 40];
    _extCache = [head].concat(C, [tail]);
    return _extCache;
  }

  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  return {
    Renderer: Renderer,
    VIEW: VIEW,
    ISOBATHS: ISOBATHS,
    offshoreDepth: offshoreDepth,
    hexA: hexA,
    roundRect: roundRect,
    pad2: pad2
  };
})();
