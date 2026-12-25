# 유저 대전 — 누가 무엇을 쓰고 지우는가

`database.rules.json` 이 막는 것과 막지 못하는 것. 규칙을 고치기 전에 읽는다.
게임 서버가 없다. 참가자의 브라우저가 서로의 상태까지 직접 쓰므로, 규칙이 유일한 심판이다.

- 긴 식은 `scripts/genDbRules.mjs` 가 만든다(`npm run rules:gen`). 짧은 규칙은 JSON 에서 직접 고친다.
- 시험: `npm run rules:check`(공격·정상 쓰기) · `npm run rules:e2e`(실제 서비스로 판 전체) · `npm run sim:2p`(오프라인).
- 에뮬레이터에는 JDK 가 필요하다. 끝난 뒤 9900 포트가 남으면 JDK 의 `bin` 을 PATH 맨 앞에 둔다.

## 정상 흐름의 쓰기

| 경로 | 하는 일 | 누가 | 언제 |
|---|---|---|---|
| `rooms/R` 만들기 | `createRoom` | 방장 | — |
| `rooms/R` 명단·멤버십에 자기 추가 | `joinRoom` | 비멤버 | 대기방 |
| `rooms/R` 준비 | `toggleReady` | 본인 | 대기방 |
| `rooms/R` 강퇴 | `kickPlayer` | 방장 | 대기방 |
| `rooms/R/status` starting → playing | `startGame` | 방장 | 시작 |
| `rooms/R` 자기 자리 빼기, 대체 AI 넣기 | `leaveRoom` | 본인 | 언제든 |
| `rooms/R` 끊긴 사람 자리를 AI로 | `forfeitToAI` | 남은 사람 | 90초 넘게 끊김(규칙은 60초) |
| `rooms/R/status` finished | `finalizeGame` | 누구나 | 판이 끝난 뒤 |
| `rooms/R` 지우기 | `deleteRoom` | 대기방의 방장 · 게임의 마지막 사람 · 끝난 방의 멤버 · 3시간 지나면 누구나 | |
| `gameStates/R` 만들기 | `startGame` | 방장 | 시작 |
| 페이즈 넘기기 | `markPlayerLoaded` · `startSynchronizedWave` · `markWaveCompleted` · `startBattlePhase` · `startWaitingWavePhase` | 누구나(먼저 온 쓰기 하나) | 아래 표 |
| 남의 `waveCompleted` | `markWaveCompleted` | 누구나 | 120초 교착 |
| 남의 `rewardLedger`·`battleRecord`, `battleResults` | `submitBattleResult` | 배틀을 끝낸 쪽 | 배틀 중 |
| 남의 `isAlive=false`, 대체 AI 자리 | `handOverToAI` | 본인 · 남은 사람 | 나갈 때 · 60초 넘게 끊김 |
| `towerDetails/R/U` · `presence/R/U` | 보드 · 접속 | 본인(`ai_` 자리는 멤버) | |

## 페이즈

| 앞 → 뒤 | 조건 |
|---|---|
| loading → waiting_wave | 다음 시각은 지금부터 7~75초 뒤 |
| waiting_wave → wave | 적힌 시각이 지났고 라운드가 꼭 1 오른다 |
| wave → waiting_battle / waiting_wave | 살아 있는 자리가 전부 완료. 3의 배수 라운드만 배틀. 다음 시각은 7~20초 뒤 |
| waiting_battle → battle | 적힌 시각이 지났고 이번 라운드 대진표가 있다 |
| battle → waiting_wave | 다음 시각은 7~20초 뒤 |

같은 페이즈에 있는 동안에는 시각과 대진표를 바꾸지 못한다.

## 보상 원장

배틀 중에만, 한 배틀에 한 번, `battleResults` 에 그 사람의 결과가 있을 때만 바뀐다. 이긴 사람의 라이프는 그대로,
진 사람은 −1~−9(`battleRewards.ts` 의 최댓값), 골드는 0~500. 한번 적힌 승자는 배틀이 끝날 때까지 못 바꾼다.

## 막지 못하는 것

규칙은 데이터의 모양만 본다. 배틀의 승패를 계산하지 못한다. 완전히 막으려면 서버(Cloud Functions 등)가 결과를 다시 계산해야 한다.

그래서 규칙은 한 번에 바꿀 수 있는 양과 횟수를 좁혀 둔다. 규칙을 고칠 때는 `rules:check`의 막는 시험이 줄지 않는지 본다.

## 배포 순서

규칙을 먼저, 웹을 바로 뒤에 올린다. 새 규칙은 새 필드를 요구하지 않아 먼저 열려 있던 옛 화면도 판을 끝까지 치른다.
옛 화면에서 달라지는 것은 두 가지다. 두 사람이 동시에 나가면 방이 최대 3시간 남을 수 있고,
끊겼다 돌아온 순간에 낡은 시각으로 보낸 완료·탈락이 거절되면 2분 교착 처리까지 기다린다.
