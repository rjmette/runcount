import { expect, it, vi } from 'vitest';

import { retryPending, syncStatus } from '../../../backend/gameWrites';
import { persistGameHelper } from '../../../hooks/useGameSave';
import { activeKey, gameKey } from '../../../utils/gameStorage';
import { isValidGameData } from '../../../utils/gameValidation';
import { readValidated, writeValidated } from '../../../utils/storage';

import { hasPendingBreak, openingPlayers, ownsOpeningBreak } from './openingBreak';
import { replayActions } from './replayActions';

import type { GameBackend } from '../../../backend/types';
import type { GameData } from '../../../types/game';

const id = 'test-break';
const settings = {
  players: ['Alice', 'Bob'],
  playerTargetScores: { Alice: 50, Bob: 70 },
  actions: [],
};
const initial = (breakingPlayerId: number) =>
  replayActions({ ...settings, breakingPlayerId }).playerData;

it('never infers permission from empty history or a stale marker', () => {
  const legacy = {
    id,
    date: new Date(),
    completed: false,
    winner_id: null,
    players: initial(0),
    breakingPlayerId: 0,
    actions: [],
  };
  expect(hasPendingBreak(legacy, id, 0)).toBe(false);
  const opened = { ...legacy, players: openingPlayers(legacy.players, 0) };
  expect(hasPendingBreak(opened, id, 0)).toBe(true);
  expect(hasPendingBreak({ ...opened, completed: true }, id, 0)).toBe(false);
  for (const type of ['score', 'miss', 'safety', 'foul'] as const) {
    const actions = [{ type, playerId: 0, value: 0, timestamp: new Date() }];
    expect(hasPendingBreak({ ...opened, actions }, id, 0)).toBe(false);
  }
  expect(legacy.players).toEqual(initial(0));
});

it('orders an offline switch behind a delayed creation and retries the actual first shooter', async () => {
  localStorage.clear();
  const user = { id: 'synthetic' };
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saveGame = vi
    .fn<GameBackend['saveGame']>()
    .mockRejectedValue(new Error('offline'))
    .mockReturnValueOnce(pending);
  const backend = { saveGame } as unknown as GameBackend;
  const saveHead: { current: GameData | null } = { current: null };
  const options = {
    backend,
    user,
    saveHead,
    gameId: id,
    winner_id: null,
    completed: false,
    actions: [],
    saveGameState: (game: GameData) => writeValidated(activeKey(user), game),
    clearGameState: vi.fn(),
  };
  const create = persistGameHelper({
    ...options,
    breakingPlayerId: 0,
    players: openingPlayers(initial(0), 0),
  });
  const swap = persistGameHelper({
    ...options,
    breakingPlayerId: 1,
    players: openingPlayers(initial(1), 1),
  });
  const read = () => readValidated(activeKey(user), isValidGameData, null)!;
  const opening = read();
  expect(ownsOpeningBreak(opening, read(), user)).toBe(true);
  const actions = [
    {
      type: 'safety' as const,
      playerId: 1,
      value: 0,
      timestamp: new Date(),
      ballsOnTable: 15,
    },
  ];
  const players = replayActions({ ...settings, breakingPlayerId: 1, actions }).playerData;
  const shot = persistGameHelper({ ...options, breakingPlayerId: 1, players, actions });
  expect(ownsOpeningBreak(opening, read(), user)).toBeFalsy();
  expect(ownsOpeningBreak(opening, opening, user)).toBeFalsy();
  expect(hasPendingBreak(saveHead.current, id, 1)).toBe(false);
  release();
  await Promise.all([create, swap, shot]);
  expect(saveGame.mock.calls[0][0].players[0].innings).toBe(1);
  saveGame.mockReset().mockResolvedValue(undefined);
  await retryPending(backend, user);
  expect(saveGame.mock.calls.map(([game]) => game.revision)).toEqual([
    opening.revision,
    read().revision,
  ]);
  expect(saveGame.mock.calls.at(-1)![0]).toMatchObject({
    breakingPlayerId: 1,
    actions: [{ type: 'safety', playerId: 1 }],
  });
  expect(syncStatus(user).count).toBe(0);
  expect(readValidated(gameKey(user, id), isValidGameData, null)).toEqual(read());
});
