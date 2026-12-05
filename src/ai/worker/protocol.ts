// src/ai/worker/protocol.ts
// 메인 스레드(AIPlayer) ↔ AI 엔진(웹 워커 또는 시뮬의 같은 프로세스) 사이의 요청·응답.
// 요청은 전부 '한 판(matchKey)' 단위다 — 판마다 엔진(SeatEngine) 하나.

import type { AIDifficulty, TowerDetail } from '../../types/multiplayer';
import type { SeatAdopt, SeatState, WaveOutcome } from '../engine/seatEngine';
import type { WirePlacement } from '../formation';

export type AIRequest =
  | { kind: 'boot'; language: string; statCache?: string | null; weightedList?: string | null; statsUrl?: string }
  | { kind: 'open'; matchKey: string; mapId: string }
  | { kind: 'addSeat'; matchKey: string; seatId: string; difficulty: AIDifficulty; adopt?: SeatAdopt }
  | { kind: 'removeSeat'; matchKey: string; seatId: string }
  | { kind: 'prepare'; matchKey: string; seatId: string; round: number }
  | { kind: 'playWave'; matchKey: string; seatId: string; round: number }
  | { kind: 'reward'; matchKey: string; seatId: string; gold: number; lives: number }
  | { kind: 'formation'; matchKey: string; seatId: string; oppTeam: TowerDetail[]; mySide: 'L' | 'R'; seed: number }
  | { kind: 'close'; matchKey: string };

export type PrepareResult = SeatState & { details: TowerDetail[] };

export interface AIResponseMap {
  boot: { ok: true };
  open: { ok: true };
  addSeat: { ok: true };
  removeSeat: { ok: true };
  prepare: PrepareResult;
  playWave: WaveOutcome;
  reward: SeatState;
  formation: WirePlacement[];
  close: { ok: true };
}

export type AIResponse<K extends AIRequest['kind']> = AIResponseMap[K];

/** 워커 메시지 봉투. */
export interface AIEnvelope { id: number; req: AIRequest }
export interface AIReply { id: number; ok: boolean; result?: unknown; error?: string }
