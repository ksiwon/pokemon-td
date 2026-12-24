# assets-src — 원본 에셋 보관소 (배포되지 않음)

`public/` 밖에 있으므로 빌드 산출물(`dist/`)에 들어가지 않는다.
배포되는 건 여기서 만들어낸 `public/images/**.webp` 와 `public/sounds/dj-pikachu-*.m4a` 뿐이다.

> **2026-12-24부터 맵과 메뉴 배경은 여기 그림을 쓰지 않는다.** `scripts/genMaps.mjs`(`npm run gen:maps`)가 경로와 장애물 표에서
> 도트 SVG 를 바로 그린다. 아래의 맵 절차(비트맵 생성·썸네일·변환)는 기록으로만 남긴다.

## 왜 나눴나

맵 배경 PNG가 장당 4~6.7MB(2528×1696)였고, 맵 선택 화면이 그 8장을 카드 배경으로
그대로 깔았다. **화면 한 번 여는 데 약 44MB** — Netlify 무료 한도(100GB/월)를
하루 5GB 페이스로 태우던 주범이었다.

| | 이전 | 이후 |
|---|---|---|
| 맵 배경 8장 | 44 MB (PNG, 2528px) | 1.2 MB (WebP, 1920px) |
| 맵 선택 화면 1회 | 44 MB | 0.11 MB (480px 썸네일) |
| 로고 2종 | 1.0 MB (PNG, 800px) | 0.06 MB (WebP, 400px) |

## 다시 만들 때

게임 캔버스는 960×640 CSS px라 2배 DPI를 감안해 1920px이면 충분하다.
맵 카드는 폭 ~300px라 480px면 선명하다.

```bash
cd assets-src/maps
for f in *.png; do n="${f%.png}"
  [ "$n" = "battle_field" ] && continue          # 아레나 배경은 규격이 다르다(아래 참조)
  ffmpeg -y -i "$f" -vf scale=1920:-2 -c:v libwebp -quality 82 -compression_level 6 "../../public/images/maps/$n.webp"
  ffmpeg -y -i "$f" -vf scale=480:-2  -c:v libwebp -quality 76 -compression_level 6 "../../public/images/maps/thumbs/$n.webp"
done
```

`battle_field`는 TFT 배틀 아레나 보드(528px) 배경 전용이라 규격이 다르다.
원본이 1110×1110뿐이라 1920으로 뽑으면 **업스케일**만 되고 용량이 2.5배(55KB→141KB)로 뛴다.
썸네일도 쓰이지 않으므로 만들지 않는다.

```bash
ffmpeg -y -i battle_field.png -vf scale=1056:-2 -c:v libwebp -quality 82 -compression_level 6 \
  ../../public/images/maps/battle_field.webp
```

```bash
cd assets-src/logos
for f in *.png; do n="${f%.png}"
  ffmpeg -y -i "$f" -vf scale=400:-2 -c:v libwebp -quality 88 -compression_level 6 "../../public/images/$n.webp"
done
```

## 주의

`public/images/*`는 파일명이 고정이고 netlify.toml에서 30일 캐시가 걸려 있다.
이미지를 교체하면 **파일명을 바꾸거나** Netlify 캐시를 비워야 유저에게 반영된다.

## 맵 배경 v2 (2026-12-03) — 경로에 정확히 맞춘 생성 배경

예전 배경은 지형(절벽·동굴 벽)이 실제 경로와 무관했고, 길은 코드가 반투명 선으로 덧그렸다.
v2는 **경로 데이터로 만든 가이드 그림**을 OpenAI 이미지 모델(`gpt-image-2.6-sunburst`, images/edits)에
넣어 길이 그림 속에 정확한 자리로 들어가게 했다. 그래서 GameCanvas의 도로 오버레이를 지웠다.

- 원본: `assets-src/maps/<id>.png` (1536×1024 = 게임 960×640의 1.6배, 비율 동일)
- 배포: `public/images/maps/<id>-v3.webp`(q78) · `thumbs/<id>-v3.webp`(480w, q68)
  — 파일명을 바꾼 이유: `/images/*` 30일 캐시. 옛 그림(길 없음)이 캐시에 남으면 길이 사라진다.
- 경로는 `MapData.backgroundImage`·`mapThumbnail`·`mapBackgroundById` 로만 얻는다(문자열 조립 금지).

### 다시 만들 때 (`assets-src/maps/gen/`)

1. `paths.json` 을 `src/data/maps.ts` 의 paths(타일 단위)와 맞춘다 — **경로를 바꾸면 배경도 다시 만들어야 한다.**
2. `python guide.py` → `guide_<id>.png`(평면 가이드)·`mask_<id>.png`(정답 길 마스크). 외곽선 가이드(`guide2_`)와
   좌표 문장(`geo.json`)은 이번 세션 스크래치 스크립트로 만들었다: 마스크 가장자리 4px를 어두운 선으로 칠하고,
   각 구간의 픽셀 범위를 문장으로 적는다. 여러 경로가 겹치는 맵(넓은 초원)은 마스크에 1px 틈이 생기니 닫고 쓸 것
   (틈에 외곽선이 그려지면 모델이 길 한가운데에 선을 그린다).
3. `node gen2.mjs <id> <tag>` — 키는 `coding/medial/server/.env` 의 `OPENAI_API_KEY`. 1장 ~40초, 맵당 2~3장 뽑아 고른다.
4. `python edge.py <id> out/<id>_<tag>.png` — 각 직선 구간에 수직 단면을 떠 실제 가장자리를 찾고 기대 위치와의
   오차(게임 px)를 낸다. **p90 ≤ ~4px** 만 채택. 장식 테두리가 있으면 1~3px 바이어스가 생기는 건 정상.
   `measure.py` 는 빨간 정답 경계선을 그린 확인용 이미지(`_chk.jpg`)를 만든다 — 눈으로도 반드시 본다.
5. 변환: `ffmpeg -i <id>.png -c:v libwebp -quality 78 -compression_level 6 ../../public/images/maps/<id>-v2.webp`
   (썸네일은 `-vf scale=480:-2 -quality 68`). 다시 만들 땐 `-v4` 처럼 파일명을 올린다.

### v3 — 길만 사실적으로 다시 칠하기 (같은 날)

v2 길은 굵은 검은 윤곽선 + 민무늬라 스티커처럼 보였다. v3는 v2 그림에서 **길만** 다시 칠했다.

1. `python roadmask.py` → `road/editmask_<id>.png` (길 + 16px 띠만 투명 = 편집 영역)
2. `node road.mjs <id> <tag> [nomask]` — 맵별 길 재질(흙길 바퀴 자국·자갈길·모래 발자국·눈길 썰매 자국…)을 적은 편집.
   **화면 끝에서 끝까지 가로지르는 길(초원 직선·넓은 초원·설산)은 마스크를 주면 그 띠를 검게 비워 돌려준다** —
   `nomask` 로 통째 편집하고 아래 합성에 맡긴다.
3. `python roadcomp.py` — 결과를 길+12px 띠(3px 블러)로만 원본 위에 합성한다. 길 밖은 v2와 픽셀 단위로 같고,
   경계가 흔들려도 띠 밖으로는 못 나간다. 질감 있는 길은 `measure.py` 색 분류가 틀리니(미스율 과대) 정답 경계선을
   그린 확인판을 **눈으로** 본다.

메뉴 배경(`public/images/backdrops/<id>.webp`)은 `scenery.mjs` 로 맵 그림에서 길을 통째로 지운 풍경판이다
(`assets-src/backdrops/`). 길 윤곽이 2배로 커져 메뉴 카드 뒤 구분선처럼 보이던 문제 때문 — `src/styles/pixel.ts` 의
`BACKDROP_SCENERY`.

### 칸 격자 합성 (같은 날, v3 파일명 그대로 덮어씀)

장애물 칸 표(`src/data/mapObstacles.ts`)가 **기준**이고 그림이 표를 따른다. 그 전엔 그림을 보고 표를 찍어서,
풀숲·바위가 배치 가능한 칸에 걸치거나 막힌 칸이 반쯤 맨땅이었다. 지금은 칸 단위로 잘라 합성해 경계가 정확히 같다.

`assets-src/maps/gen/grid/` — `python run.py <id>` (맵당 API 5회, `runall.py`는 8장 병렬):

1. `prep.py` · `masks.py` — 표에서 길/막힌 칸/빈 칸 목록과 마스크.
2. `gridgen.mjs` → `edit.mjs clean` — 빈 칸만 물건 없는 맨땅으로 지운다(`s1_<id>.png`).
3. `edit.mjs fill` ×2 — 막힌 칸만 장애물로 채운 후보(`e2`·`e3`). **마스크를 줘도 엉뚱한 자리에 그리거나 화면 가장자리를
   검게 흐리는 일이 잦다** — 그래서 후보일 뿐이고 아래에서 칸별로 고른다.
4. `sheet.mjs` — 화면 전체를 그 맵의 장애물로 빽빽이 채운 「장애물 판」.
5. `compose.py <id> [x-y=src …]` — 빈 칸은 `s1`(흐려진 칸은 가장 가까운 멀쩡한 맨땅 칸 복사), 막힌 칸은 원본이 꽉 찼으면
   (원본 땅 색과 45 이상 다른 픽셀 ≥ 70%) 원본, 아니면 장애물 판의 같은 자리. 꽉 참 판정이 풀 위의 언덕·울타리를
   못 잡으니 확인판(`check.py`)을 **눈으로** 보고 칸별로 덮어쓴다. 이번에 쓴 덮어쓰기:
   - easiest_straight: `9-2 10-2 11-2 12-2 10-3 11-3 0-7 1-7 2-7 3-7` = e2
   - easy_loop: 안쪽 덩어리 전부(`2-2 3-2 11-2 12-2 12-3 2-4 6-4 7-4 8-4 6-5 7-5 8-5 2-6 2-7 3-7 12-6 11-7 12-7`) = e3
   - hard_straight_wide: `0-0 0-1 1-1 1-7 1-8 1-9 12-0 13-0 13-7 14-1 14-7` = sheet

`compose.py`는 `assets-src/maps/<id>.png`를 「원본」으로 읽는데 그 파일이 이제 합성 결과다. 표를 바꿔 다시 할 때는
그대로 돌리면 된다(이미 칸에 맞는 그림이 원본이 된다). 중간 산출물(png)은 저장소에 두지 않는다.

### 자연스럽게 다시 그리기 (같은 날, 칸 격자 합성 다음 — 지금 배포본)

칸 격자 합성은 칸 경계에서 그림을 잘라 붙여서 장애물이 네모 블록으로 끊기고, 빈 칸 바닥이 단색이 됐다.
그래서 합성본을 「배치도」로만 쓰고 그림 전체를 한 번에 다시 그렸다(`assets-src/maps/gen/grid/`):

1. `python natguide.py <id> <work>` — 합성본에서 막힌 칸 덩어리의 바깥선을 **안쪽으로만** 8~26px 불규칙하게 깎고
   모서리를 둥글린 가이드(`ng_<id>.png`). 밖으로는 넓히지 않으니 빈 칸은 빈 칸 그대로다. 화면 가장자리 쪽은 안 깎는다.
2. `NAT_REF=<v3 원본.png> node natgen.mjs <id> <work> <tag>` — 가이드 + v3 원본(바닥 질감 참고) 두 장을 넣어 전체 편집.
   장애물은 「지금 자리·크기 그대로, 윤곽만 자연스럽게, 반쯤 잘린 물건 없이」, 빈 땅은 「v3 같은 풍부한 바닥 무늬, 물건 금지」.
   맵당 2~3장 뽑는다(1장 ~50초).
3. `python natfinal.py <id> <work> <정답 길 마스크> <tag…>` — 칸 검사(빈 칸 물건 비율·막힌 칸 덮인 비율)와 확인판.
   **수치는 참고용** — 보라 바닥(고대 유적)·갈색 동굴은 벽과 바닥 색이 비슷해 「덜 덮임」이 과하게 나오고, 잔디 줄무늬는
   「빈 칸 의심」으로 잡힌다. 확인판을 **눈으로** 보고 고른다. 이번에 고른 것: easiest_straight c, easy_loop a,
   extreme_aggro_shortcut c, extreme_central b, hard_dual_path b, hard_straight_wide b, medium_merge c, medium_multi_s b.
4. 길은 덮어 붙이지 않는다. `../edge.py` 로 잰 길 가장자리 오차가 v3 검증본과 1~2px 차이였고, 정답 길을 덮어 붙이면
   오히려 가이드의 밋밋한 땅이 길 옆에 네모 띠·이음선으로 남았다.

webp 는 같은 `-v3` 파일명으로 덮었다(v3 는 아직 배포 전). 바닥 무늬가 살아나 장당 260~440KB 로 조금 커졌다.

---

# audio — BGM 청크 (`assets-src/audio/dj-pikachu.m4a`)

## 왜 나눴나

57분짜리 36.8MB 한 덩어리였다. `html5:true`(= `<audio>`)로 흘리면 브라우저가
필요한 만큼만 받을 거라 생각했는데, 실측해 보니 아니었다.

- 재생이 시작되면 **파일 전체를 당긴다.** range 재요청까지 겹쳐 세션당 약 70MB.
- 그 크기는 브라우저 **디스크 캐시의 항목당 상한을 넘어** 캐시에 얹히지 않는다.
  영구 프로필로 브라우저를 껐다 켜도 매번 처음부터 다시 받았다.
  (같은 조건에서 3MB짜리는 2회차에 0바이트 — 크기가 분수령이다.)

무료 한도 100GB/월 ÷ 70MB ≈ **1,400세션**이 천장이었다.

| 40초 체류 기준 | 이전(단일 36.8MB) | 이후(5분 청크) |
|---|---|---|
| 첫 방문 | 42.8 MB | **6.0 MB** |
| 재방문(브라우저 재시작) | 29.0 MB | **0 MB** |

## 다시 만들 때

`-c copy` 라 **재인코딩이 없다** — 음질은 원본과 비트 단위로 같다.
(청크 12개 길이 합계 3409.728s vs 원본 3409.706s — 경계당 2ms)

```bash
ffmpeg -i assets-src/audio/dj-pikachu.m4a   -f segment -segment_time 300 -c copy -reset_timestamps 1   public/sounds/dj-pikachu-%02d.m4a
```

5분(300초)을 고른 이유: 청크가 3MB 안팎이라 브라우저 캐시에 확실히 들어가고,
짧은 세션이 통째로 한 청크만 받는다. 더 길게 자르면 캐시 이득이 사라지고,
더 짧게 자르면 파일 수와 이음새 횟수만 늘어난다.

**청크를 새로 만들면 `src/services/SoundService.ts` 의 `BGM_TRACKS` 배열도 맞춰야 한다.**
경로를 `${i}` 로 조립하지 않고 전부 적어 두는 이유는 이 README 위쪽 맵 이미지 항목과 같다.

## 주의

`public/sounds/*` 도 netlify.toml에서 30일 캐시가 걸려 있다. 트랙을 바꾸면
**파일명을 바꾸거나** Netlify 캐시를 비워야 반영된다.
