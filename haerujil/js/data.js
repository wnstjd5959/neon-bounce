/* ============================================================================
 * data.js — 강원 베타 목업 데이터셋
 * ----------------------------------------------------------------------------
 * ⚠ 이 파일의 좌표·어촌계 구역·규정 값은 전부 UI 검증용 목업이다.
 *   실제 조업 가능 여부 판단에 사용하면 안 된다.
 *   실서비스 전환 시 아래로 교체:
 *     - 어촌계/마을어업권 구역 → 해양수산부 어업권원부 · 지자체 고시
 *     - 금어기/금지체장       → 수산자원관리법 시행령 별표 (공공데이터포털)
 *     - 포인트 좌표           → 자체 수집 + 사용자 제보 검수
 * ==========================================================================*/

const DATA = (function () {
  'use strict';

  /* ------------------------------------------------------------- 강원 해안선 */
  // 고성 → 삼척. [lon, lat]
  const COASTLINE = [
    [128.438, 38.560], [128.443, 38.500], [128.455, 38.440], [128.478, 38.380],
    [128.508, 38.330], [128.545, 38.272], [128.578, 38.230], [128.598, 38.198],
    [128.615, 38.160], [128.628, 38.120], [128.652, 38.070], [128.700, 38.010],
    [128.762, 37.950], [128.795, 37.920], [128.832, 37.898], [128.858, 37.862],
    [128.872, 37.828], [128.905, 37.790], [128.948, 37.768], [128.985, 37.732],
    [129.028, 37.690], [129.048, 37.648], [129.062, 37.605], [129.098, 37.560],
    [129.122, 37.532], [129.142, 37.502], [129.158, 37.472], [129.172, 37.448],
    [129.202, 37.412], [129.232, 37.375], [129.268, 37.330], [129.298, 37.282],
    [129.315, 37.248], [129.332, 37.212], [129.345, 37.172], [129.352, 37.130],
    [129.348, 37.088]
  ];

  /* ------------------------------------------------------------------ 시군 */
  const SIGUNGU = [
    { id: 'goseong', name: '고성군',   lat: 38.38, station: 'DT_0094', color: '#5ee7c8' },
    { id: 'sokcho',  name: '속초시',   lat: 38.19, station: 'DT_0006', color: '#4fd2ff' },
    { id: 'yangyang',name: '양양군',   lat: 38.00, station: 'DT_0006', color: '#7ab6ff' },
    { id: 'gangneung',name: '강릉시',  lat: 37.76, station: 'DT_0092', color: '#a68cff' },
    { id: 'donghae', name: '동해시',   lat: 37.52, station: 'DT_0007', color: '#ff8ccb' },
    { id: 'samcheok',name: '삼척시',   lat: 37.28, station: 'DT_0093', color: '#ffb066' }
  ];

  /* ------------------------------------------------------------------ 어종 */
  // status: 'confirmed' = 널리 알려진 법정 규정 / 'verify' = 지자체 조례 확인 필요
  const SPECIES = {
    octopus:  { name: '대문어',   icon: '🐙', ban: '5.16 ~ 6.30 (강원)', size: '체중 600g 이하 포획금지', status: 'confirmed' },
    smallOct: { name: '왜문어(참문어)', icon: '🐙', ban: '지자체 고시 확인', size: '체중 300g 이하 포획금지', status: 'verify' },
    abalone:  { name: '전복',     icon: '🐚', ban: '지자체 조례 확인',   size: '각장 7cm 이하 포획금지', status: 'verify' },
    seaCucum: { name: '해삼',     icon: '🥒', ban: '지자체 조례 확인',   size: '조례별 상이',            status: 'verify' },
    urchin:   { name: '성게',     icon: '🦔', ban: '지자체 조례 확인',   size: '조례별 상이',            status: 'verify' },
    turban:   { name: '소라',     icon: '🐌', ban: '지자체 조례 확인',   size: '각고 5cm 이하 포획금지', status: 'verify' },
    mussel:   { name: '홍합',     icon: '🦪', ban: '-',                  size: '-',                      status: 'verify' },
    crab:     { name: '돌게·박하지', icon: '🦀', ban: '-',              size: '-',                      status: 'verify' },
    shrimp:   { name: '갯가재',   icon: '🦐', ban: '-',                  size: '-',                      status: 'verify' },
    rockfish: { name: '볼락·우럭', icon: '🐟', ban: '-',                 size: '-',                      status: 'verify' },
    seaweed:  { name: '돌미역·모자반', icon: '🌿', ban: '마을어업권 구역 채취 금지', size: '-',          status: 'confirmed' }
  };

  /* ---------------------------------------------------------------- 어촌계 */
  // rule: 'forbidden' 마을어업권(무단채취 불법) / 'permit' 조건부(요금·신고) / 'free' 자유구역
  const COOPS = [
    { id: 'c-daejin',   name: '대진어촌계',   sigungu: 'goseong',   rule: 'forbidden',
      note: '전복·해삼 종패 살포 구역. 잠수 채취 전면 금지.', contact: '고성군 해양수산과',
      span: [38.520, 38.470], width: 0.030 },
    { id: 'c-ayajin',   name: '아야진어촌계', sigungu: 'goseong',   rule: 'permit',
      note: '체험 프로그램 신청 시 지정 구역 내 채취 가능(유료).', contact: '아야진어촌계',
      span: [38.300, 38.255], width: 0.026 },
    { id: 'c-oeongchi', name: '외옹치어촌계', sigungu: 'sokcho',    rule: 'forbidden',
      note: '마을어업권 구역. 해삼·전복 무단 채취 시 수산업법 위반.', contact: '속초시 해양수산과',
      span: [38.185, 38.150], width: 0.024 },
    { id: 'c-namae',    name: '남애어촌계',   sigungu: 'yangyang',  rule: 'permit',
      note: '방파제 외곽 한정 개방. 야간 입어는 사전 연락 권장.', contact: '남애어촌계',
      span: [37.960, 37.918], width: 0.028 },
    { id: 'c-sacheon',  name: '사천진어촌계', sigungu: 'gangneung', rule: 'free',
      note: '해수욕장 구간은 개방. 단 7~8월 성수기 야간 출입 통제.', contact: '강릉시 해양수산과',
      span: [37.845, 37.808], width: 0.026 },
    { id: 'c-jeongdong',name: '정동진어촌계', sigungu: 'gangneung', rule: 'forbidden',
      note: '해안경계 철책 구간 포함. 야간 접근 자체가 통제된다.', contact: '강릉시 해양수산과',
      span: [37.705, 37.668], width: 0.022 },
    { id: 'c-eodal',    name: '어달어촌계',   sigungu: 'donghae',   rule: 'permit',
      note: '몽돌 구간 개방, 방파제 테트라포드 진입 금지.', contact: '동해시 해양수산과',
      span: [37.545, 37.512], width: 0.026 },
    { id: 'c-chuam',    name: '추암어촌계',   sigungu: 'donghae',   rule: 'forbidden',
      note: '명승 구역. 채취·야간 출입 모두 금지.', contact: '동해시 관광과',
      span: [37.490, 37.462], width: 0.022 },
    { id: 'c-jangho',   name: '장호어촌계',   sigungu: 'samcheok',  rule: 'permit',
      note: '투명카약 운영 구역과 겹침. 운영시간(09~18시) 외 이용.', contact: '장호어촌계',
      span: [37.268, 37.232], width: 0.030 },
    { id: 'c-galnam',   name: '갈남어촌계',   sigungu: 'samcheok',  rule: 'free',
      note: '해변 구간 개방. 여밭 안쪽은 어촌계 관리 구역.', contact: '삼척시 해양수산과',
      span: [37.212, 37.180], width: 0.026 }
  ];

  const RULE_META = {
    forbidden: { label: '채취 금지', color: '#ff5470', short: '금지' },
    permit:    { label: '조건부 허용', color: '#ffb020', short: '조건부' },
    free:      { label: '개방 구역', color: '#3ddc97', short: '개방' }
  };

  /* ---------------------------------------------------------------- 포인트 */
  /**
   * difficulty 1~5 / tideDep 1~5 (물때 의존도) / swellRisk 1~5 (너울 위험)
   * profile → FIELD.PROFILES 키
   */
  const SPOTS = [
    {
      id: 's-daejin', name: '대진 북방파제 여밭', sigungu: 'goseong', lat: 38.508, lon: 128.442,
      profile: 'reef', coastAngle: 0.15, seed: 1101, station: 'DT_0094', coop: 'c-daejin',
      species: ['octopus', 'turban', 'mussel', 'crab'],
      difficulty: 3, tideDep: 3, swellRisk: 4, night: true,
      parking: '방파제 입구 무료 20대', access: '주차 후 도보 3분, 테트라 구간 우회',
      summary: '강원 최북단 여밭. 간출암이 넓게 깔려 조위가 조금만 빠져도 무릎 수심 진입이 가능하다.',
      tips: ['북동풍 들어오면 여밭 전체가 파도에 덮인다. 풍향 확인 필수.',
             '민통선 인접 구간이라 해안 경계 시간대 확인.'],
      warnings: ['어촌계 마을어업권 구역 — 전복·해삼 채취 불가']
    },
    {
      id: 's-geojin', name: '거진 등대 밑 자갈밭', sigungu: 'goseong', lat: 38.442, lon: 128.462,
      profile: 'gravel', coastAngle: -0.1, seed: 1102, station: 'DT_0094', coop: null,
      species: ['crab', 'turban', 'mussel'],
      difficulty: 2, tideDep: 2, swellRisk: 3, night: true,
      parking: '등대 주차장 무료 15대', access: '데크 계단 하행 2분',
      summary: '몽돌·자갈 위주. 돌 뒤집기 중심의 입문 코스로 아이 동반 가능.',
      tips: ['자갈이 미끄럽다. 펠트창 신발 권장.'],
      warnings: []
    },
    {
      id: 's-ayajin', name: '아야진 갯바위', sigungu: 'goseong', lat: 38.278, lon: 128.552,
      profile: 'rock', coastAngle: 0.28, seed: 1103, station: 'DT_0094', coop: 'c-ayajin',
      species: ['octopus', 'turban', 'urchin', 'seaweed'],
      difficulty: 4, tideDep: 3, swellRisk: 5, night: true,
      parking: '해변 공영 40대(유료 1,000원)', access: '해변 남단 갯바위까지 도보 8분',
      summary: '강원에서 문어 확률이 가장 높다고 알려진 암반. 대신 너울이 직격하는 지형.',
      tips: ['너울 0.7m 넘으면 진입 포기 권장.', '체험 프로그램 신청 시 지정 구역 채취 가능.'],
      warnings: ['어촌계 조건부 구역 — 사전 신고 필요']
    },
    {
      id: 's-oeongchi', name: '외옹치 스카이워크 아래', sigungu: 'sokcho', lat: 38.172, lon: 128.612,
      profile: 'rock', coastAngle: 0.2, seed: 1104, station: 'DT_0006', coop: 'c-oeongchi',
      species: ['turban', 'mussel', 'crab'],
      difficulty: 3, tideDep: 2, swellRisk: 4, night: false,
      parking: '외옹치항 공영 30대', access: '바다향기로 산책로 경유 10분',
      summary: '접근성은 최고지만 마을어업권 핵심 구역. 눈으로 보는 코스로 추천.',
      tips: ['관광 동선과 겹쳐 야간 조명 많음 — 해루질 효율은 낮다.'],
      warnings: ['채취 금지 구역 — 적발 시 수산업법 위반']
    },
    {
      id: 's-daepo', name: '대포항 남쪽 갯바위', sigungu: 'sokcho', lat: 38.150, lon: 128.601,
      profile: 'rock', coastAngle: 0.1, seed: 1105, station: 'DT_0006', coop: null,
      species: ['octopus', 'crab', 'rockfish'],
      difficulty: 3, tideDep: 3, swellRisk: 3, night: true,
      parking: '대포항 공영 60대', access: '항 남단 방파제 뒤 갯바위 5분',
      summary: '항 인근이라 야간 접근이 안전한 편. 조과는 평범하지만 실패 확률이 낮다.',
      tips: ['항내 유출유·조업선 동선 주의.'],
      warnings: []
    },
    {
      id: 's-namae', name: '남애 3리 여밭', sigungu: 'yangyang', lat: 37.938, lon: 128.782,
      profile: 'reef', coastAngle: 0.35, seed: 1106, station: 'DT_0006', coop: 'c-namae',
      species: ['octopus', 'turban', 'urchin', 'crab'],
      difficulty: 3, tideDep: 4, swellRisk: 3, night: true,
      parking: '남애항 무료 40대', access: '해변 북단에서 여밭까지 도보 6분',
      summary: '강원에서 드물게 조간대 평탄면이 넓다. 물때 효과를 체감할 수 있는 몇 안 되는 곳.',
      tips: ['간조 -1h 진입, +1h 철수가 정석.', '여밭 끝단은 갑자기 수심이 떨어진다.'],
      warnings: ['어촌계 조건부 구역 — 방파제 외곽만 개방']
    },
    {
      id: 's-hujin', name: '후진 모래·자갈 혼합', sigungu: 'yangyang', lat: 38.055, lon: 128.665,
      profile: 'sand', coastAngle: 0.05, seed: 1107, station: 'DT_0006', coop: null,
      species: ['crab', 'shrimp', 'mussel'],
      difficulty: 1, tideDep: 2, swellRisk: 2, night: true,
      parking: '해변 갓길 무료', access: '주차 즉시 진입',
      summary: '가장 무난한 입문 포인트. 갯가재·돌게 위주로 손맛보다는 산책에 가깝다.',
      tips: ['이안류 주의 구간 표지 확인.'],
      warnings: []
    },
    {
      id: 's-sacheon', name: '사천진 갯바위', sigungu: 'gangneung', lat: 37.828, lon: 128.872,
      profile: 'rock', coastAngle: 0.22, seed: 1108, station: 'DT_0092', coop: 'c-sacheon',
      species: ['octopus', 'turban', 'mussel', 'crab'],
      difficulty: 3, tideDep: 3, swellRisk: 3, night: true,
      parking: '사천진해변 공영 80대', access: '해변 북단 갯바위 도보 4분',
      summary: '강릉권 대표 갯바위. 카페 거리 옆이라 심야에도 동선이 밝다.',
      tips: ['주말 심야에는 사람이 많아 포인트가 금방 훑린다. 평일 추천.'],
      warnings: []
    },
    {
      id: 's-anmok', name: '안목 방파제 라인', sigungu: 'gangneung', lat: 37.772, lon: 128.948,
      profile: 'breakwater', coastAngle: -0.2, seed: 1109, station: 'DT_0092', coop: null,
      species: ['crab', 'mussel', 'rockfish'],
      difficulty: 2, tideDep: 1, swellRisk: 3, night: true,
      parking: '안목 공영 100대(유료)', access: '방파제 진입로 도보 5분',
      summary: '테트라 사이 홍합·돌게. 물때 영향이 거의 없어 실패가 적다.',
      tips: ['테트라 진입은 사고 다발 구역. 구명조끼 필수.'],
      warnings: ['일부 구간 진입 통제 표지 있음']
    },
    {
      id: 's-jeongdong', name: '정동진 남측 암반', sigungu: 'gangneung', lat: 37.688, lon: 129.030,
      profile: 'rock', coastAngle: 0.12, seed: 1110, station: 'DT_0092', coop: 'c-jeongdong',
      species: ['turban', 'urchin', 'seaweed'],
      difficulty: 4, tideDep: 2, swellRisk: 4, night: false,
      parking: '정동진역 주변 유료', access: '해안 산책로 15분',
      summary: '지형은 좋지만 야간 통제 구간. 낮 물때 탐색용으로만 표기.',
      tips: [],
      warnings: ['채취 금지 + 야간 출입 통제']
    },
    {
      id: 's-eodal', name: '어달 몽돌 여밭', sigungu: 'donghae', lat: 37.530, lon: 129.115,
      profile: 'gravel', coastAngle: 0.18, seed: 1111, station: 'DT_0007', coop: 'c-eodal',
      species: ['octopus', 'turban', 'crab', 'mussel'],
      difficulty: 3, tideDep: 3, swellRisk: 3, night: true,
      parking: '어달해변 무료 30대', access: '해변 남단 몽돌 구간 3분',
      summary: '몽돌과 여밭이 섞여 있어 돌 뒤집기와 문어 탐색을 동시에 할 수 있다.',
      tips: ['몽돌이 굵어 발목 부상 주의.'],
      warnings: ['어촌계 조건부 — 테트라 구간 진입 금지']
    },
    {
      id: 's-chuam', name: '추암 촛대바위 주변', sigungu: 'donghae', lat: 37.476, lon: 129.146,
      profile: 'rock', coastAngle: 0.3, seed: 1112, station: 'DT_0007', coop: 'c-chuam',
      species: ['turban', 'urchin'],
      difficulty: 4, tideDep: 2, swellRisk: 5, night: false,
      parking: '추암 관광 주차장', access: '데크 경유 10분',
      summary: '경관 최상, 채취는 전면 금지. 가이드맵에는 “보는 포인트”로 수록.',
      tips: [],
      warnings: ['명승 구역 — 채취·야간 출입 금지']
    },
    {
      id: 's-jangho', name: '장호 투명바다 여밭', sigungu: 'samcheok', lat: 37.250, lon: 129.310,
      profile: 'reef', coastAngle: 0.4, seed: 1113, station: 'DT_0093', coop: 'c-jangho',
      species: ['octopus', 'turban', 'urchin', 'crab', 'rockfish'],
      difficulty: 3, tideDep: 4, swellRisk: 2, night: true,
      parking: '장호항 공영 50대(유료)', access: '해변 남단 여밭 도보 7분',
      summary: '만입 지형이라 너울이 죽는다. 강원 베타 구간에서 조건이 가장 안정적인 곳.',
      tips: ['카약 운영시간(09~18시)에는 구역이 겹친다. 야간 권장.',
             '투명도가 높아 라이트 조사 거리가 길다.'],
      warnings: ['어촌계 조건부 구역']
    },
    {
      id: 's-chogok', name: '초곡 용굴 아래 암반', sigungu: 'samcheok', lat: 37.322, lon: 129.268,
      profile: 'rock', coastAngle: 0.25, seed: 1114, station: 'DT_0093', coop: null,
      species: ['octopus', 'turban', 'mussel', 'crab'],
      difficulty: 4, tideDep: 3, swellRisk: 4, night: true,
      parking: '초곡항 무료 25대', access: '촛대바위길 데크 12분',
      summary: '암반 굴곡이 심해 문어 은신처가 많다. 대신 발디딤이 나쁘다.',
      tips: ['데크 폐장 시간 확인. 우회로는 미끄럽다.'],
      warnings: []
    },
    {
      id: 's-galnam', name: '갈남 해변 여밭', sigungu: 'samcheok', lat: 37.196, lon: 129.336,
      profile: 'reef', coastAngle: 0.2, seed: 1115, station: 'DT_0093', coop: 'c-galnam',
      species: ['octopus', 'turban', 'urchin', 'seaweed', 'crab'],
      difficulty: 2, tideDep: 4, swellRisk: 2, night: true,
      parking: '갈남항 무료 20대', access: '해변에서 바로 진입',
      summary: '완만한 여밭 + 개방 구역. 베타 테스트 1순위로 추천하는 포인트.',
      tips: ['여밭 안쪽은 어촌계 관리 구역이라 경계 표지 확인.'],
      warnings: []
    }
  ];

  /* ------------------------------------------------------------- 추천 코스 */
  const COURSES = [
    {
      id: 'course-samcheok', name: '삼척 야간 여밭 1박2일', badge: '베타 추천',
      desc: '너울이 죽는 만입 지형만 이어 붙인 안전 코스. 초보 동반 가능.',
      stops: ['s-jangho', 's-galnam', 's-chogok'],
      season: '5월 ~ 10월', duration: '1박 2일'
    },
    {
      id: 'course-gangneung', name: '강릉 당일치기 입문', badge: '초보',
      desc: '주차·조명·편의시설이 갖춰진 구간. 첫 해루질에 적합.',
      stops: ['s-sacheon', 's-anmok'],
      season: '연중', duration: '반나절'
    },
    {
      id: 'course-goseong', name: '고성 문어 원정', badge: '숙련',
      desc: '문어 확률이 높은 대신 너울 리스크가 큰 구간. 장비·경험 필요.',
      stops: ['s-ayajin', 's-daejin', 's-geojin'],
      season: '9월 ~ 12월', duration: '1박 2일'
    }
  ];

  /* --------------------------------------------------------- 어촌계 폴리곤 */
  /** 위도로 해안선 경도를 보간 (해안선이 남북 단조라는 성질 이용) */
  function coastLonAt(lat) {
    for (let i = 0; i < COASTLINE.length - 1; i++) {
      const a = COASTLINE[i], b = COASTLINE[i + 1];
      if (lat <= a[1] && lat >= b[1]) {
        const t = (a[1] - lat) / (a[1] - b[1]);
        return a[0] + (b[0] - a[0]) * t;
      }
    }
    return lat > COASTLINE[0][1] ? COASTLINE[0][0]
                                 : COASTLINE[COASTLINE.length - 1][0];
  }

  /**
   * 해안선을 따라 span 구간의 폴리곤을 만든다 (해측으로 width 만큼 확장).
   * 실서비스에서는 어업권원부의 실제 좌표 폴리곤으로 대체된다.
   */
  function coopPolygon(coop, widthOverride) {
    const latTop = coop.span[0], latBot = coop.span[1];
    const width = widthOverride != null ? Math.max(coop.width, widthOverride) : coop.width;
    const steps = 14;
    const inner = [], outer = [];
    for (let i = 0; i <= steps; i++) {
      const lat = latTop + (latBot - latTop) * (i / steps);
      const lon = coastLonAt(lat);
      // 해측 경계는 약간 부풀려 자연스러운 구역 느낌을 준다
      const bulge = Math.sin((i / steps) * Math.PI) * 0.35 + 0.65;
      inner.push([lon, lat]);
      outer.push([lon + width * bulge, lat]);
    }
    return inner.concat(outer.reverse());
  }

  return {
    COASTLINE: COASTLINE,
    SIGUNGU: SIGUNGU,
    SPECIES: SPECIES,
    COOPS: COOPS,
    RULE_META: RULE_META,
    SPOTS: SPOTS,
    COURSES: COURSES,
    coopPolygon: coopPolygon,
    coastLonAt: coastLonAt,
    spotById: function (id) { return SPOTS.filter(function (s) { return s.id === id; })[0]; },
    coopById: function (id) { return COOPS.filter(function (c) { return c.id === id; })[0]; }
  };
})();

if (typeof module !== 'undefined') module.exports = DATA;
