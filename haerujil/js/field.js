/* ============================================================================
 * field.js — 해저/조간대 지형 필드 + 등고선(marching squares)
 * ----------------------------------------------------------------------------
 * 목업에서는 포인트별 시드로 절차적 지형을 생성한다.
 * 실서비스에서는 아래 Field.fromGrid() 에 실제 수심 격자를 넣는다.
 *   - 국립해양조사원 전자해도(ENC) 수심 / 연안해역 정밀조사 DEM
 *   - VWorld 해안선 + 등심선
 * 표고 단위: m, 기준면 = 약최저저조면(DL). 양수 = 육상, 음수 = 수면 아래.
 * ==========================================================================*/

const FIELD = (function () {
  'use strict';

  /* -------------------------------------------------------------- 시드 노이즈 */

  function hash2(ix, iy, seed) {
    let h = ix * 374761393 + iy * 668265263 + seed * 1442695040888963407;
    h = (h ^ (h >> 13)) * 1274126177;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295;
  }

  function smooth(t) { return t * t * (3 - 2 * t); }

  /** 값 노이즈 0~1 */
  function valueNoise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = hash2(ix, iy, seed);
    const b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed);
    const d = hash2(ix + 1, iy + 1, seed);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }

  /** fBm — octaves 겹친 노이즈, -1~1 */
  function fbm(x, y, seed, octaves, lacunarity, gain) {
    octaves = octaves || 4;
    lacunarity = lacunarity || 2.0;
    gain = gain || 0.5;
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * (valueNoise(x * freq, y * freq, seed + i * 101) * 2 - 1);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /* ----------------------------------------------------------- 지형 프로파일 */

  /**
   * 바닥질 타입별 지형 성격.
   * roughness  : 요철 강도(m)
   * shelfWidth : 조간대(0m 부근) 평탄면 비율 0~1 — 클수록 물이 넓게 빠짐
   * slope      : 외해 방향 평균 경사 (m per 정규화 1.0)
   * poolCount  : 조수웅덩이(타이드풀) 개수
   */
  const PROFILES = {
    rock:       { roughness: 0.55, shelfWidth: 0.30, slope: 7.5, poolCount: 9, label: '갯바위·암반' },
    reef:       { roughness: 0.42, shelfWidth: 0.46, slope: 4.6, poolCount: 14, label: '여밭·간출암' },
    gravel:     { roughness: 0.22, shelfWidth: 0.34, slope: 6.2, poolCount: 5, label: '자갈·몽돌' },
    sand:       { roughness: 0.09, shelfWidth: 0.40, slope: 5.4, poolCount: 2, label: '모래' },
    breakwater: { roughness: 0.38, shelfWidth: 0.22, slope: 9.0, poolCount: 3, label: '방파제·테트라' },
    estuary:    { roughness: 0.14, shelfWidth: 0.55, slope: 3.2, poolCount: 6, label: '기수역·하구' }
  };

  /* ------------------------------------------------------------------ Field */

  /**
   * @param {object} opt
   *  seed, profile('rock'|...), coastAngle(rad, 해안선 방향),
   *  spanM(가로 실거리 m), aspect(세로/가로)
   */
  function Field(opt) {
    this.seed = opt.seed || 1;
    this.profileKey = opt.profile || 'rock';
    this.p = PROFILES[this.profileKey] || PROFILES.rock;
    this.coastAngle = opt.coastAngle || 0;
    this.spanM = opt.spanM || 420;
    this.aspect = opt.aspect || 0.66;

    // 타이드풀 위치 사전 생성
    this.pools = [];
    for (let i = 0; i < this.p.poolCount; i++) {
      const r1 = hash2(i, 7, this.seed);
      const r2 = hash2(i, 13, this.seed);
      const r3 = hash2(i, 29, this.seed);
      this.pools.push({
        // 조간대 근처(0.30~0.62)에 몰리게
        u: 0.30 + r1 * 0.34,
        v: 0.06 + r2 * 0.88,
        r: 0.018 + r3 * 0.045,
        d: 0.25 + r3 * 0.75
      });
    }
    // 해안선 굴곡(만입/돌출)
    this.bayPhase = hash2(3, 5, this.seed) * Math.PI * 2;
    this.bayAmp = 0.05 + hash2(9, 11, this.seed) * 0.10;
  }

  /**
   * 정규화 좌표(u,v ∈ [0,1])에서의 표고(m, DL 기준).
   * u=0 육지쪽, u=1 외해쪽 (coastAngle 로 회전)
   */
  Field.prototype.elevation = function (u, v) {
    const p = this.p;

    // 해안선 방향 회전
    const ca = Math.cos(this.coastAngle), sa = Math.sin(this.coastAngle);
    const cu = (u - 0.5) * ca - (v - 0.5) * sa + 0.5;
    const cv = (u - 0.5) * sa + (v - 0.5) * ca + 0.5;

    // 해안선 굴곡
    const shore = 0.26
      + Math.sin(cv * Math.PI * 2.2 + this.bayPhase) * this.bayAmp
      + Math.sin(cv * Math.PI * 5.7 + this.bayPhase * 1.7) * this.bayAmp * 0.45;

    const d = cu - shore;           // 해안선으로부터의 정규화 거리
    let e;

    // 표고 기준: 0 = 약최저저조면(DL). 강원 조위는 대략 +0.14 ~ +0.50 m 사이를
    // 오가므로, 조간대 평탄면을 +0.62 ~ -0.83 m 로 잡아 그 범위가 평탄면
    // 상단 1/4 구간을 쓸고 지나가게 설계했다.
    if (d < 0) {
      // 육상: 급하게 상승
      e = -d * 14.0 + 0.62;
    } else if (d < p.shelfWidth) {
      // 조간대 평탄면 — 여기가 해루질 무대. 완만하게 하강
      const k = d / p.shelfWidth;
      e = 0.62 - k * 1.45;
    } else {
      // 외해 사면
      const k = d - p.shelfWidth;
      e = -0.83 - k * p.slope - k * k * p.slope * 1.6;
    }

    // 요철 — 조간대에서 강하게, 심해로 갈수록 약하게
    const damp = Math.max(0.12, 1 - Math.max(0, -e) * 0.35);
    e += fbm(cu * 7.5, cv * 7.5, this.seed, 4) * p.roughness * damp;
    e += fbm(cu * 22, cv * 22, this.seed + 55, 3) * p.roughness * 0.30 * damp;

    // 방파제: 해안선에 사선으로 뻗은 직선 구조물
    if (this.profileKey === 'breakwater') {
      const bx = (cu - 0.18), by = (cv - 0.30) - (cu - 0.18) * 0.55;
      if (bx > 0 && bx < 0.62) {
        const w = Math.max(0, 1 - Math.abs(by) / 0.035);
        e += w * w * 3.4;
      }
    }

    // 타이드풀 — 조간대에 파인 웅덩이 (물이 빠져도 남는 곳 = 생물 은신처)
    for (let i = 0; i < this.pools.length; i++) {
      const po = this.pools[i];
      const dx = (cu - po.u), dy = (cv - po.v);
      const dist2 = dx * dx + dy * dy;
      const r2 = po.r * po.r;
      if (dist2 < r2 * 4) {
        e -= po.d * Math.exp(-dist2 / r2);
      }
    }

    return e;
  };

  /**
   * 표고 필드를 Float32Array 로 굽는다. 포인트 선택 시 1회만 실행.
   * @returns {{w:number,h:number,data:Float32Array,min:number,max:number}}
   */
  Field.prototype.bake = function (w, h) {
    const data = new Float32Array(w * h);
    let min = Infinity, max = -Infinity;
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1);
      for (let x = 0; x < w; x++) {
        const e = this.elevation(x / (w - 1), v);
        data[y * w + x] = e;
        if (e < min) min = e;
        if (e > max) max = e;
      }
    }
    return { w: w, h: h, data: data, min: min, max: max };
  };

  /** 실제 수심 격자를 그대로 쓰는 경우의 진입점 (실서비스용) */
  function fromGrid(w, h, float32) {
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < float32.length; i++) {
      if (float32[i] < min) min = float32[i];
      if (float32[i] > max) max = float32[i];
    }
    return { w: w, h: h, data: float32, min: min, max: max };
  }

  /* -------------------------------------------------- marching squares 등고선 */

  /**
   * 지정 표고의 등고선 세그먼트 목록.
   * @returns {number[][]} [[x0,y0,x1,y1], ...]  격자 좌표계
   */
  function contour(grid, level) {
    const w = grid.w, h = grid.h, d = grid.data;
    const segs = [];

    function ix(x, y) { return d[y * w + x]; }
    function lerp(a, b) { return (level - a) / (b - a); }

    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const tl = ix(x, y), tr = ix(x + 1, y);
        const bl = ix(x, y + 1), br = ix(x + 1, y + 1);

        let code = 0;
        if (tl > level) code |= 8;
        if (tr > level) code |= 4;
        if (br > level) code |= 2;
        if (bl > level) code |= 1;
        if (code === 0 || code === 15) continue;

        const T = [x + lerp(tl, tr), y];
        const R = [x + 1, y + lerp(tr, br)];
        const B = [x + lerp(bl, br), y + 1];
        const L = [x, y + lerp(tl, bl)];

        function push(a, b) { segs.push([a[0], a[1], b[0], b[1]]); }

        switch (code) {
          case 1: case 14: push(L, B); break;
          case 2: case 13: push(B, R); break;
          case 3: case 12: push(L, R); break;
          case 4: case 11: push(T, R); break;
          case 6: case 9:  push(T, B); break;
          case 7: case 8:  push(L, T); break;
          case 5:  push(L, T); push(B, R); break;
          case 10: push(L, B); push(T, R); break;
        }
      }
    }
    return segs;
  }

  /**
   * 등고선 세그먼트를 이어붙여 폴리라인으로 만든다 (라벨 배치용).
   * @returns {number[][][]} 폴리라인 배열
   */
  function joinSegments(segs, tol) {
    tol = tol || 1e-6;
    const key = function (x, y) {
      return Math.round(x / tol) + ',' + Math.round(y / tol);
    };
    const map = new Map();   // 시작점 -> 세그먼트 인덱스 목록
    segs.forEach(function (s, i) {
      const k = key(s[0], s[1]);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(i);
    });

    const used = new Set();
    const lines = [];
    segs.forEach(function (s, i) {
      if (used.has(i)) return;
      used.add(i);
      const line = [[s[0], s[1]], [s[2], s[3]]];
      // 앞으로 확장
      let guard = 0;
      while (guard++ < 4000) {
        const tail = line[line.length - 1];
        const cand = map.get(key(tail[0], tail[1]));
        if (!cand) break;
        let found = -1;
        for (let j = 0; j < cand.length; j++) {
          if (!used.has(cand[j])) { found = cand[j]; break; }
        }
        if (found < 0) break;
        used.add(found);
        line.push([segs[found][2], segs[found][3]]);
      }
      if (line.length > 2) lines.push(line);
    });
    return lines;
  }

  return {
    Field: Field,
    PROFILES: PROFILES,
    fromGrid: fromGrid,
    contour: contour,
    joinSegments: joinSegments,
    fbm: fbm,
    valueNoise: valueNoise
  };
})();

if (typeof module !== 'undefined') module.exports = FIELD;
