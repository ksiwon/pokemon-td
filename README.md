# 🛡️ Pokemon Aegis (포켓몬 타워 디펜스)

1세대부터 9세대까지, **1025마리의 모든 포켓몬**이 등장하는 차세대 웹 기반 전략 타워 디펜스 게임입니다.

싱글 플레이의 깊이 있는 전략, 스토리 모드, 멀티 플레이의 숨막히는 실시간 PvP 배틀 — 세 가지 방식으로 즐기세요.

> 포켓몬 퀴즈는 별도 사이트 **[Pokuiz](https://pokuiz.siwon.it.kr)** 로 독립했고(메인 메뉴 "이런 게임은 어떠세요?"에서 연결),
> 카드 오토배틀 '미니 포켓'은 2026-12에 삭제했습니다. 미니 포켓에서 쓰던 **코인·별조각**은 지갑(`WalletService`)으로 옮겨 그대로 남아 있습니다.

---

## ✨ 핵심 기능

### 📖 스토리 모드 (Story Mode)
- **시나리오 기반 전개**: 포켓몬스터 세계관을 바탕으로 구성된 챕터와 스테이지 라인업
- **몰입감 있는 연출**: 스테이지 진입 전후 타이핑 애니메이션이 적용된 시나리오 대사 출력
- **난입 장면**: 3·5·7장의 30웨이브 보스전 도중 새 동료가 뛰어들어 함께 싸움
- **별**: 잃은 라이프로 1~3개
- **특별한 클리어 보상**: 스테이지 클리어에 따른 다음 진행 해금 및 특수 보상 제공

### 🎮 타워 디펜스 및 핵심 플레이
- **자유 배치 전략**: 격자 어디에나 자유롭게 타워를 배치 (길·입출구 3칸 keepout 등 최소 규칙만). 맵의 개성은 특수 타일이 담당
- **테라스탈 타일**: 점유한 타워에 맵별 고정 테라 타입 부여 — 자속(원래 타입과 일치 시 최대 ×2.0) 및 방어 상성 변환. 위치는 5웨이브마다 순환
- **알바(Part-time) 칸 2종**: 포켓몬을 올려두면 근무 웨이브 누적으로 시설이 등급업 (공격·경험치는 중단)
  - **프렌들리숍(🏪)**: 지닌도구 상점 해금 (Lv1~3)
  - **콘테스트 홀(🎀)**: 포켓몬 상점의 고레어도 등장 확률 상승
  - **회수 규칙**: 근무 중엔 이동·판매·합체가 잠긴다. 푸는 방법은 두 가지 —
    **5·10·15웨이브 마일스톤 모달**에서 회수를 고르거나, **누적 15웨이브(최고 등급)** 이후
    시설 모달의 *회수하기* 버튼으로 언제든(웨이브 사이) 빼는 것. 회수를 고르면 배치 모드로
    넘어가 원하는 빈 칸을 직접 찍는다. **근무 타일을 벗어나면 누적 웨이브는 0으로 초기화**된다
    (빼서 싸우고 다시 꽂는 무손실 운용 방지)
  - ⚠️ 알바는 **싱글/스토리 전용**이다. 멀티플레이(TFT식 PvP)에는 시설 타일 자체가 없다
- **지닌도구 시스템**: 일회성 열매/딜 증가/피흡 등 10종 지닌도구를 인벤토리로 관리하고 웨이브 사이 자유 장착·교체·회수
- **완벽한 포켓몬 구현**: PokeAPI 기반 실제 종족값, 타입 상성(18종), 특성(5종), 기술 구현
- **레어도 시스템**: 종족값 총합 기준 6단계 (Bronze / Silver / Gold / Diamond / Master / Legend)
- **상태이상**: 화상, 독, 마비, 냉동, 잠듦, 혼란 6종 — 싱글·스토리에서는 적에게만, 아레나에서는 양쪽에 적용(혼란은 싱글 전용)
- **진화 & 성장**: 레벨업 진화, 돌/친밀도/통신 등 아이템 진화(상점), **메가진화(48종)**, **거다이맥스(31종)**, **합체(6종)**
- **로그라이크 요소**: 매 웨이브 종료 후 **스킬 선택(Skill Picker)** 및 **아이템 보상(WaveEndPicker)** 제공
- **시너지 시스템**: TFT 스타일의 타입(18종) × 세대(9세대) × 특수 조합(23종) 삼중 시너지 효과

### 💰 지갑 (코인 · 별조각)
- 싱글 웨이브 클리어(4 + 웨이브÷6 코인), 싱글/스토리 완주(350코인 · 50별조각), 멀티 결과(순위 비례 80~300코인 · 8~40별조각),
  업적 최초 달성(티어별 2~50별조각)으로 모인다. 메인 메뉴 상단 바에 잔액이 보인다.
- 저장은 LocalStorage `pokemon-td-wallet-v1` 단독. 처음 실행 때 미니 포켓 세이브(`pokemon-td-cards-v1`)의 잔액을 **1회 이관**하고,
  옛 키는 지우지 않는다(검증: `npm run sim:wallet`). 클라우드 백업 함수(`DatabaseService.backupWallet` 등)는 있으나 아직 UI가 없다.

### 🗺️ 맵 시스템 (8종)
| 맵 | 난이도 | 특징 |
| :--- | :--- | :--- |
| 초보자의 좁은 길 | Easiest | 단일 직선 경로, 화력 집중 가능 |
| 성벽 순환로 | Easy | 맵 외곽 순환, 내부 배치 공간 한정 |
| 위험한 지름길 | Medium | 우회로 + 어그로 섬 전략 |
| 구불구불 동굴 | Medium | 긴 S자 경로, 공격 시간 극대화 |
| 합류 지점 | Medium | 2갈래 동시 방어 필요 |
| 넓은 초원 | Hard | 폭 3칸 동시 진입 |
| 분리된 설원 | Hard | 상하단 완전 분리 경로 |
| 중앙 제단 | Expert | 4방향 동시 돌격 |

### ⚔️ 멀티플레이어 PvP — 핵심 모드

> 이 게임의 가장 큰 특징. **타워 디펜스 + TFT(팀파이트 택틱스)** 를 결합한 독창적인 PvP 시스템입니다.

#### 🏟️ 기본 구조
- **최대 8인 실시간 대전**: Firebase Realtime Database 기반 끊김 없는 동기화
- **배틀 로얄 서바이벌**: 라이프가 0이 되면 탈락, 최후의 1인이 우승
- **웨이브 루프**: `준비(waiting_wave) → 웨이브(wave) → 전투(battle)` 3단계 반복
  - 웨이브 단계: 자기 맵에서 적을 막는 싱글 플레이와 동일
  - **매 3웨이브마다** PvP 배틀 페이즈 자동 돌입

#### ⚔️ TFT 배틀 아레나
- 각 플레이어의 타워 배치 데이터를 Firebase를 통해 실시간 공유
- **TFTBattleArena**: 자신의 타워가 상대방 필드에 배치되어 자동으로 전투 시뮬레이션
- 배틀 결과에 따라 승자/패자 보상 차등 지급:

| 결과 | 보상 |
| :--- | :--- |
| 승리 | 골드 +40 (기본) + 연승 보너스 (2/3/4연승 → +15/+30/+50) + 잔여 포켓몬 3마리↑ 시 +20 |
| 패배 | 라이프 감소 (3 + 상대 잔여 포켓몬 수) + 연패 위로금 (2~5연패 → +60~+200) + 저라이프 위로금 (≤20: +30, ≤10: +60) |
| 바이(Bye) | 배틀 없이 다음 라운드 진행, 골드 +50 자동 지급 |

#### 🎯 PvP 심화 시스템
- **배틀 페이즈 관전**: `BattlePhaseUI`에서 자신의 매치 TFT 전투를 실시간 관전(사람 매치 완주 보장·워치독 포함)
- **ELO 레이팅**: 기본값 1000, 승패·상대 레이팅에 따라 등락
- **연승/연패 보너스**: 2/3/4연속 시 추가 골드 지급으로 역전 기회 제공
- **스마트 AI 봇**: Easy / Medium / Hard — AI 대전에서 고른다. 유저 대전에는 넣을 수 없고 나간 사람의 자리만 이어받는다
- **매치업 공정성**: 과거 대전 기록(`encounterRecord`) 기반으로 중복 매칭 최소화

### 🏆 도전과 경쟁
- **랭킹 시스템**: 맵별 최단 클리어 타임, 최고 웨이브, 업적 포인트(AP), 그리고 실시간 멀티플레이 ELO 레이팅을 기록하는 Firebase 리더보드
- **전당 등록 (Hall of Fame)**: Wave 50 클리어 시 영구 보존 기록
- **업적 시스템 (Achievement Points)**: 5단계 티어(Bronze/Silver/Gold/Diamond/Legendary), 총 **178종** 업적 (9카테고리) — 타입·세대·특수 시너지 업적이 자동 생성돼 109종을 차지한다
  - 웨이브(wave), 전투(combat), 경제(economy), 성장(growth), 수집(collect), 시너지(synergy), 도전(challenge), 멀티플레이(multi) 카테고리
  - 각 업적 달성 시 AP(Achievement Points) 누적 지급
- **Wave 50 챌린지**: 싱글 플레이 궁극 목표 — 클리어 시 전당 등록 + 특수 모달

### 🌍 다국어 및 편의성 지원
- **한국어 / 영어 / 일본어** 실시간 전환 (React Context 기반 자체 i18n — `I18nProvider`)
- 게임 내 모든 텍스트, 업적명, 아이템명 번역 지원
- **플로팅 설정 (Floating Settings)**: 로비, 게임 중 어디서든 화면 내 설정 버튼을 통해 BGM 볼륨, 속도, 언어 즉시 변경 및 **실시간 버그 제보** 가능
- **오프라인 모드**: Firebase 무료 사용량 초과 등으로 로그인이 불가능할 때, 로그인 화면에서 "오프라인으로 플레이"로 진입하여 **싱글 플레이 / 스토리 모드를 로컬에서 정상 이용** 가능 (멀티플레이·랭킹·전당은 비활성). 모든 데이터는 LocalStorage에 보존

---

## 🎨 UI 디자인 시스템

화면 문법은 **`docs/DESIGN.md`가 단일 기준**이다. 새 화면을 만들거나 고치기 전에 먼저 읽는다 — 금지 목록과 값 동기화 규칙이 거기 있다.

- 값은 `src/styles/tokens.ts`, 믹스인은 `src/styles/pixel.ts`, 모달은 `src/components/shared/modal.styles.ts`, 라우트 화면 껍데기는 `src/components/shared/screen.tsx` 에서만 가져온다. **파일에 색과 화면 여백을 직접 쓰지 않는다.**
- 창틀은 CSS가 아니라 **나인슬라이스 PNG**다(`scripts/genUiFrames.mjs` 생성). `tokens.ts` 의 면색이 PNG에도 구워지므로 팔레트를 고치면 `npm run ui:frames && npm run ui:check`.
- 타입 색은 `TYPE_COLOR` 한 곳이 단일 출처다. 캔버스(`GameCanvas`)도 예외가 아니다 — 팔레트가 갈라지면 테라스탈 타일과 그 툴팁이 서로 다른 색이 된다.
- 글꼴은 Galmuri11(자체 호스팅). 크기는 **12px이 하한, 그 위로는 4px 격자**(`FONT` 6칸). 아이콘 크기는 `ICON` 토큰을 따로 쓴다 — 아이콘은 글자가 아니다. 행간은 1.5 고정(받침 있는 한글이 잘린다).
- 보스 컷인·비주얼 노벨은 **의도된 예외**다. 연출 레이어만 예외이고 글자·색은 이 자리들도 토큰을 쓴다.

---

## 🛠️ 기술 스택 (Tech Stack)

| 분류 | 기술 | 비고 |
| :--- | :--- | :--- |
| **Frontend** | ![React](https://img.shields.io/badge/React-18.2-61DAFB?logo=react) ![TypeScript](https://img.shields.io/badge/TypeScript-5.2-3178C6?logo=typescript) | Vite 5 기반 빌드 |
| **State** | ![Zustand](https://img.shields.io/badge/Zustand-4.4-orange) | 단일 `gameStore.ts`로 전체 게임 상태 관리 |
| **Styling** | ![Styled Components](https://img.shields.io/badge/Styled--Components-6.1-DB7093?logo=styled-components) | 컴포넌트 기반 스타일링 |
| **Graphics** | ![Konva](https://img.shields.io/badge/Konva-9.2-green) ![React Konva](https://img.shields.io/badge/React--Konva-18.2-green) | 고성능 2D 캔버스 렌더링 |
| **Backend** | ![Firebase](https://img.shields.io/badge/Firebase-12.5-FFCA28?logo=firebase) | Auth + Firestore + Realtime Database |
| **Data** | ![PokeAPI](https://img.shields.io/badge/PokeAPI-v2-EF5350) | 1025마리 포켓몬 데이터 캐시 및 레어도 산출 |
| **Audio** | ![Howler.js](https://img.shields.io/badge/Howler.js-2.2-blueviolet) | 배경음(BGM) |
| **Routing** | ![React Router](https://img.shields.io/badge/React--Router-7.9-CA4245?logo=reactrouter) | SPA 라우팅 |
| **HTTP** | ![Axios](https://img.shields.io/badge/Axios-1.6-5A29E4) | PokeAPI 통신 |
| **i18n** | 자체 구현 (React Context) | `I18nProvider` 기반 한국어/영어 다국어 지원 (외부 i18next 미사용) |

---

## 📂 프로젝트 구조

```
src/
├── api/
│   └── pokeapi.ts           # PokeAPI 통신 + 1025마리 레어도 캐시 + 프리로딩
├── components/
│   ├── auth/
│   │   ├── LoginScreen.tsx      # 로그인 화면 (Google / 게스트 / 오프라인 진입)
│   │   └── ProtectedRoute.tsx   # 인증 라우트 가드 (오프라인 로컬 유저도 통과)
│   ├── game/
│   │   ├── BossCutIn.tsx        # 보스 등장 컷인 연출
│   │   ├── GameCanvas.tsx       # 메인 게임 캔버스 (Konva 기반 렌더링)
│   │   └── GameLayout.tsx       # 싱글/멀티/스토리 전환 레이아웃 + 게임루프 제어
│   ├── menu/
│   │   └── MainMenu.tsx         # 메인 메뉴 (싱글/멀티/스토리/랭킹/업적 진입)
│   ├── modals/
│   │   ├── Achievements.tsx          # 업적 목록 (카테고리 필터, AP 표시)
│   │   ├── BugReport.tsx             # 버그 제보 모달
│   │   ├── EvolutionConfirmModal.tsx # 진화 확인 모달
│   │   ├── GameDocs.tsx              # 📄 자료실 — 데미지 계산식·확률 (싱글·스토리 / 멀티 2탭)
│   │   ├── HallOfFame.tsx            # 전당 등록 기록
│   │   ├── PatchNotes.tsx            # 인게임 패치노트 (원본: docs/CHANGELOG.md)
│   │   ├── Rankings.tsx              # 리더보드 (맵/AP/PVP 레이팅 랭킹)
│   │   ├── Settings.tsx              # BGM/속도/언어 설정 및 버그 제보
│   │   ├── SkillPicker.tsx           # 레벨업 스킬 선택
│   │   ├── TutorialModal.tsx         # 모드별 가이드 3종 (싱글/스토리/멀티)
│   │   ├── Wave50ClearModal.tsx      # 웨이브 50 클리어 모달
│   │   ├── WaveEndPicker.tsx         # 웨이브 종료 아이템 보상 선택
│   │   └── WorkMilestoneModal.tsx    # 알바 근무 마일스톤 달성 모달
│   ├── multiplayer/
│   │   ├── BattlePhaseUI.tsx         # PvP 배틀 페이즈 UI (4분할 관전 + 디버프)
│   │   ├── MultiplayerGameOverModal.tsx # 멀티 게임 오버/순위 모달
│   │   ├── MapPicker.tsx             # 맵 고르기 격자 (유저 대전 방 만들기 · AI 대전 준비 공용)
│   │   ├── MultiModeSelect.tsx       # 멀티 갈래 고르기(/multi) + AI 대전 준비(/multi/ai)
│   │   ├── MultiplayerLobby.tsx      # 유저 대전 로비 (방 생성/참가 — 사람 2명 이상이면 시작)
│   │   ├── MultiplayerView.tsx       # 멀티 게임 뷰 (상대방 미니뷰 포함)
│   │   └── TFTBattleArena.tsx        # TFT 스타일 배틀 아레나 시뮬레이션
│   ├── shared/
│   │   ├── Emoji.tsx                 # 이모지 → lucide 아이콘 매핑 (색은 tokens.ts에서)
│   │   ├── Confirm.tsx               # 확인 창 (askConfirm — window.confirm 대체)
│   │   ├── Toast.tsx                 # 전역 토스트 (alert 대체)
│   │   └── modal.styles.ts           # 공통 모달 스타일 (오버레이/창/헤더/푸터)
│   ├── story/                        # 스토리 모드
│   │   ├── dialogue.tsx              # 대사 상자와 무대(두 인물) — 오프닝·난입·엔딩 공용
│   │   ├── StoryCrash.tsx            # 30웨이브 보스전 도중의 난입 장면 (3·5·7장)
│   │   ├── StoryProp.tsx             # 시계·배지·깃털 도트
│   │   ├── StoryEnding.tsx           # 스토리 스테이지 클리어/엔딩 연출
│   │   ├── StoryOpening.tsx          # 스토리 오프닝 대사 (타이핑 효과)
│   │   └── StorySelector.tsx         # 챕터 및 스테이지 선택 UI
│   └── ui/
│       ├── FloatingSettings.tsx      # 플로팅 설정 버튼
│       ├── MapSelector.tsx           # 맵 선택 화면 (8종 맵 카드)
│       ├── PokemonManager.tsx        # 배치된 포켓몬 관리 패널
│       ├── PokemonPicker.tsx         # 포켓몬 뽑기/구매 (레어도별 확률)
│       ├── Shop.tsx                  # 인게임 상점 (아이템 구매/판매)
│       ├── SynergyDetails.tsx        # 시너지 상세 툴팁
│       └── SynergyTracker.tsx        # 활성 시너지 트래커
├── config/
│   └── firebase.ts          # Firebase 초기화 + serverNow() + Presence
├── data/
│   ├── achievements.ts      # 178종 업적 정의 (5티어, 9카테고리 — 시너지분은 생성)
│   ├── evolution.ts         # 진화 체인 + 메가진화(48종) + 거다이맥스(31종) + 합체(6종)
│   ├── evolutionItems.ts    # 진화 아이템 정의
│   ├── heldItems.ts         # 지닌도구 10종 정의 (열매/딜증가/피흡)
│   ├── maps.ts              # 8종 맵 데이터 (경로, 스폰, 테라 타일, 알바 칸)
│   └── storyChapters.ts     # 스토리 모드 챕터, 대사, 보상, 난이도 데이터
├── game/
│   ├── GameManager.ts       # 핵심 게임 루프 (적 이동, 타워 공격, 투사체, 웨이브 관리)
│   ├── WaveSystem.ts        # 웨이브 적 스폰 시스템 (보스 포함)
│   ├── arenaSim.ts          # PvP 아레나 전투 시뮬레이션 (본편/시뮬 공용)
│   ├── pokemonDraw.ts       # 뽑기 세 장 고르기 (화면과 AI 공용)
│   ├── storyCrash.ts        # 스토리 난입의 조건과 효과
│   ├── balanceOverrides.ts  # 시뮬 튜너가 덮어쓰는 밸런스 노브
│   └── towerFactory.ts      # 타워 생성·성장 재현 (본편/시뮬 공용 단일 출처)
├── hooks/
│   └── useWallet.ts         # 지갑(코인·별조각) 구독 훅 (useSyncExternalStore)
├── i18n/
│   ├── I18nProvider.tsx     # React Context 기반 i18n 프로바이더 (자체 구현)
│   ├── index.ts             # I18nProvider / useTranslation re-export
│   ├── language.ts          # 지원하는 언어와 그 이름, 처음 여는 언어
│   ├── useTranslation.ts    # t() 훅
│   └── translations/
│       ├── en.json          # 영어 번역
│       ├── ja.json          # 일본어 번역
│       └── ko.json          # 한국어 번역
├── services/
│   ├── AIPlayer.ts          # AI 봇 로직 (Easy/Medium/Hard)
│   ├── AchievementService.ts # 업적 이벤트 중앙 처리기
│   ├── AuthService.ts       # Firebase Auth 래퍼 (Google/게스트) + 오프라인 모드 세션
│   ├── DatabaseService.ts   # Firestore (리더보드, 전당 등록, 지갑 클라우드 백업)
│   ├── MultiplayerService.ts # Firebase RTDB 기반 멀티플레이 동기화 (V7)
│   ├── matchResume.ts       # 유저 대전 도중 새로고침 — 서버에 없는 값을 이 기기에서 되찾기
│   ├── PvPBattleService.ts  # PvP 매치업 생성 및 배틀 결과 계산
│   ├── QuotaGuard.ts        # Firebase 무료 쿼터 초과 감지 → 쓰기 차단
│   ├── battleRewards.ts     # 멀티 배틀 정산 (승리/연승/연패 위로금) 단일 출처
│   ├── SaveService.ts       # LocalStorage 저장/불러오기 (업적, 통계)
│   ├── SoundService.ts      # Howler.js 오디오 매니저
│   ├── StoryProgressService.ts # 스토리 모드 진행 상태 관리
│   └── WalletService.ts     # 지갑(코인·별조각) 단일 출처 + 미니 포켓 세이브 1회 이관 (LocalStorage)
├── store/
│   └── gameStore.ts         # Zustand 전역 게임 상태
├── types/
│   ├── game.ts              # 핵심 타입 (GamePokemon, Enemy, Item, Achievement 등)
│   └── multiplayer.ts       # 멀티플레이 타입 (Room, PlayerGameState, GamePhase 등)
├── styles/                  # 🎨 UI 디자인 시스템 단일 출처 — docs/DESIGN.md
│   ├── tokens.ts            # 색·타이포·간격 토큰 (창틀 PNG와 값이 동기화돼야 함)
│   └── pixel.ts             # 창틀/버튼/글자 믹스인 (win·btn·winThin·btnThin·sunken)
└── utils/
    ├── abilities.ts         # 특성 효과 계산 (크리티컬, 흡혈, AOE, 속도, 탱크)
    ├── facility.utils.ts    # 알바(숍·콘테스트) 규칙 단일 출처 (모드 판별·잠금·이동 시 누적 초기화)
    ├── responsive.utils.ts  # 반응형 유틸리티
    ├── rng.ts               # 시드 난수 (본편/시뮬 공용 — 결정론 재현용)
    ├── sentry.ts            # 오류 리포팅 초기화
    ├── synergyManager.ts    # 시너지 계산 (타입/세대/특수 23종) + 스탯 버프 적용
    └── typeEffectiveness.ts # 18종 타입 상성 + STAB + 데미지 계산
```

### 정적 에셋 (`public/` · `assets-src/`)

```
public/images/
├── favicon-64.png            # 파비콘 (WebP 파비콘은 일부 Safari 미표시 → PNG 유지)
├── pokemon-aegis.webp        # 로고 400px
└── maps/
    ├── *.webp                # 맵 배경 1920px — 게임 캔버스·스토리 오프닝용
    └── thumbs/*.webp         # 맵 썸네일 480px — 맵 선택·스토리 챕터·멀티 로비 카드용

public/sounds/
└── dj-pikachu-00..11.m4a     # BGM 5분 청크 12개 (원본 57분을 -c copy 로 분할 — 음질 동일)

public/fonts/
└── Galmuri11(-Bold).woff2    # 도트 폰트. SIL OFL 1.1, 전문은 같은 폴더의 라이선스 파일

assets-src/                   # 원본 PNG·BGM 보관 (public 밖 = 배포 제외). 재인코딩 방법은 assets-src/README.md
```

> ⚠️ BGM은 **한 덩어리로 두면 안 됩니다.** 57분·36.8MB짜리 단일 파일이던 시절, 브라우저는
> 재생이 시작되자마자 파일 전체를 당겼고 그 크기는 브라우저 디스크 캐시 상한을 넘어
> 캐시에 얹히지도 않았습니다 — **재방문마다 처음부터 다시** 받아 세션당 약 70MB
> (range 재요청까지 겹쳐 파일 크기의 2배)가 나갔습니다. 5분 청크로 나눈 뒤
> 첫 방문 40초 기준 42.8MB → 6.0MB, 재방문 29.0MB → **0MB** 로 떨어졌습니다.

> ⚠️ 화면에서 `` `/images/maps/${id}.png` `` 처럼 경로를 직접 조립하지 말 것.
> `maps.ts`의 `mapThumbnailById()` / `MapData.backgroundImage`를 쓴다.
> 예전에 문자열 조립 3곳이 확장자 전환에서 누락돼 이미지가 조용히 깨진 적이 있다
> (SPA 폴백 때문에 404가 아니라 `index.html`이 200으로 온다).

---

## 🔥 시너지 시스템 상세

### 타입 시너지 (18종 × 3단계)
| 마리 수 | 효과 |
| :--- | :--- |
| 2마리 | 해당 타입 스탯 **×1.1배** |
| 4마리 | 해당 타입 스탯 **×1.3배** |
| 6마리 | 스탯 **×1.3배** + 해당 타입 **약점 데미지 0.5배** (피격 감소) |

### 세대 시너지 (9세대 × 3단계)
| 마리 수 | 효과 |
| :--- | :--- |
| 2마리 | 해당 세대 스탯 **×1.1배** |
| 4마리 | 해당 세대 스탯 **×1.2배** |
| 6마리 | 해당 세대 스탯 **×1.3배** |

### 특수 시너지 (23종)
베이비 포켓몬, 전설의 새/개/해파리, 카푸 4형제, 울트라비스트, 레지 시리즈, 지우의 팀, 화석 포켓몬, 사흉수 등 스페셜 그룹 — 2마리 이상 배치 시 **×1.1~1.5배** 보너스.

> 스탯 버프는 **타입 × 세대 × 특수** 3종 모두 누적 곱산됩니다.

---

## 🚀 설치 및 실행 방법

### 1. 프로젝트 클론
```bash
git clone <repository-url>
cd pokemon-td
```

### 2. 패키지 설치
```bash
npm install
```

### 3. 환경 변수 설정 (`.env`)
저장소에 포함된 [`.env.example`](.env.example)을 복사해 `.env`를 만들고 Firebase 값을 채우세요.
```bash
cp .env.example .env
```
값은 **Firebase Console → 프로젝트 설정(⚙) → 일반 → 내 앱 → SDK 설정 및 구성**의
`firebaseConfig`에서 확인할 수 있습니다. 필요한 키 목록은 `.env.example`을 참고하세요.
> `VITE_FIREBASE_DATABASE_URL`은 멀티플레이(Realtime Database)용이며, 미지정 시 SDK가 자동 유추합니다.
> `VITE_` 접두 변수는 클라이언트 번들에 포함됩니다(Firebase 웹 설정은 비밀키가 아니므로 정상).

### 4. 개발 서버 실행
```bash
npm run dev
```

### 5. 프로덕션 빌드
```bash
npm run build   # tsc 타입 검사 후 vite 빌드 → dist/
```

### 6. UI 창틀·화면 확인 (선택)
```bash
npm run ui:frames   # 나인슬라이스 창틀 PNG 재생성 (public/images/ui/)
npm run ui:check    # tokens.ts ↔ 창틀 PNG 팔레트 동기화 검사
npm run shots       # dev 서버를 돌며 주요 화면을 shots/ 에 캡처 (Playwright)
```
`ui:frames` 는 `tokens.ts` 의 면색을 고쳤을 때만 돌리면 된다 — 값이 어긋나면 패널 안에서
색이 갈리는 이음매가 보인다. `shots` 는 `npm run dev` 를 먼저 띄운 뒤에 쓰고, 화면 이름을
인자로 주면 그것만 찍는다(`npm run shots docsMulti menu@mobile`). 빌드가 통과해도 창틀이
삐져나오거나 글자가 잘리는 건 눈으로만 보인다.

---

## ☁️ 배포 (Deployment)

프론트엔드는 **Cloudflare Workers 정적 자산**(`wrangler.jsonc`), 백엔드 보안 규칙은 **Firebase CLI**로 배포합니다.
(`firebase.json`은 Firestore·RTDB 규칙만 관리합니다.)

> **배포 순서**: 규칙이 바뀌는 판은 무엇이 바뀌었는지에 따라 다르다.
> 대전 규칙은 [`docs/MULTIPLAYER_RULES.md`](docs/MULTIPLAYER_RULES.md) 맨 아래에 판마다 적어 둔다.
> 아래 2절의 일반 원칙과 어긋나면 그 문서가 우선이다.

### 1. 프론트엔드 — Cloudflare
`wrangler.jsonc`가 `dist/`와 도메인을, `public/_headers`가 팝업 로그인용 COOP 헤더와 **캐시 정책**을 정합니다.
(`netlify.toml`은 옛 호스팅의 설정으로 지금은 쓰지 않습니다.)
- `/assets/*` — 해시 파일명이라 `immutable` 1년
- `/images/*`, `/sounds/*`, `/fonts/*` — 30일 + `stale-while-revalidate`
  > ⚠️ 이미지·사운드·폰트는 파일명이 고정입니다. 교체할 땐 **파일명을 바꾸거나** CDN 캐시를
  > 비워야 유저에게 반영됩니다.
- **Git 연동(자동 배포)**: Cloudflare가 자체 빌드하므로 `VITE_FIREBASE_*` 변수를
  빌드 환경 변수에 등록해야 합니다(미등록 시 로그인 깨짐). 빌드 명령 `npm run build`, 산출물 `dist`.
- **수동 배포**: 로컬 `dist/`를 업로드 — `npx wrangler deploy`
- **번들 점검**: `npm run build`가 빌드 끝에 `scripts/checkBundle.mjs`를 돌린다 — `dist/`에 App Check 디버그 토큰·`.env`에만 있는 비밀값·서비스 계정 키가 있으면 빌드가 실패해 자동 배포도 멈춘다. 따로 돌릴 땐 `npm run build:check`.

> **배포 순간 탭을 열어둔 유저**: 새 스냅샷으로 통째 교체하므로 이전 배포의 청크
> (`assets/MapSelector-<해시>.js`)가 사라집니다. 그 탭이 지연 로드를 시도하면
> `Failed to fetch dynamically imported module`로 실패합니다(SPA 폴백 탓에 404가 아니라
> `index.html`이 200으로 와서 모듈 파싱이 깨지는 것). 실제로 2026-08-03 배포 67분 뒤 발생.
> `src/utils/chunkReload.ts`가 이 경우 **자동으로 1회 새로고침**해 조용히 최신 버전으로
> 복귀시킵니다(`App.tsx`의 `lazyRoute` + `main.tsx`의 `vite:preloadError` 리스너).
> 단 이 장치는 **탭에 이미 로드된 번들**에서 도는 것이라, 어떤 배포든 그 시점의 구버전 탭까지
> 구하지는 못합니다 — 한산한 시간대 배포를 병행하는 편이 좋습니다.
> 회귀 테스트: `sim/app/chunkReload.sim.ts`

### 2. 백엔드 보안 규칙 — Firebase
```bash
firebase login
firebase deploy --only database    # RTDB 규칙 (database.rules.json)
npm run rules:firestore            # Firestore 규칙을 에뮬레이터로 먼저 시험 (JDK 필요)
firebase deploy --only firestore   # Firestore 규칙 (firestore.rules) — 변경 시에만
```

> **규칙이 '추가만' 된 릴리스는 규칙을 먼저 올리세요.** 위 순서 경고(프론트 → 규칙)는 기존 규칙을
> *조이는* 변경에 대한 것입니다. **새 경로만 추가**하는 릴리스는 기존 클라이언트가
> 그 경로를 건드리지 않으므로 규칙을 먼저 올려도 안전하고, 오히려 나중에 올리면 새 기능이
> 배포 직후부터 권한 거부로 조용히 실패합니다(쓰기는 catch되어 화면상 아무 일도 안 일어남).
>
> 반대로 **경로를 지우는** 릴리스(예: 퀴즈의 Pokuiz 이사로 `quizRooms`·`quizRankings` 등이 빠진 것)는
> 프론트를 먼저 올린 뒤 규칙을 올리세요 — 옛 탭이 남아 있는 동안 그 경로가 갑자기 막히지 않게.
> 규칙에서 빠진 경로의 기존 데이터는 지워지지 않고 기본 거부 규칙 아래 그대로 남습니다.
> `.firebaserc`가 없으면 `--project <PROJECT_ID>`로 프로젝트를 지정하거나
> `firebase use --add`로 기본 프로젝트를 설정하세요.

### 3. Firebase Console 설정
- **Authentication → Settings → Authorized domains**에 배포 도메인(`aegis.siwon.it.kr`) 추가
  (누락 시 Google/게스트 로그인이 `auth/unauthorized-domain`으로 실패)

---

## 🗺️ 화면 라우팅

| 경로 | 컴포넌트 | 설명 |
| :--- | :--- | :--- |
| `/login` | `LoginScreen` | Google / 게스트 로그인 + 오프라인 진입 |
| `/` | `MainMenu` | 메인 메뉴 (싱글/멀티/스토리/랭킹 등) |
| `/map-select` | `MapSelector` | 싱글 플레이 맵 선택 |
| `/story` | `StorySelector` | 스토리 챕터 및 스테이지 선택 |
| `/lobby` | `MultiplayerLobby` | 멀티플레이 로비 |
| `/game` | `GameLayout` | 실제 게임 화면 (싱글/멀티/스토리 공통) |

> 모든 라우트는 `ProtectedRoute`로 보호되며, 비인증 사용자는 `/login`으로 리다이렉트됩니다.
> 오프라인 모드에서는 로컬 유저 세션으로 `/`, `/map-select`, `/story`, `/multi`, `/multi/ai`(AI 대전), `/game`은 이용 가능하나, `/lobby`(유저 대전)는 차단됩니다.

---

## 🧩 멀티플레이어 아키텍처

멀티는 두 갈래이고 **게임 규칙과 코드는 같다**(웨이브 + 3웨이브마다 팀 배틀).

| | AI 대전 (PvE) | 유저 대전 (PvP) |
|---|---|---|
| 참가자 | 나 + AI 1~7 | 사람만 (2명 이상이어야 시작) |
| 백엔드 | 이 기기의 인메모리 RTDB (`services/rtdb/memoryRtdb.ts`) — Firebase 연결 0, 오프라인 가능 | Firebase RTDB |
| 레이팅 | 변동 없음 | 사람끼리의 순위로 ELO |
| 판 종료 보상 | 유저 대전의 50% (`battleRewards.matchEndReward`) | 순위 비례 |
| 중간 이탈 | 판이 끝난다(이어하기 없음) | 그 자리를 AI가 이어받는다 (`handOverToAI`) — 나간 사람은 그 시점 순위로 레이팅 정산, 재입장 불가 |

`MultiplayerService` 는 `firebase/database` 를 직접 부르지 않고 `services/rtdb/rtdbDriver.ts` 를 거친다.
AI 대전을 시작하면(`startLocalMatch`) 드라이버가 인메모리 구현으로 갈아 끼워지고, 같은 서비스 코드가 서버 없이 돈다.
AI 는 "살아 있는 사람 중 userId 가 가장 작은 클라이언트"가 돌린다(`services/aiHost.ts`) — 그 사람이 나가면 다음 사람이 이어받는다.

방장(`hostId`)은 방이 생긴 뒤로 바뀌지 않는다 — RTDB 규칙이 막는다(대기방 탈취 방지). 그래서 **대기방에서 방장이 나가면 방이 닫히고**,
게임 중에 방장이 나가면 `hostId` 는 그대로 둔 채 자리만 AI에게 넘어간다(게임 중에는 `hostId` 를 읽지 않는다).
이 규칙은 인메모리 구현도 흉내 내고(`assertRoomFrozenFields`), 이탈 흐름 전체가 규칙을 통과하는지는 `npm run rules:check` 가 에뮬레이터에서 확인한다.

아래는 유저 대전의 흐름이다.

```
클라이언트 (Host)          Firebase RTDB            클라이언트 (Guest)
      │                         │                         │
      ├─ createRoom() ─────────►│                         │
      │                         │◄──── joinRoom() ────────┤
      ├─ startGame() ──────────►│  (사람 2명 이상)         │
      │                         │ initializePvPGameState  │
      │   markPlayerLoaded() ──►│◄── markPlayerLoaded() ──┤
      │                         │  (모두 로딩 완료 시)     │
      │                         │  currentPhase: waiting_wave
      │                  ┌──────┴──────┐
      │                  │  웨이브 루프  │
      │                  │  Wave ──────► WaveEnd ──► Battle (매 3웨이브)
      │                  └──────┬──────┘
      │   submitBattleResult() ►│ (배틀 결과 + 보상 트랜잭션)
      │   playerDefeated() ────►│ (탈락 처리)
      │   leaveRoom() ─────────►│ (게임 중 이탈 → 자리를 ai_*_sub_* 에게 인계)
      └─ finalizeGame() ───────►│ (게임 종료 + 레이팅 업데이트)
```

**주요 Firebase RTDB 경로:**
- `rooms/{roomId}` — 방 메타데이터, 플레이어 목록, `memberIds`(보안 규칙용 멤버십 맵)
- `gameStates/{roomId}` — 게임 진행 상태 (페이즈, 라이프, 골드, 순위)
- `towerDetails/{roomId}/{userId}` — 타워 배치 상세 (배틀 시뮬레이션용)
- `presence/{roomId}` — 연결 상태 (접속 끊김 감지 → 장기 오프라인 시 몰수 처리)

> 참고: 라운드별 배틀 결과는 게임 상태(`gameStates.battleResults`) 안에 트랜잭션으로 저장됩니다.

### 📶 RTDB 동시 연결 예산 (`src/config/rtdbBudget.ts`)
Spark 무료 플랜의 **동시 연결 100개**를 RTDB 사용 기능들이 나눠 쓴다. 예산은 한 파일에서만
쪼개고, **DEV 빌드가 합계를 검사해 초과 시 즉시 실패**한다. 한때 퀴즈 속도전과 나눠 쓰느라 TD를
4방으로 줄였으나, 퀴즈가 별도 사이트(Pokuiz)로 이사하며 100개는 다시 TD 멀티 혼자 쓴다.

| 기능 | 방 | 인원 | 방 안 인원 |
|---|---|---|---|
| TD 멀티플레이 | 12 | 8 | 96 |
| **합계** | | | **96** (여유 4) |

한도를 넘으면 Firebase가 **신규 연결만 거절**한다(기존 접속자는 멀쩡). 앱에는 "서버가 붐빔"이
아니라 목록 로딩 실패·무한 로딩으로만 보이므로, 방 생성 단계에서 미리 막는다.

**연결은 "방에 들어간 사람"만 잡는다.** 예전엔 로비(`MultiplayerLobby`)를 열어 둔
사람도 화면이 떠 있는 내내 연결을 1개씩 물고 있었고, 그 수는 방 수로 막히지 않아 위 96이 상한이
아니라 하한이었다. **방이 다 차면 남는 사람이 정확히 로비에 쌓이므로 하필 그 순간 초과가 났다.**

- 로비는 방 목록을 **실시간 구독 → 단발 조회 + 새로고침 버튼**으로 바꿨다
  (`fetchWaitingRooms`). 목록은 몇 초 늦어도 무해하다.
- 조회·방 만들기·입장은 `MultiplayerService.withRtdb()`로 **그 순간만** 연결을 잡고 반납한다.
- 방에 들어간 뒤에는 반납이 무시된다 — `currentRoomId`(TD)가 막는다(RTDB를 쓰는 다른 기능이
  생기면 `registerRtdbBusyProbe`로 자기 상태를 알린다). ⚠️ 이게 없으면 `goOffline` 순간 서버가 `onDisconnect`를 발동시켜 **방금 들어간 자기 자리가
  즉시 삭제된다.**

### 🔒 보안 규칙
- **RTDB** (`database.rules.json`): 게임 상태 쓰기는 방 `memberIds`에 속한 참가자로 제한.
  `towerDetails`·`presence`의 유저별 경로는 **방 멤버 본인(또는 호스트가 구동하는 AI)** 만 쓰기 가능.
  존재하지 않는 방에 대한 **오펀 노드 생성 차단**(정리 삭제만 허용)으로 무료 용량 남용 방지.
- **Firestore** (`firestore.rules`): 유저 문서/리더보드/전당/업적은 본인 소유 문서만 쓰기 가능.
  `rating`·`highestWave`·`totalAP` 등에 **범위 상한**을 둬 클라이언트 위조 점수의 랭킹 도배를 억제
  (Spark 무료 플랜엔 Cloud Functions가 없어 완전 서버 검증은 불가 — 클라이언트 신뢰 모델의 한계).
- 무료 사용량 초과·장애 시 **오프라인 모드**로 자동 폴백하여 싱글/스토리 모드는 계속 이용 가능.
- **재접속·연결끊김**: `presence` 기반으로 장기 오프라인 참가자를 자동 몰수(forfeit)하여 게임이 멈추지 않도록 하고, 재접속 시 서버 상태에서 라이프·골드·타워를 복원.

---

## 🤝 기여하기 (Contributing)
Pull Request는 언제나 환영합니다! 버그 제보나 기능 제안은 Issue 탭을 이용해주세요.

---

**Note**: This game is a fan-made project and is not affiliated with Nintendo, Game Freak, or The Pokémon Company.