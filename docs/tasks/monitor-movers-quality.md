# ONE MONITOR 지게차 · 대차 · 도포 셀 모델 품질 올리기 (Blender)

상태: 설계 중
브랜치: `claude/project-thread-d4p31x` (PR 38에 이어서)

## 목표

ONE MONITOR에서 지게차 AMR, 제품 적재 대차, 자동 도포 셀이 진공로와 같은 품질(둥근 모서리, 매끈한 면, 틈 음영)로 보입니다. 생김새, 크기, 색, 움직임은 지금과 같습니다.

## 배경

- 진공로에서 쓴 방식과 검사는 `tools/plant-assets/refine-furnace.py`, `docs/tasks/monitor-furnace-quality.md`에 있습니다. 같은 함수를 다시 만들지 말고 필요한 것은 공용 모듈로 옮겨 함께 씁니다.
- 지게차와 대차는 GLB가 아니라 코드로 그립니다: `js/one-library.js`의 `forklift()`, `productCart(p)`. 도형을 바로 돌려주는 동기 함수입니다. 역할별 재질은 `mat(role)` 하나를 모두가 함께 씁니다.
- 지게차의 `forks` 노드는 코드가 `position.y`로 올리고 내립니다 (`js/sim-build.js` `setForks`, `js/monitor-sim.js` `movingNodes`).
- 시뮬레이션이 만드는 대차는 한 가지입니다: `{ variant: 'product', levels: 4, cols: 2, rows: 4, fill: 0 }` (`js/sim-build.js` 약 298 · 481줄). 다른 값의 대차는 지금 코드 그대로 둡니다.
- 도포 셀은 `assets/models/plant/autopaste.glb`입니다 (Draco 아님, 1.9 MB). `P_cell_base` 4개(6,118 삼각형), 로봇 `P_robot_hold`(80,386) · `P_robot_disp`(58,738), 양팔 AMR `P_amr`(77,582)이 메시를 공유합니다. 관절 노드 `J1`~`J6`의 `extras.axis`를 코드가 읽습니다. `c12`는 투명 덮개입니다.
- 진공로 결과에서 배운 것: 모델만 바꾸면 멀리서는 차이가 작습니다. 베벨은 부품이 허락하는 한 크게 잡습니다.

## 할 일

1. `tools/plant-assets/refine-movers.py` (새 파일, 필요하면 공용 모듈 `tools/plant-assets/refine_common.py`) — Blender 배경 실행. 지게차 · 대차의 원본 도형은 `js/one-library.js`를 실제로 실행해 얻은 GLB를 입력으로 씁니다 (치수를 손으로 옮겨 적지 않음). 얻는 방법도 다시 실행할 수 있는 스크립트로 둡니다.
2. 지게차 → `assets/models/plant/forklift-monitor.glb`
   - 차체, 배터리 탑, 덮개, 마스트에 베벨(차체 · 탑의 윗모서리 8~15 mm, 마스트 · 틀 2~4 mm). 바퀴와 원통은 둥글게.
   - AO는 `forks` 노드를 몸통과 따로 굽습니다 (포크를 올려도 가짜 그늘이 남지 않게). 바닥 면을 두고 굽습니다.
   - 발광(`glowA`), 렌즈, 비상정지 재질은 AO를 넣지 않습니다.
3. 대차 → `assets/models/plant/cart-monitor.glb`
   - 틀과 선반 모서리 2~4 mm. 판 두께(12~30 mm)의 1/4을 넘지 않게.
   - AO는 빈 대차로 굽습니다. 가운데 유리판(`glass`)에는 넣지 않고 굽는 동안 가림에서도 뺍니다. 선반 안쪽이 어두워지지 않게 가장 어두운 값을 0.5로 막습니다.
4. 도포 셀 → `assets/models/plant/autopaste-monitor.glb`
   - `P_cell_base`: 베벨과 AO. 투명 덮개 `c12`는 모양을 그대로 두고 가림에서 뺍니다.
   - 로봇과 양팔 AMR: 이미 삼각형이 많으므로 면을 늘리지 않습니다. 꺾인 면을 매끈하게 하는 법선 정리만 하고, AO는 링크마다 따로 굽습니다 (다른 링크의 그늘을 넣지 않음).
   - 관절 노드, `extras.axis`, 노드 이름 · 계층 · 위치 · 메시 공유는 그대로입니다. 작업물 `work`는 모양을 바꾸지 않습니다.
5. `js/one-library.js` — ONE MONITOR(`mirror`)일 때만 새 파일을 씁니다.
   - `plantGlb()`: `brazing`과 같은 방식으로 `autopaste`를 더합니다. 읽지 못하면 원본.
   - `forklift()` · 대차: 동기 함수이므로 `mirror`이면 두 GLB를 미리 읽고, 지금 도형을 먼저 돌려준 뒤 다 읽으면 알맹이만 바꿉니다. 시뮬레이션이 준비됐다고 알리기(`ONE_SIMB.ready()`) 전에 바뀌어 있어야 GLB 내보내기에 새 모델이 들어갑니다. 기존 `placeholder` 규칙(`js/sim-build.js` 약 842줄)을 쓸 수 있으면 그것을 씁니다. 읽지 못하면 지금 도형을 그대로 둡니다.
   - 바깥 그룹과 `forks` 노드 객체는 바꾸지 말고 자식만 바꿉니다. 이미 `forks`를 잡고 있는 코드와 `movingNodes`가 그대로 동작해야 합니다.
   - 대차는 위의 한 가지 값일 때만 바꿉니다.
   - 처음 여는 경우와 `다시 재생`(숨긴 화면을 새로 여는 경우)에서 노드 이름과 순서가 같아야 합니다 (`js/monitor-sim.js`의 `restart`가 이름 경로로 맞춥니다).

## 고칠 파일

- 위 새 파일, `tools/plant-assets/refine-furnace.py`(공용 모듈로 옮길 때만, 결과 GLB는 바이트가 같아야 함), `js/one-library.js`

이 밖의 파일은 고치지 않습니다. `js/sim-build.js`를 꼭 고쳐야 하면 고치지 말고 이유를 적습니다.

## 건드리지 않는 것

- `autopaste.glb`, `js/plant-data*.js`, `js/monitor-look.js`, `js/monitor-sim.js`, `console2.html`, 진공로 결과
- ONE BUILDER와 일반 ONE SIMULATION의 모습
- 리프트 AMR, 다른 모양의 대차 (이번 범위 아님)

## 완료 기준

- [ ] 도포 셀: 노드 이름 · 부모 · 위치 · `extras` · 메시 공유가 원본과 같음
- [ ] 지게차 · 대차 · 각 `P_*`의 바운딩 박스가 원본과 2 mm 이내
- [ ] 삼각형: 지게차 15,000 이하, 대차 8,000 이하, `P_cell_base` 25,000 이하, 로봇 · 양팔 AMR은 원본 이하
- [ ] 파일: 지게차 0.8 MB, 대차 0.5 MB, 도포 셀 3.5 MB 이하
- [ ] 포크를 0 · 중간 · 최고로 올려도 몸통과 포크에 떠 있는 그늘 없음
- [ ] `mirror`가 없는 페이지는 새 파일 세 개를 요청하지 않음, 파일이 없거나 깨져도 원본 모습으로 열림
- [ ] 예시 공정 B에서 `ONE_SIMB`를 원본과 새 모델로 각각 3시간 돌린 결과(완성 수, 재공, 지게차 위치)가 같음
- [ ] 다시 재생 뒤에도 지게차, 대차, 로봇이 움직임
- [ ] `npm run check` 통과
- [ ] 프레임 속도: 예시 공정 B 전체 보기, 도포 셀 앞, 지게차 앞에서 PR 38 현재 상태의 90% 이상
- [ ] 화면 검수 (Claude)

## 가정값

| 항목 | 값 | 구분 (받은 값 · 가정) |
|---|---|---|
| 베벨 크기 | 할 일에 적은 값 | 가정 |
| AO 가장 어두운 값 | 지게차 · 도포 셀 0.35, 대차 0.5 | 가정 |

## 비판 기록

| 지적 (Codex) | 반영 | 이유 |
|---|---|---|

## 검수 기록

| 회차 | 결과 | 되돌려 보낸 내용 |
|---|---|---|
