# 물때길 🌊 — 해루질 가이드맵 (강원 베타 데모)

일본 여행 가이드북처럼 큐레이션된 해루질 지도.
**물때를 등고선으로 그리고**, 어촌계 구역을 겹치고, 기상까지 한 화면에서 판단한다.

### 🔗 배포 주소

**https://wnstjd5959.github.io/neon-bounce/haerujil/**

`main` 또는 `claude/harugeul-guide-map-yucghr` 에 푸시하면
`.github/workflows/pages.yml` 이 저장소 루트를 GitHub Pages 로 발행한다.

| 경로 | 내용 |
|---|---|
| `/neon-bounce/` | NEON BOUNCE (기존 게임) |
| `/neon-bounce/haerujil/` | 물때길 |

> Pages 소스가 **Settings → Pages → Source = GitHub Actions** 여야 한다.

### ⚠ 공개 배포용 안전장치

실사용자에게 링크가 돌아가므로 아래를 넣어뒀다. 데모 성격이 바뀌면 같이 조정할 것.

- **진입 고지 모달** — 첫 방문 1회 강제 노출. 어떤 데이터가 가짜인지 항목별로 명시.
  (`localStorage: muldaegil.gate.v1`, 헤더 `샘플 데이터` 칩으로 재열람)
- **상시 칩** — 헤더에 `샘플 데이터` 상시 노출 (모바일 포함)
- **점수 카드 표기** — "샘플 기상 데이터 기준 · 실제 예보 아님"
- **`noindex`** — 검색 노출 차단. 사내 링크 공유 전용.

## 실행

```
haerujil/index.html 을 브라우저로 열면 끝. (빌드·의존성 없음)
```

> 로컬 파일(`file://`)로도 동작한다. 정적 서버로 열려면:
> `cd haerujil && python3 -m http.server 8777`

## 조작

| 동작 | 결과 |
|---|---|
| 지도 휠 / 드래그 | 확대·이동 (광역 뷰) |
| 핀 클릭 | 포인트 선택 → 상세 패널 |
| 핀 더블클릭 | 포인트 뷰(등고선)로 전환 |
| 하단 스크러버 드래그 | 시간 이동 — 등고선이 따라 움직인다 |
| ▶ 하루 재생 | 24시간 자동 재생 |
| ⏭ 다음 골든타임 | 다음 간조 시각으로 점프 |
| 조위 강조 슬라이더 | 정선 이동을 ×1~×8로 과장 (동해 조차가 작아서) |

## 화면 구성

- **광역 뷰** — 해안선 + 등심선(수심) + 어촌계 구역 + 포인트 핀(색=해루질 지수)
- **포인트 뷰** — 조간대 지형 위에 **시간별 정선(汀線)을 등고선으로 중첩**, 골든존 강조
- **하단 스크러버** — 조위 곡선 + 체감 정선(조위+너울) + 골든타임 밴드 + 야간 음영
- **상세 패널** — 지수 분해 · 어촌계 규정 · 금어기 · 접근 정보 · 현장 팁

## 파일 구조

```
haerujil/
├── index.html          레이아웃 + 진입 고지 모달
├── og.png              메신저 링크 미리보기 이미지 (1200×630)
├── css/app.css         스타일 (다크 · 야간 조업 전제)
├── js/
│   ├── tide.js         조화 조석 · 물때 · 일출일몰 · 월령
│   ├── field.js        절차적 조간대 지형 + marching squares 등고선
│   ├── data.js         강원 베타 목업 데이터셋 (포인트/어촌계/어종/코스)
│   ├── providers.js    외부 API 어댑터 (Mock ↔ KHOA/KMA 교체 지점)
│   ├── score.js        ★ 해루질 지수 — 가중치 튜닝은 전부 여기
│   ├── map.js          캔버스 렌더러 (광역 / 포인트)
│   └── app.js          상태 · UI · 하단 스크러버
└── docs/
    ├── PLAN.md         기획서 + 열린 질문 (여기에 의견 주세요)
    └── DATA-SOURCES.md API 연동 가이드
```

## 튜닝 포인트

| 바꾸고 싶은 것 | 위치 |
|---|---|
| 지수 가중치 | `js/score.js` → `WEIGHTS` |
| 너울 런업 계수 | `js/score.js` → `RUNUP_K` |
| 등급 컷·문구 | `js/score.js` → `GRADES` |
| 포인트 추가/수정 | `js/data.js` → `SPOTS` |
| 어촌계 구역 | `js/data.js` → `COOPS` |
| 지형 성격(바닥질) | `js/field.js` → `PROFILES` |
| 조화상수(조차) | `js/tide.js` → `STATIONS` |
| 등고선 간격(시간) | `js/app.js` → `st.contourStepH` |

## 실데이터 전환

```js
Providers.use({
  tide:    new Providers.KhoaTideProvider(KEY, '/api/khoa'),
  weather: new Providers.KmaWeatherProvider(KEY, '/api/kma')
});
```
상세는 `docs/DATA-SOURCES.md` 참고. **공공 API는 CORS 미허용이라 프록시 서버가 필수다.**

## ⚠ 고지

**모든 좌표 · 어촌계 구역 · 금어기 · 기상 표기는 UI 검증용 샘플 데이터다.**
기상·파고는 날짜 시드 랜덤이고, 포인트와 어촌계 구역은 전부 가상이다.
(조위·일출·월령만 실제 계산이며, 관측소 조화상수는 근사값이다.)

마을어업권 구역 내 무단 채취는 수산업법 위반이며,
실제 출조 판단은 기상청·국립해양조사원 예보로 직접 확인해야 한다.

개인 사이드 프로젝트이며 특정 기업·기관의 공식 서비스가 아니다.
