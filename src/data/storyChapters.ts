// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📖 storyChapters.ts — Pokemon Aegis 스토리 모드
//    "포대장의 성도 표류기" (Captain's Johto Drift) — 칠색조 미스터리
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//
// ✅ 수정 OK: openingDialogue, crashDialogue, endingDialogue / title / subtitle / location /
//             theme.primary / heroPool / enemyTypes / bossName
// ❌ 수정 금지: id, chapterNumber, mapId, totalWaves(30), bossWave(0=보스없음),
//             theme.secondary, theme.bg, unlockCondition, interface, export
//
// ※ heroPool 은 반드시 "기본형(base form)"만. 진화체 금지.
// ※ 글은 { ko, en, ja } 세 언어를 함께 적는다(Localized). 하나라도 빠지면 타입에서 걸린다.
//
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🌍 세계관 — 사람이 사라진 성도(Johto)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//
// 사람이 전부 사라진 성도. 질서가 무너지자 가장 센 야생 포켓몬이 빈 체육관을
// 차지해 날뛴다(야생 폭주). 수호신 '칠색조'는 포켓몬을 가장 사랑한 인간의 영혼을
// 그들이 가장 깊이 유대한 포켓몬의 몸으로 불러들였다(정체는 Ch8에서 공개).
// 소문: "여덟 배지를 모으면, 돌아갈 수 있다." 떡밥: 무지개 깃털·연두 글귀·목소리.
//
// 깃털 셈: 장마다 한 장 — 1 빨강(헤라크로스 뿔에 걸려 있던 것, 2장에서 알아챔) 2 주황 3 노랑 4 초록 5 파랑 6 남색 7 보라.
//   글귀의 "여덟 빛"은 깃털이고, 여덟 번째는 칠색조 자신의 깃털(8장 엔딩). 배지 여덟 개와는 따로 센다.
//   4시 14분 = 칠색조의 힘이 다해 깃털이 흩어진 순간. 깃털이 내려앉은 포켓몬이 폭주한다.
//
// 정확한 성도 8체육관(공식 순서 / 한글·영문 / 타입 / 관장 / 에이스):
//   1 도라지시티 Violet · 비행 · 비상(Falkner) · 피죤투(보스 없음)
//   2 고동마을   Azalea · 벌레 · 호일(Bugsy)  · 스라크(Scyther)
//   3 금빛시티   Goldenrod · 노말 · 꼭두(Whitney) · 밀탱크(Miltank)
//   4 인주시티   Ecruteak · 고스트 · 유빈(Morty) · 팬텀(Gengar) — 칠색조 탑 소재지
//   5 진청시티   Cianwood · 격투 · 사도(Chuck) · 강챙이(Poliwrath)
//   6 담청시티   Olivine · 강철 · 규리(Jasmine) · 강철톤(Steelix)
//   7 황토마을   Mahogany · 얼음 · 류옹(Pryce) · 메꾸리(Piloswine)
//   8 검은먹시티 Blackthorn · 드래곤 · 이향(Clair) · 킹드라(Kingdra)
// (세계관상 관장은 사라졌으므로 보스는 그 체육관 에이스의 '야생 폭주' 개체)
//
// 등장인물(보이스): 윤가놈→귀뚤뚜기(401) 입담+자학 / 헤라크로스(214) 진심himbo /
//   딜리버드(225) 허세+자폭 / 사랑동이(370) 햇살+데미지0 / 눈파티→냐스퍼(677) 건조+귀 이야기에 발끈 /
//   에투샤→대포무노(224) 능청도박꾼 / 박세준→파치리스(417) 과묵+약캐철학 / 칠색조(250) 장중.
// 보스: 123 스라크 · 241 밀탱크 · 94 팬텀 · 62 강챙이 · 208 강철톤 · 221 메꾸리 · 230 킹드라
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

import type { Localized } from '../i18n/language';

/** 대사와 함께 보여 주는 물건. feathers 는 깃털 번호(0 빨강 … 6 보라, 7 칠색조의 것). */
export interface StoryPropSpec { clock?: true; badges?: number; feathers?: number[] }

export interface DialogueLine {
  speaker: Localized;
  text: Localized;
  pokemonId?: number;
  prop?: StoryPropSpec;
}

export interface StoryChapter {
  // ── 시스템 필드 (수정 금지) ──
  id: string;
  chapterNumber: number;
  mapId: string;
  totalWaves: number;
  heroPool: number[];
  enemyTypes: string[];
  bossName?: Localized;
  bossWave: number;
  unlockCondition: string;
  // ── 콘텐츠 필드 (수정 가능) ──
  title: Localized;
  subtitle: Localized;
  location: Localized;
  theme: { primary: string; secondary: string; bg: string };
  openingDialogue: DialogueLine[];
  /** 최종 보스와 싸우는 도중에 나오는 대사(3·5·7장). 무대 동작은 game/storyCrash.ts. */
  crashDialogue?: DialogueLine[];
  endingDialogue: DialogueLine[];
}

/** 말하는 이의 이름. 지어낸 사람 이름은 소리대로 적고, 포켓몬은 각 언어판의 이름을 쓴다. */
export const SPEAKERS = {
  yunganom: { ko: '윤가놈', en: 'Yunganom', ja: 'ユンガノム' },
  heracross: { ko: '헤라크로스', en: 'Heracross', ja: 'ヘラクロス' },
  delibird: { ko: '딜리버드', en: 'Delibird', ja: 'デリバード' },
  luvdisc: { ko: '사랑동이', en: 'Luvdisc', ja: 'ラブカス' },
  unknown: { ko: '???', en: '???', ja: '？？？' },
  nunparty: { ko: '눈파티', en: 'Nunparty', ja: 'ヌンパティ' },
  etusha: { ko: '에투샤', en: 'Etusha', ja: 'エトゥーシャ' },
  sejun: { ko: '박세준', en: 'Sejun', ja: 'パク・セジュン' },
  hoOh: { ko: '칠색조', en: 'Ho-Oh', ja: 'ホウオウ' },
} satisfies Record<string, Localized>;

export const AEGIS_STORY_CHAPTERS: StoryChapter[] = [
// ┌─ CHAPTER 1 — 도라지시티 체육관 (비행) ──────────────────────────────────────
{
  id:             'ch1_pallet_plains',
  chapterNumber:  1,
  mapId:          'easiest_straight',
  totalWaves:     30,
  heroPool:       [401, 214, 225, 127],
  enemyTypes:     ['flying', 'normal'],
  bossWave:       30,
  bossName: { ko: '체육관을 차지한 우두머리 — 야생 피죤', en: "The Usurper of the Gym — Wild Pidgeotto",
    ja: 'ジムを占拠したボス 野生のピジョン' },
  unlockCondition: '게임을 시작하면 해금됩니다.',
  theme: { primary: '#93c5fd', secondary: '#166534', bg: 'linear-gradient(135deg, #052e16 0%, #14532d 100%)' },

  title: { ko: '눈을 떠보니 귀뚤뚜기', en: 'Woke Up as a Kricketot',
    ja: '目が覚めたらコロボーシ' },
  subtitle: { ko: '도라지시티 체육관 · 비행 타입 폭주', en: 'Violet City Gym · Flying-type Rampage',
    ja: 'キキョウジム · ひこうタイプの暴走' },
  location: { ko: '도라지시티 체육관 · 첫 번째 배지', en: 'Violet City Gym · First Badge',
    ja: 'キキョウジム · 最初のバッジ' },

  openingDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......어. 분명 새벽까지 "성도행 막차는 떠나갔네~" 노래 부르다 잠들었는데.',
        en: '......Huh. I swear I fell asleep singing "The last train to Johto\'s gone~".',
        ja: '……あれ。たしか明け方まで「ジョウト行きの終電は行っちまった～」って歌いながら寝落ちした気がするんだが。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '천장이 왜 풀냄새가 나냐. 그리고 내 손이... 손이 아니라 더듬이야?',
        en: 'Why does the ceiling smell like grass? And my hands... those are antennae?!',
        ja: 'なんで天井から草のにおいがするんだ。しかも俺の手が……手じゃなくて触角？',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '거울 대신 웅덩이에 비친 얼굴 — 빨간 벌레. 종족값 194. 하필, 귀뚤뚜기.',
        en: 'A puddle for a mirror — a red bug. Base stat 194. Of all things, a Kricketot.',
        ja: '鏡がわりの水たまりに映った顔。赤い虫。種族値194。よりによって、コロボーシ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '게임 속에 빨려들어온 거냐. 그것도 하필 이... 아니, 세상에서 제일 약한 벌레 몸으로.',
        en: 'I got sucked into the game? And in this... no, in the weakest body in the entire world.',
        ja: 'ゲームの中に吸い込まれたってことか。それもよりによってこの……いや、世界でいちばん弱い虫の体で。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '말한다! 귀뚤뚜기가 말을 해! ......그 말투, 그 한숨. 혹시... 포대장님?!',
        en: 'It talks! A talking Kricketot! ...That voice, that sigh— could it be... Captain?!',
        ja: 'しゃべった！コロボーシがしゃべった！……その口ぶり、そのため息。もしかして……隊長さん？！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......잠깐, 넌 헤라크로스? 네가 나를 어떻게 알아? 아니, 그보다 내가 왜 네 대장이냐? 포대장 아니라고!',
        en: '......Wait, you\'re Heracross? How do you know me? And since when am I your Captain?! I am not the captain!',
        ja: '……待て、お前ヘラクロスか？なんで俺を知ってる？いや、それより俺がいつお前の隊長になった？隊長じゃないっての！',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '아니, 반가워서 그렇죠 대장! 근데 비행 타입 폭주라니... 저 4배 약점이라 너무 무서워요!',
        en: 'Aww, I was just happy to see you, Captain! But a Flying-type rampage... I take 4x damage, I\'m terrified!',
        ja: 'いや、うれしくてつい、隊長！でも、ひこうタイプの暴走だなんて……ボク4倍弱点だから、すごく怖いです！',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '저 광장 시계 보세요. 4시 14분에 멈춰 있어요. 사람들이 사라진 바로 그 순간에.',
        en: 'Look at the plaza clock. Frozen at 4:14 — the exact moment everyone vanished.',
        ja: 'あの広場の時計を見てください。4時14分で止まってます。人が消えた、ちょうどその瞬間に。',
      }, prop: { clock: true } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '그날 이후 세상이 어긋났어요. 주인 잃은 체육관을 야생 놈들이 차지하고 미쳐 날뛰죠.',
        en: 'Since that day the world\'s been broken. Wild ones seized the masterless gyms and run rampant.',
        ja: 'あの日から世界がずれてしまったんです。主を失ったジムを野生のやつらが占拠して、暴れまわってます。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......배지 케이스에 먼지가 손가락 한 마디야. 진짜 오래도 비어 있었네.',
        en: '......The badge case has dust a finger deep. It\'s been empty a long, long time.',
        ja: '……バッジケースのほこりが指一節ぶんもある。本当に長いこと空っぽだったんだな。',
      }, prop: { badges: 0 } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '근데 딱 하나, 소문이 돌아요. "여덟 배지를 모으면, 원래 자리로 돌아간다"고.',
        en: 'But there\'s one rumor: "Collect eight badges, and you return to where you belong."',
        ja: 'でも、ひとつだけうわさがあるんです。「八つのバッジを集めれば、元の場所に帰れる」って。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '여덟 배지를... 약캐로... 모은다. 야. 그거 그냥 내가 맨날 하던 짓인데?',
        en: 'Eight badges... with trash mons... wait. That\'s literally what I do every day.',
        ja: '八つのバッジを……弱いポケモンで……集める。おい。それ、俺がいつもやってることじゃないか？',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '약한 애들만 데리고 리그 문턱까지 가 본 사람이야 내가. 멘붕은 사치다. 판 짜자.',
        en: 'I once took a team of nothing but weaklings to the doorstep of the League. No time to panic. Let\'s set the board.',
        ja: '弱いやつらだけ連れてリーグの手前まで行った男だぞ、俺は。落ち込んでるひまはない。作戦を立てよう。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '오오... 벌써 눈빛이 다르세요! 저기 하늘 보세요, 비행 무리가 체육관으로 몰려와요!',
        en: 'Whoa, your eyes already changed! Look up — a flock is swarming the gym!',
        ja: 'おお……もう目つきが違いますね！空を見てください、ひこうタイプの群れがジムに押し寄せてきます！',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '대장님! 마침 근처에 있었습니다! 프레젠트 장전 완료, 딜리버드 출동이요!',
        en: 'Captain! I was right nearby! Present loaded — Delibird, reporting for duty!',
        ja: '隊長！ちょうど近くにおりました！プレゼント装填完了、デリバード出動です！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '딜리버드 너까지... 프레젠트 한 번 잘못 터지면 피아식별 없이 터지는 거 내가 다 기억하거든?',
        en: 'Delibird too... I remember how your Presents blow up regardless of friend or foe, okay?',
        ja: 'デリバード、お前まで……プレゼントが一度しくじると敵も味方もまとめて吹っ飛ぶの、俺は全部おぼえてるからな？',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '에이, 설마 이번엔 자폭 안 하겠죠! 프레젠트, 출발합니다!',
        en: 'Aw, surely I won\'t blow myself up this time! Presents, away!',
        ja: 'やだなあ、さすがに今回は自爆しませんよ！プレゼント、発進します！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '벌써 둘이나 모였네. 통로는 하나뿐이야. 화력 겹치게 깔고 길목에서 끊는다.',
        en: 'Two allies already. There\'s only one path. Stack our fire and cut them at the choke.',
        ja: 'もう二匹もそろったか。通り道は一本だけだ。火力が重なるように並べて、道の途中で止める。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '첫 배지, 따러 간다. 종족값이 다가 아니란 거 — 또 한 번 증명하면 돼.',
        en: 'First badge, here we come. Base stats aren\'t everything — let\'s prove it again.',
        ja: '最初のバッジ、取りに行くぞ。種族値がすべてじゃないってこと、もう一度証明すればいい。',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '막았어요! 마지막 한 마리까지 전부 후퇴! 첫 배지, 손에 넣었어요!',
        en: 'We held! Every last one retreated! The first badge is ours!',
        ja: '防ぎました！最後の一匹まで全部退却！最初のバッジ、手に入れました！',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '제 프레젠트도 한몫했죠? ......그 중간에 터진 폭탄은 못 본 걸로 해주세요.',
        en: 'My Presents helped, right? ...Let\'s pretend that one bomb never happened.',
        ja: 'ボクのプレゼントも役に立ったでしょう？……途中で爆発したぶんは、見なかったことにしてください。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '거봐, 귀뚤뚜기로도 된다니까. ......어? 방금 하늘에 저거.',
        en: 'See? Even a Kricketot can do it. ......Wait — what was that in the sky just now?',
        ja: 'ほらな、コロボーシでもできるんだって。……ん？今、空に何か。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '네? 아무것도 없는데요.',
        en: 'Huh? There\'s nothing there.',
        ja: 'え？何もいませんけど。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '무지개빛 그림자가 스쳤어. 깃털 한 장 같은. ......하필 또 나만 봤네.',
        en: 'A rainbow-colored shadow flickered. Like a single feather. ...And only I saw it. Again.',
        ja: '虹色の影が横切った。羽根一枚みたいな。……よりによって、また俺だけ見たのか。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '기분 탓이라기엔 너무 또렷했어. 일단 기억해 두자. 다음은— 고동마을, 벌레 타입.',
        en: 'Too vivid to be my imagination. File it away. Next — Azalea Town, Bug type.',
        ja: '気のせいにしては、はっきりしすぎてた。とりあえず覚えておこう。次はヒワダタウン、むしタイプだ。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '......고동마을이요. 제 고향이에요. 가면, 보여드릴 게 좀 있어요.',
        en: '......Azalea Town. That\'s my hometown. When we get there, there\'s something I want to show you.',
        ja: '……ヒワダタウンですか。ボクの故郷なんです。着いたら、お見せしたいものがあります。',
      } },
  ],
},

// ┌─ CHAPTER 2 — 고동마을 체육관 (벌레) · 첫 깃털 ─────────────────────────────
{
  id:             'ch2_viridian_walls',
  chapterNumber:  2,
  mapId:          'easy_loop',
  totalWaves:     30,
  heroPool:       [370, 252, 96],
  enemyTypes:     ['bug', 'poison', 'flying'],
  bossWave:       30,
  bossName: { ko: '체육관을 차지한 우두머리 — 야생 스라크', en: "The Usurper of the Gym — Wild Scyther",
    ja: 'ジムを占拠したボス 野生のストライク' },
  unlockCondition: '챕터 1을 클리어하면 해금됩니다.',
  theme: { primary: '#a3e635', secondary: '#15803d', bg: 'linear-gradient(135deg, #052e16 0%, #064e3b 100%)' },

  title: { ko: '벌레의 마을, 그리고 깃털', en: 'The Bug Town, and a Feather',
    ja: '虫の町と、一枚の羽根' },
  subtitle: { ko: '고동마을 체육관 · 벌레 타입 폭주', en: 'Azalea Town Gym · Bug-type Rampage',
    ja: 'ヒワダジム · むしタイプの暴走' },
  location: { ko: '고동마을 체육관 순환로', en: 'Azalea Town Gym Loop',
    ja: 'ヒワダジム 周回路' },

  openingDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '여기가 제 고향, 고동마을이에요. 저 나무 수액통, 어릴 때 친구들이랑 줄 서서 마셨는데.',
        en: 'This is my hometown, Azalea. That sap keg — as a kid I\'d line up with friends to drink from it.',
        ja: 'ここがボクの故郷、ヒワダタウンです。あの木の樹液、小さいころは友だちと並んで飲んだんですよ。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '......지금은 통이 다 엎어져 있네요. 다들 폭주에 휩쓸려 도망쳤거든요.',
        en: '......Now the kegs are all toppled. Everyone fled when the rampage hit.',
        ja: '……今はおけが全部ひっくり返ってますね。みんな暴走に巻き込まれて逃げたんです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '그래서 네가 따라온 거구나. 고향을 되찾고 싶어서.',
        en: 'So that\'s why you came with me. You want your hometown back.',
        ja: 'だからついてきたのか。故郷を取り戻したくて。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '......들켰네요. 포대장님이라면 할 수 있을 것 같았어요. 약한 걸로 강한 걸 이기는 사람이니까.',
        en: '......Caught me. I figured if anyone could, it\'s you — the one who beats the strong with the weak.',
        ja: '……ばれちゃいましたか。隊長さんならできると思ったんです。弱いもので強いものに勝つ人だから。',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '안녕~! 물에서 듣다가 너무 찡해서 튀어나왔어! 나도 끼워줘, 나는 사랑동이야!',
        en: 'Hiii~! I heard that from the water and it was so touching I leapt out! Count me in — I\'m Luvdisc!',
        ja: 'やっほ～！水の中で聞いてたら、じーんとして飛び出しちゃった！あたしも入れて、あたしはラブカスだよ！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '사랑동이 너까지... 우리 셋 중에 저 스라크보다 종족값 높은 놈이 하나도 없네, 진짜.',
        en: 'Luvdisc too? Not one of the three of us beats that Scyther on base stats. Truly.',
        ja: 'ラブカス、お前まで……この三匹の中に、あのストライクより種族値の高いやつが一匹もいないぞ、マジで。',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '괜찮아~ 사랑은 종족값으로 안 재는 거니까! 내 하트 한 방이면 다 녹아!',
        en: 'It\'s fine~ love isn\'t measured in base stats! One of my hearts melts anyone!',
        ja: 'だいじょうぶ～！愛は種族値じゃ測れないから！あたしのハート一発で、みんなとろけちゃうよ！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '하트로 다 될 것 같으면 체육관이 왜 비었겠냐. 너 데미지 두 자리도 안 나오는 거 내가 다 알거든?',
        en: 'If hearts were enough, would the gyms be empty? I know your damage doesn\'t even hit double digits.',
        ja: 'ハートで全部片づくなら、なんでジムが空になったんだ。お前のダメージが二桁にもならないの、俺は知ってるからな？',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '체육관을 차지한 건 야생 스라크예요. 낫 두 자루에, 눈으로 못 쫓을 만큼 빨라요.',
        en: 'The gym was taken by a wild Scyther. Two scythes, and too fast for the eye to follow.',
        ja: 'ジムを占拠したのは野生のストライクです。二本のカマに、目で追えないほどの速さです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '빠른 놈은 길목에서 잡는다. 30웨이브에 나오니까 그전에 화력 모아둬.',
        en: 'Fast ones get caught at the choke. It comes at wave 30 — bank our firepower before then.',
        ja: '速いやつは道の途中で仕留める。ウェーブ30に出るから、それまでに火力をためておけ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......근데 저 스라크. 주변 공기가 무지개로 일렁여. 어제 본 그 빛이랑 똑같아.',
        en: '......But that Scyther — the air around it shimmers like a rainbow. Same light I saw yesterday.',
        ja: '……だけどあのストライク。まわりの空気が虹色にゆらめいてる。昨日見た光とまったく同じだ。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '폭주한 놈들 곁에 가끔 그런 게 보인대요. 다들 헛것이라던데, 포대장님은 자꾸 보시네요.',
        en: 'They say it appears near the rampaging ones. Everyone calls it a trick of the eye, but you keep seeing it.',
        ja: '暴走したやつのそばで、たまにそういうのが見えるそうです。みんな幻だって言うんですが、隊長さんはよく見ますね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '헛것은 사람 가려서 안 보여. 저 스라크 쓰러뜨리고 직접 확인한다. 배치 시작.',
        en: 'Tricks of the eye don\'t pick favorites. We down that Scyther and find out. Deploy.',
        ja: '幻なら人を選んだりしない。あのストライクを倒して、この目で確かめる。配置開始だ。',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '스라크 다운! 고동마을 체육관 탈환! 두 번째 배지예요!',
        en: 'Scyther down! Azalea Gym reclaimed! That\'s the second badge!',
        ja: 'ストライク、ダウン！ヒワダタウンのジムを奪還！二つ目のバッジです！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......봐, 헛것 아니었지. 스라크가 쓰러진 자리에 이게 떨어졌어. 주황빛 깃털 한 장.',
        en: '......See, not imagination. This dropped where the Scyther fell. A single orange feather.',
        ja: '……見ろ、幻じゃなかった。ストライクが倒れたところにこれが落ちてた。だいだい色の羽根が一枚。',
      }, prop: { feathers: [1] } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '우와~ 따뜻해! 손...지느러미를 대니까 마음이 막 차오르는 느낌이야!',
        en: 'Wow~ it\'s warm! When I touch it with my fin, my heart just swells up!',
        ja: 'わぁ～、あったかい！手……じゃなくてヒレを当てると、胸がいっぱいになる感じ！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '이거 칠색조 깃털이야. 성도 수호신의 무지개 깃털. ......왜 폭주한 보스가 이걸 쥐고 있지?',
        en: 'This is a Ho-Oh feather. The guardian\'s rainbow plume. ......Why was a rampaging boss holding it?',
        ja: 'これ、ホウオウの羽根だ。ジョウトの守り神の、虹色の羽根。……なんで暴走したボスがこれを持ってる？',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '어? 저 도라지 체육관에서 나올 때부터 뿔에 빨간 깃털이 하나 걸려 있었는데... 이것도 그거예요?',
        en: 'Huh? I\'ve had a red feather stuck on my horn ever since the Violet gym... is this the same thing?',
        ja: 'あれ？ボク、キキョウのジムを出たときから、ツノに赤い羽根が一枚引っかかってたんですけど……これもそうですか？',
      }, prop: { feathers: [0, 1] } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......그걸 이제 말하냐. 그럼 벌써 두 장째네.',
        en: '......And you tell me now? Then that\'s already two.',
        ja: '……それを今ごろ言うのか。じゃあ、もう二枚目だな。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '수호신의 깃털이 적한테요? 그건 마치... 누가 일부러 놔둔 것 같은데요.',
        en: 'The guardian\'s feather, on an enemy? It\'s almost like... someone left it there on purpose.',
        ja: '守り神の羽根が敵のところに？それじゃまるで……誰かがわざと置いたみたいですね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '바로 그거야. 빙의도, 깃털도, 소문도. 전부 우연이 아니야. 누군가 판을 깔았어.',
        en: 'Exactly. The possession, the feather, the rumor — none of it\'s coincidence. Someone set this board.',
        ja: 'まさにそれだ。この体も、羽根も、うわさも。全部偶然じゃない。誰かが舞台を用意したんだ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '그럼 답은 하나. 끝까지 가서 그 누군가 얼굴을 본다. 깃털, 잘 챙겨둬.',
        en: 'Then there\'s only one answer. Go all the way and see that someone\'s face. Keep the feather safe.',
        ja: 'なら答えはひとつ。最後まで行って、その誰かの顔を拝む。羽根、しっかり持っておけ。',
      } },
  ],
},

// ┌─ CHAPTER 3 — 금빛시티 체육관 (노말) · 눈파티 합류 [사이다1] ───────────────
{
  id:             'ch3_altomare_coast',
  chapterNumber:  3,
  mapId:          'extreme_aggro_shortcut',
  totalWaves:     30,
  heroPool:       [677, 194, 220],
  enemyTypes:     ['normal'],
  bossWave:       30,
  bossName: { ko: '굴러오는 재앙 — 야생 밀탱크', en: "Rolling Disaster — Wild Miltank",
    ja: '転がる災い 野生のミルタンク' },
  unlockCondition: '챕터 2를 클리어하면 해금됩니다.',
  theme: { primary: '#fcd34d', secondary: '#0369a1', bg: 'linear-gradient(135deg, #0c4a6e 0%, #075985 100%)' },

  title: { ko: '구르기, 그리고 난입', en: 'Rollout, and a Crasher',
    ja: 'ころがる、そして乱入' },
  subtitle: { ko: '금빛시티 체육관 · 노말 타입 폭주', en: 'Goldenrod City Gym · Normal-type Rampage',
    ja: 'コガネジム · ノーマルタイプの暴走' },
  location: { ko: '금빛시티 체육관 중앙홀', en: 'Goldenrod City Gym Atrium',
    ja: 'コガネジム 中央ホール' },

  openingDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '금빛시티. 성도에서 제일 컸던 도시인데, 라디오탑 전광판이 다 꺼져 있네.',
        en: 'Goldenrod City. The biggest city in Johto, and the Radio Tower screens are all dark.',
        ja: 'コガネシティ。ジョウトでいちばん大きな街だったのに、ラジオ塔の電光板が全部消えてるな。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '포대장님, 정면에 그게... 노말 타입 주제에 트레이너들 무덤을 만든 그 소.',
        en: 'Captain, dead ahead... that cow. A Normal type that buried countless trainers.',
        ja: '隊長さん、正面にあれが……ノーマルタイプなのに、たくさんのトレーナーを泣かせてきたあの牛。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......밀탱크. 어릴 때 꼭두 체육관에서 저 구르기에 6마리 전멸당했어. 트라우마야.',
        en: '......Miltank. As a kid, Whitney\'s wiped my whole team of six with that Rollout. Pure trauma.',
        ja: '……ミルタンク。子どものころ、アカネのジムであの「ころがる」に6匹とも全滅させられた。トラウマだ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '구르기는 칠 때마다 빨라지고 세져. 구르기 시작하면 못 멈춰. 그전에 끝내야 해.',
        en: 'Rollout speeds up and hits harder each hit. Once it rolls, you can\'t stop it. End it before that.',
        ja: '「ころがる」は当たるたびに速く、強くなる。始まったら止められない。その前に終わらせるしかない。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '게다가 길이 길어서 빠른 놈들이 먼저 빠져나온다. 화력 분산되면 끝장이야.',
        en: 'The road is long too, so the fast ones slip out ahead of the rest. Split your fire and it\'s over.',
        ja: 'しかも道が長いから、速いやつらが先に抜けてくる。火力が散ったら終わりだ。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '그 소는 30웨이브에 나온대요. 그때까지 버티면서 화력을 모아야겠어요.',
        en: 'They say the cow shows up at wave 30. We hold until then and save up our firepower.',
        ja: 'あの牛はウェーブ30に出るそうです。それまで耐えながら火力をためましょう。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '길목마다 겹쳐 세운다. 두 번은 안 져. 배치 시작.',
        en: 'Overlap at every choke point. I\'m not losing twice. Deploy.',
        ja: '道の途中に重ねて置く。二度は負けない。配置開始だ。',
      } },
  ],
  crashDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '밀탱크가... 구르기 시작했어요! 가속이 붙었어요, 너무 빨라요!',
        en: 'The Miltank... it\'s started rolling! It\'s accelerating, too fast!',
        ja: 'ミルタンクが……「ころがる」を始めました！どんどん加速して、速すぎます！',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '하, 하트 안 통해! 그냥 튕겨나가!',
        en: 'M-my hearts bounce right off!',
        ja: 'ハ、ハートがきかない！はね返されちゃう！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '막아! ......안 돼, 화력이 모자라. 이대로면 체육관이 뚫린—',
        en: 'Block it! ......No good, not enough firepower. At this rate the gym falls—',
        ja: '止めろ！……だめだ、火力が足りない。このままじゃジムを突破され――',
      } },
    { speaker: SPEAKERS.unknown, pokemonId: 677,
      text: {
        ko: '— 거 물 한 잔 마시고 오는 사이에 개판이 났네요. 사이코키네시스.',
        en: '— Left to get a glass of water for one second, and it\'s already a mess. Psychic.',
        ja: '――ちょっと水を飲みに行ったすきに、めちゃくちゃになってますね。サイコキネシス。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '굴러오던 밀탱크가... 공중에서 그대로 멈췄어?! 누구야, 이 사이코키네시스는!',
        en: 'The rolling Miltank... froze in midair?! Who\'s casting this telekinesis?!',
        ja: '転がってきたミルタンクが……空中でそのまま止まった？！誰だ、このサイコキネシスは！',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '제때 왔네요. 오랜만이에요, 포대장님. 이 눈으로 보니까 더 못생기셨네요.',
        en: 'Right on time. It\'s been a while, Captain-nim. You\'re even uglier through these eyes.',
        ja: '間に合いましたね。お久しぶりです、隊長さん。この目で見ると、ますます不細工ですね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '그 까칠한 말투... 눈파티님?! 눈파티님도 빨려들어오신 거예요?! 그것도 제일 아끼시던 냐스퍼로?!',
        en: 'That prickly tone... Nunparty-nim?! You got pulled in too?! As your beloved Espurr, no less?!',
        ja: 'そのトゲのある言い方……ヌンパティさん？！ヌンパティさんも吸い込まれたんですか？！それもいちばんかわいがってたニャスパーに？！',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '제일 오래 함께한 녀석이라 그런가 보죠. 근데 빙의되는 순간 무지개빛 깃털을 봤어요. 포대장님도 보셨죠.',
        en: 'Espurr has been with me the longest, so I suppose it figures. But I saw a rainbow feather the moment I possessed this body. You did too, Captain-nim.',
        ja: 'いちばん長くいっしょにいた子だからでしょうね。ところで、この体に入る瞬間、虹色の羽根を見ました。隊長さんも見たでしょう。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '네, 봤어요. 그럼 다른 분들도 여기 어딘가 있다는 거네요. ......근데 눈파티님, 그 귀 한 번만 들춰 봐도 돼요?',
        en: 'So the others are here somewhere too. ......By the way, Nunparty-nim, can I lift those ears? Just once?',
        ja: 'ええ、見ました。じゃあ、ほかの方々もどこかにいるってことですね。……ところでヌンパティさん、その耳、一度だけめくってみてもいいですか？',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '도감 안 보셨어요? 귀가 들리면 안에 눌러 둔 힘이 다 쏟아집니다. 귀 얘기 한 번만 더 하시면 이 밀탱크, 포대장님한테 던집니다.',
        en: 'Haven\'t you read the Pokédex? Lift the ears and all the power held inside spills out. Say "ears" one more time and I will throw this Miltank at you, Captain-nim.',
        ja: '図鑑を読んでないんですか？耳が持ち上がると、中に抑えている力が全部あふれ出します。もう一度耳の話をしたら、このミルタンクを隊長さんに投げますよ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '알았어요 알았어요! ......귀는 포기하겠습니다. 일단 이 소부터 끝내죠. 제가 화력 몰 테니 묶어주세요!',
        en: 'Okay okay! ......I give up on the ears. Let\'s finish this cow first. I\'ll mass fire — please hold it!',
        ja: 'わかりました、わかりましたって！……耳はあきらめます。まずはこの牛を片づけましょう。俺が火力を集めるので、止めておいてください！',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '밀탱크 다운. 구르기도 못 끝내고 갔네요. 세 번째 배지, 그리고 노란 깃털이에요.',
        en: 'Miltank down. It didn\'t even finish its roll. Third badge, and a yellow feather.',
        ja: 'ミルタンク、ダウン。「ころがる」を最後まで出せずに終わりましたね。三つ目のバッジ、それに黄色い羽根です。',
      }, prop: { feathers: [2] } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......20년 묵은 트라우마, 오늘 갚았네요. 그것도 눈파티님이랑 같이요. 고맙습니다, 진심으로.',
        en: '......Twenty years of trauma, settled today. With you, Nunparty-nim. Thank you, I mean it.',
        ja: '……20年もののトラウマ、今日返しました。しかもヌンパティさんといっしょに。ありがとうございます、心から。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '...아니, 정정합니다. 어릴 때 진 건 제 실력이 아니라 나이 탓이었습니다.',
        en: '...Actually, correction. Losing back then was my age, not my skill.',
        ja: '……いや、訂正します。子どものころ負けたのは、俺の実力じゃなくて年のせいでした。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '나왔다, 포대장님 허세! 다 같이 박수!',
        en: 'There it is — Captain\'s bluster! Everyone, applause!',
        ja: '出た、隊長さんの強がり！みんなで拍手！',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '박수는 아껴 두시고, 정리하시죠. 사람이 사라졌고, 저희는 아끼던 포켓몬의 몸으로 소환되었고, 보스가 깃털을 쥐고 있었습니다.',
        en: 'Save the applause. Let\'s recap: humans vanished, we were summoned into the Pokémon we cherish, the boss held a feather.',
        ja: '拍手は取っておいて、整理しましょう。人が消えて、私たちはお気に入りのポケモンの体で呼び出され、ボスが羽根を持っていました。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '셋 다 따로 보면 우연이지만, 겹쳐 보면 설계네요. 누군가 저희를 이 판에 올려놓은 모양이에요.',
        en: 'Each alone is coincidence. Stacked, it\'s design. Someone placed us on this board.',
        ja: '三つとも、別々に見れば偶然ですが、重ねて見れば筋書きですね。誰かが私たちをこの舞台に上げたようです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '"8배지 모으면 돌아간다"는 소문도 그 누군가가 흘렸겠지요. 미끼인지 진실인지는 모르지만요.',
        en: 'That same someone probably spread the "eight badges" rumor. Bait or truth, we don\'t know yet.',
        ja: '「八つのバッジを集めれば帰れる」といううわさも、その誰かが流したんでしょうね。えさなのか本当なのかは、わかりませんが。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '그럼 목표가 둘이네요. 나머지 동료 찾기, 그리고 깃털의 주인 찾기.',
        en: 'Then we have two goals: find the rest of our friends, and find the feather\'s owner.',
        ja: 'じゃあ目標は二つですね。残りの仲間を探すこと、それから羽根の持ち主を探すこと。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '다음은 인주시티. ......거기, 칠색조의 탑이 있는 도시예요. 깃털 주인의 단서가 있을지도 모르고요.',
        en: 'Next is Ecruteak. ......The city of Ho-Oh\'s tower. The feather\'s owner may leave a clue there.',
        ja: '次はエンジュシティ。……ホウオウの塔がある街です。羽根の持ち主の手がかりがあるかもしれません。',
      } },
  ],
},

// ┌─ CHAPTER 4 — 인주시티 체육관 (고스트) · 칠색조의 탑 ───────────────────────
{
  id:             'ch4_dark_cave',
  chapterNumber:  4,
  mapId:          'medium_multi_s',
  totalWaves:     30,
  heroPool:       [361, 133],
  enemyTypes:     ['ghost', 'poison'],
  bossWave:       30,
  bossName: { ko: '체육관을 삼킨 그림자 — 야생 팬텀', en: "The Shadow That Swallowed the Gym — Wild Gengar",
    ja: 'ジムをのみこんだ影 野生のゲンガー' },
  unlockCondition: '챕터 3을 클리어하면 해금됩니다.',
  theme: { primary: '#c4b5fd', secondary: '#6d28d9', bg: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 100%)' },

  title: { ko: '탑에서 새어나오는 빛', en: 'Light from the Tower',
    ja: '塔からもれる光' },
  subtitle: { ko: '인주시티 체육관 · 고스트 타입 폭주', en: 'Ecruteak City Gym · Ghost-type Rampage',
    ja: 'エンジュジム · ゴーストタイプの暴走' },
  location: { ko: '인주시티 체육관 안개 회랑', en: 'Ecruteak City Gym Foggy Corridor',
    ja: 'エンジュジム 霧の回廊' },

  openingDialogue: [
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '저기 보세요. 체육관 너머, 탑 꼭대기에서 무지개빛이 새어나오고 있네요.',
        en: 'Look — beyond the gym, the tower\'s peak. Rainbow light is leaking out of it.',
        ja: 'あそこを見てください。ジムの向こう、塔のてっぺんから虹色の光がもれています。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '깃털이랑 똑같은 색이네요. 소문의 출처는 저 탑이 맞는 것 같습니다.',
        en: 'Same color as the feather. That tower is the source of the rumor, I\'d bet.',
        ja: '羽根とまったく同じ色ですね。うわさの出どころは、あの塔で間違いなさそうです。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '근데 탑 가는 길을 고스트 체육관이 막고 있어요. 안개가 자욱한 미로예요.',
        en: 'But the ghost gym blocks the way to the tower. A maze thick with fog.',
        ja: 'でも、塔への道をゴーストのジムがふさいでます。霧が立ちこめた迷路です。',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '귀신은 제 프레젠트가 무서워서— 아, 노말 타입이라 고스트한텐... 아하하...',
        en: 'Ghosts fear my Presents— ah, not great against Ghost. Hahaha.',
        ja: 'おばけはボクのプレゼントが怖くて……あっ、ノーマルタイプだからゴーストには……あははは……',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '고스트는 정면승부를 하지 않아요. 빙 돌아 약한 곳을 노립니다. 갈림길마다 빈틈을 지워야 해요.',
        en: 'Ghosts don\'t fight head-on. They circle and strike the weak spot. Seal every gap at the forks.',
        ja: 'ゴーストは正面から勝負しません。回り込んで弱いところをねらいます。分かれ道ごとにすきをなくしましょう。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '안개 속에서 옛 트레이너들의 목소리가 들리는 것 같지 않나요. ......진짜 사람이 그리운 도시네요.',
        en: 'Don\'t you almost hear old trainers\' voices in the fog? ......This city really misses its people.',
        ja: '霧の中から、昔のトレーナーたちの声が聞こえる気がしませんか。……本当に、人が恋しくなる街ですね。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '감상은 나중에 하시죠. 우두머리는 팬텀이고, 그림자 자체예요. 한곳에 몰아 실체화될 때 박살내세요.',
        en: 'Sentiment later. The boss is a Gengar, pure shadow. Corner it and smash it when it solidifies.',
        ja: '感想はあとにしましょう。ボスはゲンガー、影そのものです。一か所に集めて、姿を現したところをたたいてください。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '이 체육관만 뚫으면 탑이네요. 거기 가면 누가 저희를 불렀는지 알아낼 수 있겠네요. 배치 시작하죠.',
        en: 'Clear this gym and the tower\'s next. There we learn who called us. Deploy.',
        ja: 'このジムさえ抜ければ塔ですね。あそこに行けば、誰が俺たちを呼んだのかわかりそうだ。配置を始めましょう。',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '팬텀이 안개째 걷혔어요! 네 번째 배지! 그리고... 또 깃털이 떨어졌어요!',
        en: 'The Gengar lifted with the fog! Fourth badge! And... another feather dropped!',
        ja: 'ゲンガーが霧ごと消えました！四つ目のバッジ！それに……また羽根が落ちてます！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '이걸로 네 장이네요. 색이 다 다릅니다. 빨강, 주황, 노랑, 초록... 모으면 무지개가 되겠는데요.',
        en: 'Four now. Every one a different color. Red, orange, yellow, green... collect them and you\'d get a rainbow.',
        ja: 'これで四枚ですね。全部色が違う。赤、だいだい、黄、緑……集めたら虹になりそうです。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '탑에 올라가 봤는데 비어 있더라고요. 대신 제단에 글귀가 새겨져 있었어요.',
        en: 'I climbed the tower. Empty. But there was an inscription on the altar.',
        ja: '塔に登ってみましたが、空っぽでした。代わりに祭壇に言葉が刻まれていました。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '"여덟 빛이 모이면, 길이 열린다." ......여덟이요. 배지도 마침 여덟 개죠.',
        en: '"When eight lights gather, the path opens." ......Eight. And there happen to be eight badges.',
        ja: '「八つの光が集まるとき、道は開かれる」……八つです。バッジもちょうど八つですね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '소문이 거짓은 아니란 뜻이네요. 그 빛이 배지인지 깃털인지는 둘 다 모아 보면 알겠죠.',
        en: 'So the rumor isn\'t a lie. Whether those lights are badges or feathers, we\'ll know once we have both.',
        ja: 'うわさは嘘じゃなかったってことですね。その光がバッジなのか羽根なのかは、両方集めてみればわかるでしょう。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '거짓이 아닌 것과 그게 전부인 것은 달라요. 누가, 왜 저희를 불렀는지는 여전히 빈칸입니다.',
        en: '"Not a lie" and "the whole truth" are different. Who called us, and why, is still a blank.',
        ja: '嘘ではないことと、それがすべてであることは違います。誰が、なぜ私たちを呼んだのかは、まだ空欄です。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '그러니까 빈칸을 채우러 가야죠. 다음은 진청시티 — 격투입니다. 힘으로 밀어붙이는 동네네요.',
        en: 'So we go fill that blank. Next is Cianwood — Fighting. A town that bulldozes you with muscle.',
        ja: 'だから空欄を埋めに行くんですよ。次はタンバシティ、かくとうです。力で押してくる街ですね。',
      } },
  ],
},

// ┌─ CHAPTER 5 — 진청시티 체육관 (격투) · 에투샤 합류 [사이다2] ───────────────
{
  id:             'ch5_orre_desert',
  chapterNumber:  5,
  mapId:          'medium_merge',
  totalWaves:     30,
  heroPool:       [223, 81, 132, 287],
  enemyTypes:     ['fighting'],
  bossWave:       30,
  bossName: { ko: '주먹과 격류의 폭군 — 야생 강챙이', en: "Tyrant of Fist and Torrent — Wild Poliwrath",
    ja: '拳と激流の暴君 野生のニョロボン' },
  unlockCondition: '챕터 4를 클리어하면 해금됩니다.',
  theme: { primary: '#f87171', secondary: '#c2410c', bg: 'linear-gradient(135deg, #431407 0%, #7c2d12 100%)' },

  title: { ko: '먹물 한 발의 등장', en: 'Enter: One Shot of Ink',
    ja: 'スミ一発の登場' },
  subtitle: { ko: '진청시티 체육관 · 격투 타입 폭주', en: 'Cianwood City Gym · Fighting-type Rampage',
    ja: 'タンバジム · かくとうタイプの暴走' },
  location: { ko: '진청시티 체육관 수련장', en: 'Cianwood City Gym Dojo',
    ja: 'タンバジム 修行場' },

  openingDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '진청시티. 바다 건너 외딴 수련의 도시. 모래주머니가 아직도 천장에 매달려 흔들리네요.',
        en: 'Cianwood. A remote training town across the sea. The sandbags still sway from the ceiling.',
        ja: 'タンバシティ。海の向こうの、修行の街。サンドバッグがまだ天井からぶら下がって揺れてますね。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '우두머리는 물과 주먹을 쓰는 강챙이, 30웨이브. 저도 격투가 섞였지만... 저 맷집은 솔직히 무리예요.',
        en: 'The boss is a Poliwrath — fists and water, wave 30. I\'m part Fighting too, but... that bulk is honestly too much.',
        ja: 'ボスは水と拳を使うニョロボン、ウェーブ30。ボクもかくとうが入ってますけど……あの頑丈さは正直きついです。',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '선물 받을 손은 있을까요? 저분, 주먹을 한 번도 안 펴던데요.',
        en: 'Think he has a free hand for a present? He hasn\'t unclenched those fists once.',
        ja: 'プレゼントを受け取る手はあるんでしょうか？あの方、一度も拳を開いてませんけど。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '두 갈래 길이 가운데서 합쳐집니다. 합류 지점에서 한꺼번에 맞으면 끝이에요. 저희 둘 화력으론 빠듯합니다.',
        en: 'Two paths merge in the center. Take a hit there all at once and it\'s over. Just us two is too thin.',
        ja: '二本の道が真ん中で合流します。合流地点でまとめて受けたら終わりです。私たち二人の火力ではぎりぎりですね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '강챙이는 물/격투라 전기·풀·비행·에스퍼·페어리에 약해요. 약점 위주로 짜고, 합류점 앞에서 끊죠. 배치 시작합니다.',
        en: 'Poliwrath\'s Water/Fighting — weak to Electric, Grass, Flying, Psychic, Fairy. Build around that and cut them off before the merge. Deploy.',
        ja: 'ニョロボンはみず・かくとうだから、でんき・くさ・ひこう・エスパー・フェアリーに弱い。弱点中心で組んで、合流地点の手前で止めましょう。配置開始です。',
      } },
  ],
  crashDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '맞으면서도 안 멈추네요, 저 강챙이! 이대로 가면 밀립니다!',
        en: 'That Poliwrath takes every hit and keeps walking! We\'re getting pushed back!',
        ja: '攻撃を受けても止まりませんよ、あのニョロボン！このままだと押し切られます！',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '합류점이 무너져요! 한 명만, 딱 한 명만 더 있으면 막을 텐데—!',
        en: 'The merge point is collapsing! One more, just one more body and we\'d hold—!',
        ja: '合流地点がくずれます！あと一人、あと一人だけいれば防げるのに――！',
      } },
    { speaker: SPEAKERS.unknown, pokemonId: 224,
      text: {
        ko: '— 라인 뚫리기 일보 직전! 딱 재미있을 때 왔네요! 먹물 발사아아!',
        en: '— Just about to collapse! I showed up at the fun part! Ink Shot, fire!',
        ja: '――突破される寸前！いちばんおもしろいところで来ましたね！スミ発射ーっ！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '강챙이가 먹물 뒤집어쓰고 눈을 못 떠?! ......저 신난 문어, 설마 에투샤님?!',
        en: 'The Poliwrath\'s blinded by ink?! ......That giddy octopus, no way, Etusha-nim?!',
        ja: 'ニョロボンがスミをかぶって目を開けられない？！……あのノリノリのタコ、まさかエトゥーシャさん？！',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '판이 벌어졌는데 문어라고 빠질 수 있나요! 막히면 주사위라도 굴려야죠! 에투샤 등장이요!',
        en: 'The table\'s open — being an octopus won\'t keep me out! When in doubt, roll the dice! Etusha has arrived!',
        ja: '勝負の場が開かれたのに、タコだからって抜けられますか！行きづまったらサイコロを振るまで！エトゥーシャ、参上です！',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '......역시 에투샤님도 끌려오셨군요. 그것도 제일 좋아하시던 대포무노 몸으로요. 이걸로 셋이네요.',
        en: '......So you got dragged in too, Etusha-nim. In the body of your favorite, Octillery, no less. That makes three.',
        ja: '……やっぱりエトゥーシャさんも呼ばれていましたか。それもいちばん好きなオクタンの体で。これで三人ですね。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '반갑습니다 여러분! 근데 저 빙의되는 순간에 목소리를 들었어요. 굵고 따뜻한 목소리였습니다.',
        en: 'Good to see you all! But the moment I was pulled in, I heard a voice. Deep and warm.',
        ja: 'みなさん、どうも！ところで私、この体に入る瞬間に声を聞いたんです。太くて温かい声でした。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '"성도를 되돌려라." 딱 그 한마디였어요. 명령이 아니라... 부탁하는 톤이었습니다.',
        en: '"Restore Johto." Just that. Not a command... more like a plea.',
        ja: '「ジョウトを元に戻してくれ」ただその一言でした。命令じゃなくて……頼むような口調でした。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '부탁... 깃털, 탑, 글귀, 그리고 목소리. 흩어진 조각이 한 그림으로 맞춰지네요.',
        en: 'A plea... feather, tower, inscription, and now a voice. The scattered pieces form one picture.',
        ja: '頼む……羽根、塔、言葉、そして声。ばらばらのかけらが一枚の絵になってきましたね。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '저희를 부른 게 "의지"를 가진 존재라는 거네요. 적이 아니라, 도와달라는 쪽이요.',
        en: 'Whatever summoned us has a "will." Not an enemy — something asking for help.',
        ja: '私たちを呼んだのは「意志」を持つ存在ということですね。敵ではなく、助けを求める側の。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '추리는 이따 하시죠! 오늘 주사위 운이 좀 따라주네요 — 일단 저 떡대부터 재우겠습니다. 물대포, 풀충전!',
        en: 'Detective work later! The dice are rolling my way today — first, that bruiser sleeps. Hydro Pump, full charge!',
        ja: '推理はあとにしましょう！今日はサイコロの運が向いてますよ。まずはあのでかいのを寝かせます。みずでっぽう、フルチャージ！',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '강챙이 다운! 맷집이고 뭐고 먹물 앞에선 장사 없네요! 다섯 번째 배지에 파란 깃털까지 챙겼습니다!',
        en: 'Poliwrath down! All that bulk means nothing against the ink! Fifth badge, and a blue feather too!',
        ja: 'ニョロボン、ダウン！頑丈だろうと何だろうと、スミの前では勝てませんね！五つ目のバッジに青い羽根もいただきました！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '에투샤님 먹물 미쳤네요. 저희 약캐 팀에 드디어 상대 눈을 가려 줄 분이 생겼습니다.',
        en: 'Etusha-nim\'s ink is insane. Our trash-mon squad finally has someone to blind the enemy.',
        ja: 'エトゥーシャさんのスミ、すごすぎますね。俺たち弱小チームに、ついに相手の目をふさいでくれる人が来ました。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '정리하면 — 그 목소리는 "되돌리라"고 했어요. 저희를 도구로 쓴 게 아니라, 부탁한 겁니다.',
        en: 'To sum up — the voice said "restore." It didn\'t use us as tools; it asked us.',
        ja: '整理すると、その声は「元に戻してくれ」と言いました。私たちを道具として使ったのではなく、頼んだんです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '부탁할 마음은 있는데 직접 손은 못 쓰는 존재. 약해진 수호신... 칠색조라면 전부 들어맞네요.',
        en: 'Something willing to ask but unable to act itself. A weakened guardian... Ho-Oh fits perfectly.',
        ja: '頼みたい気持ちはあるのに、自分では手を出せない存在。弱った守り神……ホウオウなら全部つじつまが合いますね。',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '수호신이 우릴 골랐다니~ 왠지 어깨가 으쓱해진다!',
        en: 'A guardian chose us~ I feel my chest puffing up with pride!',
        ja: '守り神があたしたちを選んだなんて～！なんだか鼻が高いなあ！',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '근데 한 명 비잖아요. 늘 넷이었는데. 박세준님은 어디서 뭐 하고 있는 거예요?',
        en: 'But we\'re one short. It was always the four of us. Where\'s Sejun-nim, what\'s he up to?',
        ja: 'でも、一人足りませんね。いつも四人だったのに。パク・セジュンさんはどこで何をしてるんでしょう？',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '그분 실력이면 빨려들어오셨어도... 분명 어딘가서 혼자 다 때려잡고 계시겠네요. 다음, 담청 강철 체육관입니다.',
        en: 'With skills like his, even if he got pulled in too... he\'s probably soloing something somewhere. Next: Olivine\'s steel gym.',
        ja: 'あの人の腕前なら、吸い込まれていても……きっとどこかで一人で全部倒してるでしょうね。次はアサギのはがねジムです。',
      } },
  ],
},

// ┌─ CHAPTER 6 — 담청시티 체육관 (강철) · 7색 깃털 완성 ───────────────────────
{
  id:             'ch6_safari_savanna',
  chapterNumber:  6,
  mapId:          'hard_straight_wide',
  totalWaves:     30,
  heroPool:       [276, 446],
  enemyTypes:     ['steel', 'electric'],
  bossWave:       30,
  bossName: { ko: '녹슨 거구 — 야생 강철톤', en: "The Rusted Colossus — Wild Steelix",
    ja: 'さびた巨体 野生のハガネール' },
  unlockCondition: '챕터 5를 클리어하면 해금됩니다.',
  theme: { primary: '#94a3b8', secondary: '#4d7c0f', bg: 'linear-gradient(135deg, #1a2e05 0%, #365314 100%)' },

  title: { ko: '여섯 빛이 모이다', en: 'Six Lights Gather',
    ja: '六つの光が集まる' },
  subtitle: { ko: '담청시티 체육관 · 강철 타입 폭주', en: 'Olivine City Gym · Steel-type Rampage',
    ja: 'アサギジム · はがねタイプの暴走' },
  location: { ko: '담청시티 체육관 강철 회랑', en: 'Olivine City Gym Steel Hall',
    ja: 'アサギジム 鋼の回廊' },

  openingDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '담청시티. 등대로 유명한 항구였는데, 등댓불이 꺼져서 배 한 척 안 들어오네요.',
        en: 'Olivine. A port famous for its lighthouse — but the beacon\'s dark, and not one ship comes in.',
        ja: 'アサギシティ。灯台で有名な港だったのに、灯りが消えて船が一隻も入ってきませんね。',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '깜깜해서 바다가 하나도 안 보여~ 물고기들도 길 잃겠다...',
        en: 'It\'s so dark I can\'t see the sea at all~ Even the fish must be lost...',
        ja: '真っ暗で海がぜんぜん見えないよ～。お魚たちも迷子になっちゃう……',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '덩치가 커서 그런가, 물대포가 박히는데도 꿈쩍을 안 하네요. 한 마리 잡는 데 한세월이겠는데요?',
        en: 'Must be the size. My Hydro Pump lands and it doesn\'t even flinch. Gonna take forever per kill, huh?',
        ja: '体が大きいせいか、みずでっぽうが当たってもびくともしませんね。一匹倒すのに日が暮れますよ？',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '강철은 불·격투·땅에 약해요. 그쪽 화력 위주로 짜야 합니다. 폭이 넓어서 한 번에 셋씩 밀려와요.',
        en: 'Steel\'s weak to Fire, Fighting, Ground. Build around those. The lane\'s wide — they come three at a time.',
        ja: 'はがねはほのお・かくとう・じめんに弱いです。その火力を中心に組みましょう。道幅が広いので、一度に三匹ずつ来ます。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '광역 화력이 핵심이네요. 우두머리는 강철톤이고 30웨이브에 나옵니다. HP가 산만 해요. 못 뚫으면 깎으시죠.',
        en: 'Area damage is key. Boss is a Steelix, wave 30. HP like a mountain. Can\'t pierce it? Whittle it.',
        ja: '範囲攻撃がカギですね。ボスはハガネール、ウェーブ30に出ます。HPが山みたいに多い。貫けないなら削りましょう。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '포대장님, 모은 깃털 보세요. 빨강 주황 노랑 초록 파랑... 다섯 색이에요.',
        en: 'Captain, look at our feathers. Red, orange, yellow, green, blue... five colors.',
        ja: '隊長さん、集めた羽根を見てください。赤、だいだい、黄、緑、青……五色です。',
      }, prop: { feathers: [0, 1, 2, 3, 4] } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '여기서 한 장 더 나오면 여섯 색이네요. 글귀가 말한 "빛"은 배지가 아니라 이쪽 같습니다.',
        en: 'One more here makes six. I think the "lights" in the inscription are these, not the badges.',
        ja: 'ここでもう一枚出れば六色ですね。言葉にあった「光」はバッジじゃなくて、こっちのようです。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '그런데 무지개는 일곱 색이고 글귀는 여덟 빛이에요. 다 모아도 한 장이 비네요.',
        en: 'But a rainbow has seven colors, and the inscription says eight lights. Even with all of them, we\'re one short.',
        ja: 'ですが、虹は七色で、言葉は八つの光です。全部集めても一枚足りませんね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '남은 한 장은 판을 짠 분한테 직접 물어보죠. 일단 이 고철부터 깎아봅시다!',
        en: 'We\'ll ask whoever set this board about the missing one. First, let\'s grind down this scrap heap!',
        ja: '残りの一枚は、舞台を用意した方に直接聞きましょう。まずはこの鉄のかたまりから削りますよ！',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '강철톤 다운! 9미터 고철이 무너졌어요! 여섯 번째 배지, 그리고 여섯 번째 깃털!',
        en: 'Steelix down! Nine meters of scrap collapsed! Sixth badge — and the sixth feather!',
        ja: 'ハガネール、ダウン！9メートルの鉄のかたまりがくずれました！六つ目のバッジ、そして六枚目の羽根です！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '남색까지 여섯 색이네요. ......깃털들이 서로 끌어당겨요. 남은 조각을 부르는 것처럼요.',
        en: 'Indigo makes six. ......The feathers pull toward each other. Like they\'re calling the pieces still missing.',
        ja: 'あい色まで六色ですね。……羽根どうしが引き合ってる。残りのかけらを呼んでるみたいに。',
      }, prop: { feathers: [0, 1, 2, 3, 4, 5] } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '선물 자루에 넣어 뒀더니 자꾸 튀어나와요. 얘들도 빨리 만나고 싶은가 봐요!',
        en: 'I had them in my present sack and they keep popping out. Guess they want to meet up too!',
        ja: 'プレゼント袋に入れておいたら、何度も飛び出してくるんです。この子たちも早く会いたいんですね！',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '마지막 조각은 누가 갖고 있으려나요? 왠지 불길한 예감이 드는데요.',
        en: 'Who\'s holding the final piece, I wonder? I\'ve got a bad feeling about this.',
        ja: '最後のかけらは誰が持ってるんでしょうね？なんだか嫌な予感がするんですが。',
      } },
    { speaker: SPEAKERS.unknown, pokemonId: 417,
      text: {
        ko: '— 마지막 조각은 검은먹시티 너머에 있습니다. 거기서 여러분을 부른 분이 기다리고 계십니다. 저는 황토마을 얼음 체육관에 먼저 가 있겠습니다.',
        en: '— The last piece is beyond Blackthorn. The one who called you waits there. I\'ll go on ahead to Mahogany\'s ice gym.',
        ja: '――最後のかけらはフスベシティの先にあります。みなさんを呼んだ方が、そこでお待ちです。私は先にチョウジタウンのこおりジムへ行っています。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '이 작고 빠른 발소리, 군더더기 없는 한마디... 박세준님, 박세준님 맞으시죠?!',
        en: 'Those small, quick footsteps, that no-frills line... is that you, Sejun-nim?!',
        ja: 'この小さくて速い足音、むだのない一言……パク・セジュンさん、パク・セジュンさんですよね？！',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '......벌써 저희보다 앞서 가 계셨네요. 역시 빠르시네요. 그럼 황토마을에서 뵙죠.',
        en: '......Already ahead of us. Quick as ever. See you in Mahogany, then.',
        ja: '……もう私たちの先を行っていましたか。さすがに速いですね。では、チョウジタウンで会いましょう。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '이제 마지막 한 분이네요. 가시죠. 저희 넷이 다 모이면, 못 깰 판이 없습니다.',
        en: 'That\'s the last of us. Let\'s go. Once all four of us are together, no board is unbeatable.',
        ja: 'これで最後の一人ですね。行きましょう。俺たち四人がそろえば、勝てない勝負はありません。',
      } },
  ],
},

// ┌─ CHAPTER 7 — 황토마을 체육관 (얼음) · 박세준 합류 [사이다3] ───────────────
{
  id:             'ch7_snowpeak_twins',
  chapterNumber:  7,
  mapId:          'hard_dual_path',
  totalWaves:     30,
  heroPool:       [417, 129, 280],
  enemyTypes:     ['ice', 'ground'],
  bossWave:       30,
  bossName: { ko: '눈보라의 엄니 — 야생 메꾸리', en: "Fang of the Blizzard — Wild Piloswine",
    ja: '吹雪の牙 野生のイノムー' },
  unlockCondition: '챕터 6을 클리어하면 해금됩니다.',
  theme: { primary: '#7dd3fc', secondary: '#0284c7', bg: 'linear-gradient(135deg, #0c2948 0%, #164e63 100%)' },

  title: { ko: '파치리스, 마지막 합류', en: 'Pachirisu, the Last to Join',
    ja: 'パチリス、最後の合流' },
  subtitle: { ko: '황토마을 체육관 · 얼음 타입 폭주', en: 'Mahogany Town Gym · Ice-type Rampage',
    ja: 'チョウジジム · こおりタイプの暴走' },
  location: { ko: '황토마을 체육관 빙판 양갈래', en: 'Mahogany Town Gym Icy Fork',
    ja: 'チョウジジム 分かれた氷の床' },

  openingDialogue: [
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '오셨군요. 늦으셨습니다. 빙판이 위아래로 갈라져 있어서 서로 도울 수 없는 구조입니다.',
        en: 'You made it. You\'re late. The ice splits top and bottom. The two sides can\'t support each other.',
        ja: '来ましたね。遅かったです。氷の床が上下に分かれていて、互いに助け合えない造りです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '박세준님... 남들이 다 말려도 끝까지 데리고 다니시던 그 파치리스로 빙의하셨네요.',
        en: 'Sejun-nim... you\'re in the very Pachirisu you kept on your team no matter who told you not to.',
        ja: 'パク・セジュンさん……まわりに止められても最後まで連れ歩いていた、あのパチリスになったんですね。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '저 볼 빵빵한 것 좀 보세요. 정전기가 파직파직... 세준님 진짜 그 몸이시네요!',
        en: 'Look at those puffy cheeks. They\'re crackling with static... Sejun-nim, that\'s really the body!',
        ja: 'あのふくらんだほっぺを見てください。静電気がパチパチ……セジュンさん、本当にその体なんですね！',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '얼음 체육관이라 저는 고향 온 기분이에요! 선물도 안 녹고요!',
        en: 'An Ice gym feels like coming home to me! My presents won\'t melt, either!',
        ja: 'こおりのジムなので、ボクは故郷に帰ったみたいです！プレゼントも溶けませんし！',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '약한 포켓몬이라는 말, 저는 별로 안 좋아합니다. 오래 데리고 다녀 보면 이기는 길이 하나쯤은 보이거든요.',
        en: 'I\'ve never liked the words "weak Pokémon." Travel with one long enough and you\'ll see at least one way to win.',
        ja: '弱いポケモンという言葉、私はあまり好きではありません。長く連れ歩いていれば、勝つ道が一つくらいは見えてきますから。',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '......포대장님이 약한 포켓몬만 고집하시는 거, 늘 지켜보고 있었습니다. 종족값 194로 여기까지 오신 거, 인정합니다.',
        en: '......I always noticed how you stuck with the weak ones. Coming this far on base stat 194 — respect.',
        ja: '……隊長さんが弱いポケモンにこだわるのを、ずっと見ていました。種族値194でここまで来たこと、認めます。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......세준님한테 그 말 들으니까 좀 뭉클하네요. 근데 감동은 잠깐 접어두죠. 메꾸리가 30웨이브, 마지막에 나옵니다.',
        en: '......Hearing that from you actually gets me. But save the feels — the Piloswine comes at wave 30, the last.',
        ja: '……セジュンさんにそう言われると、ちょっとじーんときますね。でも感動はいったんしまっておきましょう。イノムーはウェーブ30、最後に出ます。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '양쪽을 끝까지 동시에 막아야 합니다. 넷이어도 빠듯한 그림이에요.',
        en: 'We hold both sides at once, to the end. Even with four, it\'s tight.',
        ja: '両側を最後まで同時に守らないといけません。四人でもぎりぎりの形です。',
      } },
    { speaker: SPEAKERS.heracross, pokemonId: 214,
      text: {
        ko: '빙판이라 자꾸 미끄러지네요! 그래도 아래쪽 앞줄은 제가 서 볼게요, 대장!',
        en: 'I keep slipping on this ice! But let me take the front of the lower lane, Captain!',
        ja: '氷の床だからすべりますね！でも下側の前列はボクが立ってみます、隊長！',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '저도 빙의하는 순간 목소리를 들었습니다. "마지막 배지 앞에서 만나자."라고요. 검은먹시티에 답이 있습니다.',
        en: 'I heard the voice too: "Meet me before the final badge." The answer\'s in Blackthorn.',
        ja: '私もこの体に入る瞬間、声を聞きました。「最後のバッジの前で会おう」と。フスベシティに答えがあります。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '드디어 다 모였네요. 이 판은 지는 그림이 안 나옵니다. 양갈래 다 사수하고 일곱 번째 배지 따러 가시죠!',
        en: 'Finally, all of us together. There\'s no losing this board. Hold both lanes — seventh badge, here we go!',
        ja: 'やっとそろいましたね。この勝負、負ける気がしません。両側とも守りきって、七つ目のバッジを取りに行きましょう！',
      } },
  ],
  crashDialogue: [
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '위쪽이 밀려요! 라인 무너집니다—!',
        en: 'The top\'s buckling! The lane\'s collapsing—!',
        ja: '上側が押されてます！くずれます――！',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '— 날따름입니다. 적 시선을 전부 제 파치리스로 끌어모으겠어요. 이 녀석이 제일 잘하는 기술입니다.',
        en: '— Follow Me. Every enemy\'s eyes drawn to my Pachirisu. It\'s what this little one does best.',
        ja: '――このゆびとまれ、です。敵の目を全部、私のパチリスに集めます。この子がいちばん得意なわざです。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '한 수에 위 라인 전체가 멈췄어요. ......세준님 실력은 여전하시네요. 손이 안 보입니다.',
        en: 'One move froze the whole top lane. ......Sejun-nim, you haven\'t lost your touch. I can\'t even see your hands.',
        ja: '一手で上側が全部止まりました。……セジュンさんの腕は相変わらずですね。手が見えません。',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '메꾸리 다운. 양쪽 다 지켰습니다. 일곱 번째 배지, 그리고 보라색 깃털입니다.',
        en: 'Piloswine down. Both sides held. Seventh badge, and a violet feather.',
        ja: 'イノムー、ダウン。両側とも守りました。七つ目のバッジ、そして紫色の羽根です。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '세준님 진짜 사기시네요... 파치리스 한 마리로 라인 하나를 통째로 잠가버리셨어요.',
        en: 'You\'re straight-up broken, Sejun-nim... locked an entire lane with one Pachirisu.',
        ja: 'セジュンさん、本当に反則ですよ……パチリス一匹で片側をまるごと止めてしまいました。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '약캐 넷이 모이니까 군단이 되었네요. 한 마리씩 놓고 보면 갸라도스 반도 안 되는 분도 계신데 말이죠.',
        en: 'Four trash mons together make an army. Even though one of us isn\'t even half a Gyarados.',
        ja: '弱いポケモンが四匹集まると軍団になりますね。一匹ずつ見れば、ギャラドスの半分もない方もいるのに。',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '우리도 있어~! 뒤에서 응원하는 것도 전력이라고!',
        en: 'We\'re here too~! Cheering from the back counts!',
        ja: 'あたしたちもいるよ～！後ろで応援するのだって戦力なんだから！',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '......그게 핵심입니다. 한 마리가 약하면 판으로 이기면 됩니다. 여러분이 이미 증명하셨잖아요.',
        en: '......That\'s the point. If one is weak, win with the whole board. You already proved it.',
        ja: '……そこが大事なんです。一匹が弱ければ、作戦で勝てばいい。みなさんがもう証明したでしょう。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '배지 일곱 개, 깃털 일곱 장. 무지개 일곱 색은 다 찼네요. 글귀의 여덟 번째 빛만 남았어요.',
        en: 'Seven badges, seven feathers. The rainbow has all its colors. Only the eighth light is left.',
        ja: 'バッジ七つ、羽根七枚。虹の七色はそろいました。残るは言葉にあった八つ目の光だけです。',
      }, prop: { badges: 7 } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '검은먹시티에 가면 저희를 부른 존재를 만나게 됩니다. ......각오해 두세요. 답이 마냥 따뜻하진 않을 수도 있습니다.',
        en: 'At Blackthorn we meet the one who called us. ......Brace yourselves. The answer may not be all warmth.',
        ja: 'フスベシティに行けば、私たちを呼んだ存在に会えます。……覚悟しておいてください。答えはただ温かいだけではないかもしれません。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '드디어 빈칸을 채우게 되네요. 마지막 검은먹시티 드래곤 체육관으로 갑시다.',
        en: 'Time to fill the blank at last. Final stop — Blackthorn\'s dragon gym.',
        ja: 'やっと空欄が埋まりますね。最後のフスベシティ、ドラゴンのジムへ行きましょう。',
      } },
  ],
},

// ┌─ CHAPTER 8 — 검은먹시티 체육관 (드래곤) · 클라이맥스 + 칠색조 회수 ─────────
{
  id:             'ch8_masters_sanctum',
  chapterNumber:  8,
  mapId:          'extreme_central',
  totalWaves:     30,
  heroPool:       [443, 661, 574],
  enemyTypes:     ['dragon', 'water'],
  bossWave:       30,
  bossName: { ko: '심해의 용 — 야생 킹드라', en: "Dragon of the Deep — Wild Kingdra",
    ja: '深海の竜 野生のキングドラ' },
  unlockCondition: '챕터 7을 클리어하면 해금됩니다.',
  theme: { primary: '#f59e0b', secondary: '#92400e', bg: 'linear-gradient(135deg, #1c0a00 0%, #431407 50%, #0f0720 100%)' },

  title: { ko: '마지막 배지, 그리고 부른 자', en: 'The Last Badge, and the One Who Called',
    ja: '最後のバッジ、そして呼んだ者' },
  subtitle: { ko: '검은먹시티 체육관 · 드래곤 타입 폭주', en: 'Blackthorn City Gym · Dragon-type Rampage',
    ja: 'フスベジム · ドラゴンタイプの暴走' },
  location: { ko: '검은먹시티 체육관 중앙 제단', en: 'Blackthorn City Gym Central Altar',
    ja: 'フスベジム 中央の祭壇' },

  openingDialogue: [
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '검은먹시티. 성도 마지막 체육관. 용의 굴 입구에서 더운 김이 올라오네요.',
        en: 'Blackthorn. Johto\'s final gym. Hot steam rises from the Dragon\'s Den entrance.',
        ja: 'フスベシティ。ジョウト最後のジム。りゅうのあなの入り口から熱い湯気が上がってますね。',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '사방에서 동시에 밀려오네요. 네 방향 다 길입니다. 지금까지 중 제일 험합니다.',
        en: 'They surge in from all sides. All four directions are open. The roughest yet.',
        ja: '四方から同時に押し寄せてきます。四つの方向すべてが道です。今まででいちばん厳しい。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '그리고 우두머리가... 킹드라예요. 검은먹시티를 차지한 용의 화신입니다.',
        en: 'And the boss... is a Kingdra. The dragon incarnate that seized Blackthorn.',
        ja: 'それにボスが……キングドラです。フスベシティを占拠した竜の化身です。',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '......킹드라는 물/드래곤이라 전기 타입이 약점은 아니지만, 제 파치리스는 애초에 딜러가 아니니까 상관없습니다. 볼부비부비로 마비를 걸고, 날따름으로 적의 공격을 다 빨아들이면 그만이에요. 용성군이 떨어져도 버텨 보겠습니다.',
        en: '......Kingdra is Water/Dragon, so electric moves are not a weakness. But it doesn\'t matter, since my Pachirisu isn\'t a dealer anyway. I\'ll paralyze it with Nuzzle, and draw all attacks with Follow Me. Even if Draco Meteor falls, I\'ll hold.',
        ja: '……キングドラはみず・ドラゴンなので、でんきは弱点ではありません。でも私のパチリスはもともと攻撃役ではないので、関係ありません。ほっぺすりすりでまひさせて、このゆびとまれで攻撃を全部引き受けるだけです。りゅうせいぐんが降っても耐えてみせます。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '크으, 역시 세준님은 계산이 다르시네요! 킹드라가 반감으로 버텨도 저희 화력까지 얹으면 충분합니다! 전원 화력 보태죠!',
        en: 'Whoa, Sejun-nim really does his math! Even if Kingdra resists, our combined firepower is plenty! Everyone, let\'s back him up!',
        ja: 'くぅー、さすがセジュンさんは計算が違いますね！キングドラが半減で耐えても、私たちの火力を足せば十分です！全員、火力を出しましょう！',
      } },
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '용 사냥이라길래 얼음 챙겨 왔는데, 물이 섞였네요? 그럼 물량으로 갑니다! 프레젠트 풀장전!',
        en: 'I packed ice for dragon-hunting, but this one\'s part Water? Then I\'ll go with sheer numbers! Presents fully loaded!',
        ja: '竜退治と聞いてこおりを持ってきたのに、みずが混ざってるんですか？じゃあ数で勝負です！プレゼント、フル装填！',
      } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '나, 나도?! 한 챕터 내내 응원만 했는데... 드디어 내 사랑을 보여줄 때야!',
        en: 'M-me too?! I\'ve been cheering all this time... finally, time to show my love!',
        ja: 'あ、あたしも？！ずっと応援ばっかりだったけど……ついにあたしの愛を見せるときだ！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '사랑동이 데미지가 두 자리만 나와도 오늘 우는 겁니다, 저. ......자, 깃털 일곱 장이 떨고 있네요.',
        en: 'If Luvdisc cracks double-digit damage I\'m crying today. ......Now, the seven feathers are trembling.',
        ja: 'ラブカスのダメージが二桁でも出たら、俺、今日は泣きますからね。……さあ、七枚の羽根が震えてます。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '마지막 한 장이 이 너머에 있다고 외치는 것 같아. 전원 배치. 약캐 풀파티, 마지막 한 판이다!',
        en: 'Like they\'re screaming the last one\'s just beyond. All hands deploy. Full trash-mon party — final round!',
        ja: '最後の一枚がこの先にあるって叫んでるみたいだ。全員配置。弱いポケモンの総力戦、最後の勝負だ！',
      } },
  ],
  endingDialogue: [
    { speaker: SPEAKERS.delibird, pokemonId: 225,
      text: {
        ko: '킹드라 다운! 네 방향 전부 막았어요! 여덟 번째... 마지막 배지!',
        en: 'Kingdra down! All four directions held! The eighth... the final badge!',
        ja: 'キングドラ、ダウン！四方向すべて防ぎました！八つ目の……最後のバッジ！',
      }, prop: { badges: 8 } },
    { speaker: SPEAKERS.luvdisc, pokemonId: 370,
      text: {
        ko: '나 방금 봤어?! 내 하트가 세 자리 데미지 박았어! 사랑은 종족값으로 안 잰다니까~!',
        en: 'Did you see that?! My heart hit triple digits! Told you — love isn\'t measured in base stats~!',
        ja: 'ねえ、今の見た？！あたしのハートが三桁ダメージを出したよ！愛は種族値じゃ測れないんだってば～！',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......진짜로 넣었네요. 약속대로 좀 울컥합니다. 그보다, 깃털 일곱 장이 떠오르고 있어요!',
        en: '......You actually did. As promised, I\'m a little choked up. More importantly — the seven feathers are rising!',
        ja: '……本当に出しましたね。約束どおり、ちょっとぐっときてます。それより、七枚の羽根が浮かび上がってます！',
      }, prop: { feathers: [0, 1, 2, 3, 4, 5, 6] } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '일곱 색이 하나로 합쳐지고— 제단 위로 무지개 기둥이 솟아오르네요!',
        en: 'Seven colors fuse into one— a pillar of rainbow erupts above the altar!',
        ja: '七色がひとつになって――祭壇の上に虹の柱が立ちのぼりましたよ！',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '......잘 해냈다. 무지개의 끝까지 와줘서 고맙구나, 작은 자들이여.',
        en: '......Well done. Thank you for reaching the rainbow\'s end, little ones.',
        ja: '……よくやった。虹の果てまで来てくれたこと、礼を言うぞ、小さき者たちよ。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '칠색조... 역시 당신이었군요. 사람들을 사라지게 한 것도, 저희를 부른 것도 당신이었나요?',
        en: 'Ho-Oh... it was you after all. Did you erase the humans, and call us, both?',
        ja: 'ホウオウ……やはりあなたでしたか。人を消したのも、俺たちを呼んだのも、あなただったんですか？',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '사람을 지운 건 내가 아니다. 균형이 무너지며, 인간이 이 세계에서 미끄러진 것. 나조차 붙잡지 못했다.',
        en: 'I did not erase them. As balance broke, humans slipped from this world. Even I could not hold them.',
        ja: '人を消したのは私ではない。均衡がくずれ、人間がこの世界からすべり落ちたのだ。私でさえつなぎとめられなかった。',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '4시 14분. 그때 내 힘이 다해 깃털 일곱 장이 흩어졌고, 사람과 포켓몬을 잇던 끈도 끊어졌다.',
        en: '4:14. My strength failed, seven feathers scattered, and the bond between humans and Pokémon snapped with them.',
        ja: '4時14分。そのとき私の力が尽きて七枚の羽根が散り、人とポケモンを結ぶ糸も切れた。',
      }, prop: { clock: true } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '깃털은 저마다 가장 힘센 포켓몬에게 내려앉았다. 감당 못 할 힘이었으니 날뛸 수밖에. 그 아이들 탓이 아니다.',
        en: 'Each feather settled on the strongest Pokémon around. It was more power than they could bear, so they ran wild. They are not to blame.',
        ja: '羽根はそれぞれ、いちばん力の強いポケモンのもとに舞い降りた。受け止めきれぬ力だ、暴れるほかあるまい。あの子らのせいではない。',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '약해진 나는 폭주를 직접 멈출 수 없었다. 그래서 불렀다 — 포켓몬을 가장 사랑한 인간의 영혼을.',
        en: 'Weakened, I could not stop the rampage myself. So I called — the souls of those who loved Pokémon most.',
        ja: '弱った私には、暴走をこの手で止めることができなかった。だから呼んだのだ。ポケモンを誰よりも愛した人間の魂を。',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '그리고 각자, 가장 깊이 마음을 나눈 포켓몬의 몸에 깃들게 했다.',
        en: 'And let each of you dwell in the body of the Pokémon you shared your heart with most.',
        ja: 'そしてそれぞれを、もっとも深く心を通わせたポケモンの体に宿らせた。',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '......그래서 이 몸이었군요. 제가 파치리스인 이유, 그리고 포대장님이 귀뚤뚜기인 이유요.',
        en: '......So that\'s why these bodies. Why I\'m Pachirisu. Why Captain-nim is Kricketot.',
        ja: '……だからこの体だったんですね。私がパチリスである理由、そして隊長さんがコロボーシである理由。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '제일 약한 몸을 준 게 아니라, 제일 아끼던 몸을 준 거였군요. ......나쁘지 않네요, 그 인선.',
        en: 'It wasn\'t the weakest body — it was the one I cherished most. ......Not a bad pick, honestly.',
        ja: 'いちばん弱い体をくれたんじゃなくて、いちばん大切にしてた体をくれたってことですか。……悪くないですね、その人選。',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '너희가 일곱 깃털을 모두 거두었구나. 여덟 번째 빛은 내 것을 보태마. 멈춘 시계도 이제 다시 갈 것이다.',
        en: 'You gathered all seven feathers. For the eighth light, I add my own. The stopped clock will run again.',
        ja: 'おまえたちは七枚の羽根をすべて集めたのだな。八つ目の光には、私のものを足そう。止まった時計も、また動き出す。',
      }, prop: { feathers: [0, 1, 2, 3, 4, 5, 6, 7] } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '여덟 배지로 질서가 다시 점화되었다. 인간들도 곧 돌아올 것이다. 그리고 너희도 — 원한다면, 돌려보내 주마.',
        en: 'Eight badges have rekindled the order. The humans will soon return. And you too — if you wish, I shall send you back.',
        ja: '八つのバッジで秩序に再び火がともった。人間たちもじきに戻る。そしておまえたちも、望むなら帰してやろう。',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '"원한다면"이라니. ......굳이 그렇게 말씀하신다는 건, 선택은 저희 몫이라는 거군요.',
        en: '"If you wish," huh. ......Phrasing it that way means the choice is ours.',
        ja: '「望むなら」ですか。……わざわざそう言うのは、選ぶのは私たちだということですね。',
      } },
    { speaker: SPEAKERS.etusha, pokemonId: 224,
      text: {
        ko: '솔직히 저 이 대포무노 몸이 좀 마음에 들었는데 말이죠. 먹물 쏘는 게 진짜 재밌거든요.',
        en: 'Honestly, I kinda love this Octillery body. Spraying ink is way too much fun.',
        ja: '正直に言うと私、このオクタンの体がちょっと気に入ってたんですよね。スミを吐くのが本当に楽しくて。',
      } },
    { speaker: SPEAKERS.sejun, pokemonId: 417,
      text: {
        ko: '......저도요. 파치리스로 한 판 더 해보고 싶긴 하네요.',
        en: '......Same. I wouldn\'t mind one more run as Pachirisu.',
        ja: '……私もです。パチリスでもう一勝負してみたい気はしますね。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '다 모였고, 약캐로 체육관을 여덟 개나 되찾았고, 아직 못 가 본 길도 한참 남았네요.',
        en: 'We\'re all here, we took back eight gyms with trash mons, and there\'s plenty of road left to see.',
        ja: 'みんなそろって、弱いポケモンでジムを八つも取り戻して、まだ行ったことのない道もたくさん残ってる。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......이거 그냥, 제 인생 최고의 모험 아닌가요?',
        en: '......Isn\'t this just the best adventure of my life?',
        ja: '……これ、俺の人生でいちばんの冒険じゃないですか？',
      } },
    { speaker: SPEAKERS.hoOh, pokemonId: 250,
      text: {
        ko: '......후훗. 그 대답, 마음에 든다. 문은 늘 열어 두마. 떠나고 싶거든, 무지개를 부르거라.',
        en: '......Heh. I like that answer. The door stays open. When you wish to leave, call the rainbow.',
        ja: '……ふふ。その答え、気に入った。扉はいつでも開けておこう。旅立ちたくなったら、虹を呼ぶがよい。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '자, 다음 길로 가시죠. 사람들이 돌아올 때까지, 성도는 약캐 포대장과 동료들이 지키겠습니다.',
        en: 'Alright, onward. Until the people return, the trash-mon Captain and friends will keep Johto safe.',
        ja: 'さあ、次の道へ行きましょう。人が戻ってくるまで、ジョウトは弱いポケモンの隊長と仲間たちが守ります。',
      } },
    { speaker: SPEAKERS.yunganom, pokemonId: 401,
      text: {
        ko: '......성도행 막차는~ 떠나갔네~ ♪ ...눈파티님, 방금 같이 따라부르셨죠?',
        en: '......The last train to Johto\'s~ gone~ ♪ ...Nunparty-nim, you just sang along, didn\'t you.',
        ja: '……ジョウト行きの終電は～ 行っちまった～ ♪ ……ヌンパティさん、今いっしょに歌ってましたよね？',
      } },
    { speaker: SPEAKERS.nunparty, pokemonId: 677,
      text: {
        ko: '......귀가 간지러워서 흔든 겁니다.',
        en: '......My ears itched. That\'s all.',
        ja: '……耳がかゆくて振っただけです。',
      } },
  ],
},

]; // AEGIS_STORY_CHAPTERS 끝

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 헬퍼 함수 — 수정 금지
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export const getChapterById = (id: string) =>
  AEGIS_STORY_CHAPTERS.find((c) => c.id === id);

export const getChapterByMapId = (mapId: string) =>
  AEGIS_STORY_CHAPTERS.find((c) => c.mapId === mapId);
