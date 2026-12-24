# 프로틴레이더 iOS (맥의 Claude 가 이어받는 규칙)

- SwiftUI, iOS 17+. WebView 금지. `.xcodeproj` 는 올리지 않는다(`./setup.sh` 가 만든다).
- 웹 코드(`js/`, `scripts/`, `rules/`, `worker/`)는 고치지 않는다. 앱은 공개 JSON 을 읽기만 한다.
- 저장소 README 의 규칙 3가지를 지킨다.
  - 모르는 값은 0 이 아니다. 옵셔널과 `*_status` 로 두고 「—」로 보인다. `?? 0` 을 쓰지 않는다.
  - 판정은 빌드가 한 번만 한다. `js/score.js` 를 옮기지 않는다.
  - 근거 없는 판정을 올리지 않는다. 원재료가 없으면 「원재료 미확보」, `image_source` 없는 그림은 안 그린다.
- 매장(cvs, fr)과 쟁여두기(mart, online)는 섞지 않는다. 보류 건은 「정보 부족만」에서만 목록에 나온다.
- Core 셈은 XCTest 로 확인한다(`cd Core && swift test`). 견본: `node ios/tools/fixtures.mjs`. 촬영: `tools/shots.sh`.
- 화면 글은 우리말, 가운뎃점 대신 쉼표, 밝은 화면만, 누르는 곳 44pt 이상.

## 화면 표

| 웹 원본(`js/app.js`) | 상태 | Swift / 할 일 |
|---|---|---|
| 랭킹 (`renderRankingList`) | 1단계 끝 | `App/HomeView.swift` |
| 검색 (`js/search.js`) | 1단계 끝 | `App/SearchView.swift` |
| 상세 (`openDetailModal`) | 일부 | `App/ProductView.swift`. 남음: 운동 타이밍 메모, 지표 설명, 원재료 하나씩 보기 |
| 비교 (`openCompareModal`) | 1단계 끝 | `App/CompareView.swift` |
| 홈 (`renderHomeSections`) | 남음 | 새로 확인한 메뉴, 워싱 주의 |
| 내 기준 (`js/calc.js`, `js/combo.js`) | 남음 | 셈을 Core 로 옮기고 `tests/calc, combo, timing` 값으로 시험 |
| 바코드, 제보 (`js/scan.js`, `worker/`) | 남음 | 서버 쓰기. 제품 사진은 `image_source` 가 생기면 |
