# Pokémon Aegis 소개 영상 — 처음부터 다시 만들기

새 PC에서 아래 순서대로 명령을 돌리면 같은 구성의 영상이 나온다. 무엇을 왜 그렇게 찍고 잘랐는지(큐 시트 · 편집 결정)는 `docs/promo/REELS-PLAN.md`, 곡 측정은 `docs/promo/PREP.md`, 공통 규칙은 `../games-post/_common/trailers/REPLAN.md` §7 · §8.

모든 명령은 **이 리포 루트**에서 돌린다. 손으로 정한 입력(편집표 · 컷 시각 · 장면 정의 · 자막)은 전부 git에 있는 코드다: `edits.mjs`(편집표 · 곡 배치) · `shots.mjs`(장면) · `cards.mjs`(자막 카드) · `stage.js`(촬영용 게임 상태 갈고리). git 무시 폴더에만 있는 사람이 만든 입력은 없다.

## 0. 준비물

| 준비물 | 비고 |
|---|---|
| Node 22 · npm | 이 리포는 npm(`package-lock.json`)이다 |
| ffmpeg · ffprobe | PATH에 있어야 한다. 윈도 `winget install Gyan.FFmpeg`, 맥 `brew install ffmpeg`. 드로우텍스트(`review.mjs`)에 `libfreetype`이 든 빌드(풀 빌드) 권장 |
| Playwright Chromium | `npm ci` 뒤 `npx playwright install chromium` |
| Pretendard OTF | 자막 카드 글꼴. `Pretendard-Medium` · `-SemiBold` · `-Bold` · `-ExtraBold` · `-Black` `.otf` 다섯 개를 [Pretendard 릴리스](https://github.com/orioncactus/pretendard/releases)에서 받아 설치한다(윈도: 사용자 글꼴 `%LOCALAPPDATA%\Microsoft\Windows\Fonts` 또는 `C:\Windows\Fonts`, 맥: `~/Library/Fonts`). 설치돼 있어야 `lib.mjs` `pretendardCss()`가 찾아 카드에 박는다. 없으면 jsDelivr CSS로 돌아가지만 글꼴이 늦게 떠 달라질 수 있어 설치를 권한다 |
| 인터넷 | 촬영 때 게임이 PokeAPI(`pokeapi.co`)와 스프라이트(`raw.githubusercontent.com`)를 받는다. 막힌 망에서는 `lib.mjs` `mirrorRaw`가 스프라이트를 jsDelivr 미러로 돌려 받는다 |
| 디스크 | 촬영 프레임(JPEG)만 약 2.5 GB(`take/16x9` 1.4 GB + `take/16x9w` 1.1 GB), 편집 중간물 약 0.7 GB, 곡 캐시 약 0.1 GB. 넉넉히 6 GB 비워 둔다 |
| Python | 이 파이프라인에는 필요 없다(레퍼런스 영상 측정 `../games-post/_common/trailers/refgrammar.py`에만 numpy · librosa) |

리포 밖에서 따로 받을 입력은 **없다**. 곡은 이 리포의 `assets-src/audio/dj-pikachu.m4a`(게임이 쓰는 자기 BGM, 롬과 무관)에서, 로고는 `assets-src/logos/pokemon-aegis.png`에서 읽는다 — 둘 다 git에 있다. 게임은 오프라인 모드로 들어가므로 Firebase 설정(`.env`)도 필요 없다(`src/config/firebase.ts`가 초기화 실패를 삼키고 오프라인 모드로 간다). 레퍼런스 영상(`../games-post/pokemon-aegis/work/refs/`)은 기획 때 비교만 한 것이라 다시 만드는 데 안 쓴다(URL은 `REELS-PLAN.md` 「레퍼런스 측정 결과와 반영」).

촬영은 이 리포 **main의 현재 소스(v4.11.0)** 기준이다. 메인 메뉴 · 상점 글자가 바뀌면 `capture.mjs` `boot()` · `single()`의 클릭 글자와 `shots.mjs`를 같이 고친다.

산출물은 전부 저장소 밖 형제 폴더 `../games-post/pokemon-aegis/work/` 아래에 쓴다.

```
../games-post/pokemon-aegis/work/music/        곡 wav + bars/ (곡 준비)
../games-post/pokemon-aegis/work/take/<가로>/  촬영 프레임 00000.jpg … (16x9, 16x9w)
../games-post/pokemon-aegis/work/work/…        편집 중간물 · stamps.txt
../games-post/pokemon-aegis/work/out/          최종본 · 표지
../games-post/pokemon-aegis/work/review/       검수 시트
```

## 1. 설치

```
npm ci
npx playwright install chromium
```

## 2. 곡 준비

게임 BGM 57분 믹스에서 516~606초를 48 kHz 스테레오 wav로 잘라 박 · 강박 · 온셋을 잰다. 편집표의 `DROP`(wav 20.34초) · 박 길이(103.99 BPM)가 이 구간 기준이다.

```
node tools/reels/music.mjs --name=aegis-open --from=516 --to=606
```

- 쓰는 파일: `assets-src/audio/dj-pikachu.m4a`
- 쓰는 파일(출력): `../games-post/pokemon-aegis/work/music/aegis-open.wav`, `../games-post/pokemon-aegis/work/music/bars/aegis-open.json`
- 같은 결과를 내는 옛 명령 `node tools/reels/music-cands.mjs aegis-open:516:606`도 된다(추가로 조성을 재며 8 kHz 캐시 `music/mix8k.f32` 약 110 MB를 만든다).
- 마지막 줄에 약 104 BPM(`103.9x`)이 나오면 맞다.

## 3. 촬영

장면마다 새 브라우저를 띄워 1/30초씩 게임 시계를 돌려 프레임을 JPEG로 쓴다. 캡처 서버(`vite.reels.config.ts`, 포트 5301)는 명령이 알아서 띄우고 끝나면 내린다(5301이 비어 있어야 한다). 장면 하나는 최대 600초 안에 끝나야 한다(`--limit`).

가로 본편과 세로판의 일반 16:9 컷에 필요한 14장면:

```
node tools/reels/capture.mjs o-open c-roll s-shop f-arena f-rank2 d-evo d-mega d-gmax e-desert e-snow e-cave e-water g-boss a-clock
```

세로판(9:16c)이 잘라 쓰는 와이드(2880×1620) 4장면:

```
node tools/reels/capture.mjs o-open c-roll e-desert g-boss --aspect=16:9w
```

- 출력: `../games-post/pokemon-aegis/work/take/16x9/<id>/00000.jpg …` · `../games-post/pokemon-aegis/work/take/16x9w/<id>/…` 와 각 폴더의 `frames.json`.
- 장면 하나 끝에 `… frames · setup … · capture …` 줄이 나온다. `<id> failed:`가 나오면 그 장면만 다시 돌린다(같은 명령에 그 id만).
- 장면 id 없이 돌리면 `shots.mjs`의 모든 장면을 찍는다(쓰지 않는 `a-dust` · `a-field` · `b-first` · `f-rank`까지). 위처럼 id를 적는다.
- 가로판은 `s-shop` · `f-arena` · `f-rank2` · `d-*`의 16:9 촬영을 세로판도 잘라 쓴다(편집표 `src: '16:9'`). 그래서 와이드로는 위 4장면만 따로 찍는다.
- 시험 스틸만 보려면 `--stills=0.5,1.5`(→ `../games-post/pokemon-aegis/work/prep/<cue>/`), 그 모음 페이지는 `node tools/reels/prep-index.mjs`.
- 촬영은 실시간으로 도는 AI 워커 · 난수에 닿아 있어 프레임까지 똑같이 나오지는 않는다. 편집표의 컷 시각(`edits.mjs`의 `T`)은 장면 안 사건(진화 클릭 1.1초, 시너지 패널 4.35초 등)에 맞춰져 있으니, 조립 단계에서 컷이 어긋나 보이면 `review.mjs --takes <id>`와 스틸로 시각을 확인해 `T`를 고친다.

## 4. 카드 · 편집 · 묶기

자막 카드(태그라인 · 로고 · 장 라벨 · 「n세대」 알약 · 보스 알약 · 순위 알약 · 끝 화면)는 별도 단계가 없다. `assemble.mjs`가 카드 HTML(`cards.mjs`)을 Chromium으로 프레임마다 그려 촬영 위에 얹는다. 카드만 한 장씩 미리 보려면 `node tools/reels/cards.mjs --aspect=16:9` (→ `../games-post/pokemon-aegis/work/cards/<가로>/<종류>.png`).

가로 본편:

```
node tools/reels/assemble.mjs --edit=main --aspect=16:9
```

인스타 세로판:

```
node tools/reels/assemble.mjs --edit=main --aspect=9:16c
```

- 읽는 것: `edits.mjs`의 `EDITS.main[<aspect>]` · `SCORES.main[<aspect>]`, 촬영 폴더, `../games-post/pokemon-aegis/work/music/aegis-open.wav` · `bars/aegis-open.json`, 로고 `assets-src/logos/pokemon-aegis.png`.
- 쓰는 것: 중간물 `../games-post/pokemon-aegis/work/work/main-16x9/` · `main-9x16c/`(`stamps.txt` = 컷 시작 시각), 최종본 `../games-post/pokemon-aegis/work/out/pokemon-aegis-main-16x9.mp4` · `pokemon-aegis-main-9x16c.mp4`.
- 같은 폴더에 `…-nomusic.mp4`(소리 없는 그림만)도 같이 쓴다. 쓸 일이 없으니 지운다.
- 끝 줄에 `loudness −14.x LUFS, true peak … dBFS`가 나온다(목표 −14 LUFS · 실피크 −1 dBTP 이하).
- 촬영 프레임이 모자라 컷이 얼어붙으면 `… frames left, … needed — the clip would end on a frozen frame`으로 멈춘다. 그 장면을 다시 찍는다.
- 촬영이 끝난 뒤 컷 길이 · 시작 시각만 보려면 `--cuelog`를 붙인다(영상 파일을 쓰지 않고 끝낸다).

## 5. 검수

```
node tools/reels/review.mjs --edit=main --aspect=16:9
node tools/reels/review.mjs --edit=main --aspect=9:16c
```

- 쓰는 것: `../games-post/pokemon-aegis/work/review/main-16x9-sheet.jpg` · `-cuts.jpg`(세로는 `main-9x16c-…`).
- 콘솔에 얼어붙은 프레임 · 한 프레임 섬광이 컷 머리 · 꼬리에 있는지 나온다. 시트의 시간 · 컷 라벨 글꼴은 `lib.mjs` `labelFont()`가 찾는다(Pretendard-Bold → 맥 AppleSDGothicNeo → 윈도 맑은 고딕).

## 6. 최종본

| 판 | 파일(`../games-post/pokemon-aegis/work/out/`) | 규격 · 길이 |
|---|---|---|
| 가로 본편 | `pokemon-aegis-main-16x9.mp4` | 1920×1080 30fps · 53.1초(92박) · −14 LUFS |
| 인스타 세로 | `pokemon-aegis-main-9x16c.mp4` | 1080×1920 30fps · 32.9초(57박) · −14 LUFS |
| 표지 후보 | `pokemon-aegis-cover-1.png` · `-2.png` · `-3.png` | 1080×1920 |

`pokemon-aegis-main-9x16.mp4`(옛 세로판)는 쓰지 않는다. 길이는 `ffprobe -v error -show_entries format=duration -of csv=p=0 <파일>`로 확인한다. 촬영이 프레임 단위로 같지 않아도 길이는 박 정수배(편집표)라 같다.

## 7. 표지 고르기

표지 세 장은 세로판의 한 프레임이다. 1번 태그라인(1.7초), 2번 6라운드 순위(17.7초), 3번 메가리자몽 X(21.35초).

```
ffmpeg -y -ss 1.7  -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-9x16c.mp4 -frames:v 1 ../games-post/pokemon-aegis/work/out/pokemon-aegis-cover-1.png
ffmpeg -y -ss 17.7 -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-9x16c.mp4 -frames:v 1 ../games-post/pokemon-aegis/work/out/pokemon-aegis-cover-2.png
ffmpeg -y -ss 21.35 -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-9x16c.mp4 -frames:v 1 ../games-post/pokemon-aegis/work/out/pokemon-aegis-cover-3.png
```

다시 만든 세로판에서 같은 장면이 같은 초에 오는지는 `../games-post/pokemon-aegis/work/review/main-9x16c-sheet.jpg`로 보고, 어긋나면 초를 고친다. 글자는 가운데 3:4 안에 있어야 인스타 격자 미리보기에 안 잘린다. 고른 표지와 캡션은 `../games-post/_common/trailers/INSTAGRAM.md`.

## 8. 사이트에 싣는 웹 인코딩

사이트 갤러리는 가로 본편만 쓴다. 파일 이름은 게임 id `pokemon-aegis`(`siwon-atelier/src/data/games.ts`)이고 위치는 `siwon-atelier/public/game-video/pokemon-aegis.mp4` · `pokemon-aegis.webp`다. Cloudflare 정적 파일 한도가 25 MiB라 24 MiB를 넘으면 안 된다. 원본 가로 본편은 약 47 MiB라 그냥 복사는 안 되고 H.264 2-pass로 22 MiB 안팎에 맞춘다(AAC 160k, faststart, 해상도 1920×1080 유지). 영상 비트레이트 = 22 MiB × 8 ÷ 길이 − 160 kbps ≈ 3300 kbps.

```
ffmpeg -y -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-16x9.mp4 -c:v libx264 -preset slow -b:v 3300k -pix_fmt yuv420p -pass 1 -passlogfile ../games-post/pokemon-aegis/work/work/web2pass -an -f null NUL
ffmpeg -y -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-16x9.mp4 -c:v libx264 -preset slow -b:v 3300k -pix_fmt yuv420p -pass 2 -passlogfile ../games-post/pokemon-aegis/work/work/web2pass -c:a aac -b:a 160k -movflags +faststart ../games-post/pokemon-aegis/work/out/pokemon-aegis-web.mp4
```

맥 · 리눅스는 첫 줄 끝의 `NUL`을 `/dev/null`로 바꾼다. 결과가 24 MiB(25,165,824 바이트) 아래인지 `ls -l`로 확인하고, 넘으면 `-b:v`를 낮춘다. 그다음 복사한다.

```
cp ../games-post/pokemon-aegis/work/out/pokemon-aegis-web.mp4 ../siwon-atelier/public/game-video/pokemon-aegis.mp4
```

포스터는 가로 본편의 한 장을 1280×720 webp로 만든다(지금 사이트 포스터는 1.2초, 오프닝 웨이브 첫 화면 + 고지문).

```
ffmpeg -y -ss 1.2 -i ../games-post/pokemon-aegis/work/out/pokemon-aegis-main-16x9.mp4 -frames:v 1 -vf scale=1280:720 -c:v libwebp -quality 82 ../siwon-atelier/public/game-video/pokemon-aegis.webp
```

사이트는 `main`에 push하면 배포되므로 올리는 것은 사용자 허락 뒤에 한다.

## 9. 그 밖의 도구(제작에는 필요 없음)

- `probe.mjs <경로>`: 개발 서버(5301)에서 한 화면을 열어 콘솔 오류 · 글자 · 스크린샷을 본다.
- `explore.mjs <w> <h> <단계.js>`: 기획 때 화면을 걸어 보는 탐색용.
- `music-scan.mjs scan|chroma|join`: 곡 후보를 훑던 도구(결과는 `docs/promo/PREP.md` §1).
