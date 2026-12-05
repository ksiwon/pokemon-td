// sim/single/botPolicies.ts
// 봇 본체는 src/ai/brain/policy.ts 로 옮겼다 — 게임의 AI 플레이어가 같은 두뇌를 쓴다(그 파일 머리말).
// 여기서는 시뮬 전용 설정(SIM_SKILL 환경변수)만 주입하고 그대로 재수출한다.
import { setDefaultSkill } from '../../src/ai/brain/policy';

setDefaultSkill(Number(process.env.SIM_SKILL ?? 1));

export * from '../../src/ai/brain/policy';
