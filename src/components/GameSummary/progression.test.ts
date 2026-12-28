import { expect, test } from 'vitest';

import { replayActions } from '../GameScoring/utils/replayActions';
import { previewCorrection, reviewEntries } from '../GameScoring/utils/scoreReview';

import { progression } from './progression';

import type { GameAction, GameData } from '../../types/game';

const turn = (
  playerId: number,
  ballsOnTable: number,
  type: GameAction['type'] = 'miss',
  value = 0,
): GameAction => ({
  playerId,
  ballsOnTable,
  type,
  value,
  timestamp: '2026-12-01T00:00:00Z',
});

function match(actions: GameAction[], breakingPlayerId = 0): GameData {
  const { playerData } = replayActions({
    actions,
    breakingPlayerId,
    players: ['A', 'B'],
    playerTargetScores: { A: 50, B: 50 },
  });
  return {
    id: 'test',
    date: '2026-12-01',
    winner_id: null,
    completed: true,
    players: playerData,
    actions,
    breakingPlayerId,
  };
}

test.each([0, 1])('tracks a lead through a tie and a foul with seat %i breaking', (a) => {
  const b = 1 - a;
  const game = match(
    [turn(a, 13), turn(b, 11), turn(a, 11, 'foul', -1), turn(b, 11), turn(a, 8)],
    a,
  );
  expect(progression(game)).toMatchObject({
    changes: 2,
    points: [
      { inning: 1, leader: a, changed: false },
      { inning: 1, leader: undefined, scores: [2, 2] },
      { inning: 2, leader: b, changed: true, run: 0 },
      { inning: 2, leader: b, changed: false },
      { inning: 3, leader: a, changed: true },
    ],
  });
});

test('includes negative scores and a recorded three-foul rebreak', () => {
  const foul = turn(0, 15, 'foul', -1);
  const game = match(
    [turn(1, 15), foul, turn(1, 15), foul, turn(1, 15), { ...foul, reBreak: true }],
    1,
  );
  expect(progression(game)).toMatchObject({
    changes: 0,
    points: [{}, { scores: [-1, 0] }, {}, {}, {}, { scores: [-18, 0] }],
  });
});

test('uses corrected multi-rack runs before penalties and excludes open runs', () => {
  const rack = turn(1, 15, 'score', 14);
  const game = match([
    turn(0, 12),
    turn(1, 15, 'score', 11),
    rack,
    turn(1, 12, 'foul', -1),
    turn(0, 15, 'score', 11),
  ]);
  const corrected = previewCorrection(reviewEntries(game.players, game.actions), 0, 10);
  expect(progression(match(corrected.actions!))).toMatchObject({
    best: [5, 26],
    points: [
      { scores: [5, 0] },
      { scores: [5, 9] },
      { scores: [5, 23] },
      { scores: [5, 25], run: 26 },
      { run: 0 },
    ],
  });
});

test('rejects legacy, missing, skipped, unsupported and inconsistent entries', () => {
  const game = match([turn(0, 15)]);
  for (const actions of [
    [],
    [{ ...turn(0, 15), ballsOnTable: undefined }],
    [turn(1, 15)],
    [turn(0, 15, 'score', 2)],
    [turn(0, 15), turn(1, 15), turn(0, 15)],
    [turn(0, 14)],
  ]) {
    expect(progression({ ...game, actions })).toMatch(/unavailable/);
  }
  expect(progression({ ...game, breakingPlayerId: undefined })).toMatch(/unavailable/);
});

test('a winning rack completes the run and cannot be followed by another entry', () => {
  const rack = turn(0, 15, 'score', 14);
  const game = match([rack, rack, rack, rack]);
  expect(progression(game)).toMatchObject({ best: [56, 0] });
  expect(progression(match([...game.actions, rack]))).toMatch(/unavailable/);
});
