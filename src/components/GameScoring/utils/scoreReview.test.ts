import { expect, test } from 'vitest';

import { replayActions } from './replayActions';
import { previewCorrection, reviewEntries } from './scoreReview';

import type { GameAction } from '../../../types/game';

const setup = {
  players: ['Alice', 'Bob'],
  playerTargetScores: { Alice: 50, Bob: 50 },
  breakingPlayerId: 0,
};
const players = replayActions({ ...setup, actions: [] }).playerData;
const miss = (playerId: number, ballsOnTable = 15): GameAction => ({
  playerId,
  type: 'miss',
  ballsOnTable,
  value: 0,
  timestamp: '2026-01-01T00:00:00Z',
});
const rack: GameAction = { ...miss(1), type: 'score', value: 11 };

test('a corrected table updates subsequent rack points, run and high run without mutating the original', () => {
  const actions = [miss(0, 12), rack];
  const result = previewCorrection(reviewEntries(players, actions), 0, 10);
  expect(result.actions).toEqual([miss(0, 10), { ...rack, value: 9 }]);
  expect(result.state).toEqual(replayActions({ ...setup, actions: result.actions! }));
  expect(result.state).toMatchObject({
    currentRun: 9,
    activePlayerIndex: 1,
    playerData: [{ score: 5 }, { score: 9, highRun: 9 }],
  });
  expect(actions[0].ballsOnTable).toBe(12);
  expect(rack.value).toBe(11);
});
test('rack changes can complete a match only on the last entry', () => {
  const target = players.map((p) => ({ ...p, targetScore: 12 }));
  const actions = [miss(0, 12), rack];
  expect(
    previewCorrection(reviewEntries(target, actions), 1, 0).state?.gameWinner?.id,
  ).toBe(1);
  expect(
    previewCorrection(reviewEntries(target, [...actions, miss(1)]), 1, 0).error,
  ).toContain('Entry 3');
});
test('preserves legacy records and refuses to infer missing table counts', () => {
  const legacy = { ...rack, ballsOnTable: undefined };
  const entries = reviewEntries(players, [miss(0, 12), legacy]);
  expect(entries[1].after.currentRun).toBe(11);
  expect(previewCorrection(entries, 0, 13).error).toContain('ambiguous');
  expect(previewCorrection(entries, 1, 0).error).toContain('no editable');
});
test('keeps break decisions and blocks changed third foul eligibility', () => {
  const foul: GameAction = { ...miss(1), type: 'foul', value: -1 };
  const opening: GameAction = { ...foul, isBreakFoul: true, breakDecision: 'accept' };
  const actions = [opening, miss(0), foul, miss(0), { ...foul, reBreak: true }];
  const entries = reviewEntries(players, actions, 1);
  expect(entries[4].after.playerNeedsReBreak).toBe(1);
  expect(previewCorrection(entries, 4, 14).error).toContain('three-foul');
  expect(
    previewCorrection(reviewEntries(players, [opening], 1), 0, 14).actions?.[0],
  ).toEqual({ ...opening, ballsOnTable: 14 });
});
