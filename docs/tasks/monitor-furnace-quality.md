# ONE MONITOR 진공로 모델 품질 올리기 (Blender)

상태: 설계 중
브랜치: `claude/project-thread-d4p31x`

## 목표

ONE MONITOR에서 진공로와 부대설비가 부드러운 모서리와 틈 음영을 가진 모델로 보입니다. 생김새, 크기, 밝기 인상은 지금과 같습니다. 진공로만 먼저 하고, 사용자가 전후 화면을 본 뒤에 다른 설비로 넓힙니다.

## 배경

- 원본은 `assets/models/plant/brazing.glb` (Draco, 338 KB). 진공로 `P_furnace_1`~`P_furnace_4`가 메시를 공유하고, 부대설비 `P_vacuum_side_object`, `_2`~`_4`도 공유합니다. 진공로 하나는 약 15,600 삼각형입니다.
- 문은 `door` 노드(위치 [1.73, 0, -2.29], `extras.open = -95`)로 떼어져 있습니다 (`tools/plant-assets/split-door.mjs`). 코드는 이름과 `extras`로 문을 찾습니다 (`js/one-library.js` `attachModel`, `js/monitor-sim.js` `movingNodes`).
- ONE MONITOR는 숨긴 `/sim?sim=<id>&mirror=1`의 장면을 three r147 `GLTFExporter`(최대 텍스처 1024)로 GLB로 바꿔 realvirtual에 넘깁니다 (`js/monitor-sim.js` `toGlb`). 그래서 법선과 AO 텍스처가 r147 로더 → r147 내보내기 → realvirtual 로더를 모두 통과해야 합니다.
- 재질의 결, 바닥 반사, 화면 공간 음영은 `js/monitor-look.js`가 이미 하고 있습니다. 여기서 다시 만들지 않습니다.
- 알려진 오류: 문 바깥쪽 손잡이와 허브가 돔을 뚫고 문 안쪽으로 나옵니다 (`mesh_0_door`, `mesh_2_door`의 작은 조각).
- 참고 구현: 저장소 밖 `detail.py`의 `add_plain()`(문 조각 찾기, 몸통 원통 매끈하게)과 `mats.py`. 렌더링용이라 노드 재질이 섞여 있으므로 그대로 옮기지 않습니다. `detail.py`의 `add()`는 사용자가 "너무 다른 느낌"이라고 거절한 것이므로 쓰지 않습니다.

## 할 일

1. `tools/plant-assets/refine-furnace.py` (새 파일) — Blender 배경 실행 스크립트.
   `blender -b --factory-startup -P tools/plant-assets/refine-furnace.py -- <입력.glb> <출력.glb>`
   - 공유 메시는 한 번만 고치고, 결과에서도 공유를 유지합니다.
   - 겹친 정점을 합치고, 몸통 원통과 문 돔의 각진 면을 매끈하게 합니다. 원통이 다각형으로 보이면 같은 반지름의 둥근 면으로 나눕니다.
   - 딱딱한 모서리에 실제 베벨(3~8 mm, 2단)과 면적 가중 법선을 줍니다. 얇은 판은 두께의 1/4을 넘지 않게 합니다.
   - 문: 닫힌 상태에서 밖에서 보이는 손잡이, 허브, 팔은 그대로 두고 돔 안쪽으로 나온 부분만 잘라 냅니다. 열린 문의 안쪽은 깨끗한 면이어야 합니다.
   - AO를 1024 × 1024 이하 텍스처로 굽습니다 (진공로용 1장, 부대설비용 1장). glTF `occlusionTexture`로 넣고 기본 색에는 곱하지 않습니다. 문은 몸통을 숨기고, 몸통은 문을 숨기고 따로 구워 문을 열었을 때 가짜 그늘이 남지 않게 합니다. 바닥 면을 두고 굽습니다. 가장 어두운 값은 0.35로 막습니다.
   - AO용 UV는 겹치지 않아야 하고, `button_set_1`의 기존 UV와 텍스처는 유지합니다. 프리미티브마다 UV 속성 구성이 같아야 합니다.
   - 재질 이름, 색, metallic, roughness는 원본 값을 그대로 둡니다. 새 부품(볼트, 단열판, 히터, 환기구)을 넣지 않습니다.
2. `assets/models/plant/brazing-monitor.glb` (새 파일) — 위 스크립트의 결과. Draco 압축.
3. `js/one-library.js` `plantGlb()` — 페이지 주소에 `mirror`가 있을 때만 `brazing` 대신 `brazing-monitor.glb`를 읽습니다. 읽지 못하면 원본을 읽습니다. 빌더와 일반 시뮬레이션은 지금 파일을 그대로 씁니다. `GLB`, `GLB_READY`의 키는 `brazing` 그대로입니다.

## 고칠 파일

- `tools/plant-assets/refine-furnace.py`, `assets/models/plant/brazing-monitor.glb`, `js/one-library.js`

이 밖의 파일은 고치지 않습니다.

## 건드리지 않는 것

- `brazing.glb`, `js/plant-data.js`, `js/monitor-look.js`, `js/monitor-sim.js`, `console2.html` (화면은 다른 작업이 바꾸는 중)
- 노드 이름, 계층, 위치, `extras.open`

## 완료 기준

- [ ] 노드 이름 · 부모 · 위치 · `extras`가 원본과 같음 (비교 명령과 출력 첨부)
- [ ] 각 `P_*` 노드의 바운딩 박스가 원본과 2 mm 이내로 같음 (문 손잡이를 자른 뒤에도 바깥 치수 유지)
- [ ] 진공로 하나 45,000 삼각형 이하, 파일 1.5 MB 이하
- [ ] 문 안쪽 면보다 안으로 나온 손잡이 · 허브 정점 0개
- [ ] `mirror`가 없는 페이지는 `brazing-monitor.glb`를 요청하지 않음
- [ ] `npm run check` 통과
- [ ] ONE MONITOR에서 문이 열리고 닫힘, 콘솔 오류 0건 (Claude 검수)
- [ ] 같은 PC, 같은 시점에서 프레임 속도가 원본의 90% 이상 (PC의 실제 GPU로 측정)

## 가정값

| 항목 | 값 | 구분 (받은 값 · 가정) |
|---|---|---|
| 베벨 | 3~8 mm, 2단 | 가정 |
| AO 가장 어두운 값 | 0.35 | 가정 (사용자가 어두운 진공로를 거절함) |

## 비판 기록

| 지적 (Codex) | 반영 | 이유 |
|---|---|---|

## 검수 기록

| 회차 | 결과 | 되돌려 보낸 내용 |
|---|---|---|
