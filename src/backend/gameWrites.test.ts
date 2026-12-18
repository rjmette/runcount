import { createMockGameData } from '../testing/factories';
import { gameKey } from '../utils/gameStorage';
import { writeValidated } from '../utils/storage';

import { saveSnapshot, deleteSnapshot, lastSynced, retryPending } from './gameWrites';

import type { GameBackend } from './types';
const user = { id: 'one' };
beforeEach(() => localStorage.clear());
it('serializes rapid scores and undo using immutable snapshots', async () => {
  const game = createMockGameData();
  const saveGame = vi.fn().mockResolvedValue(undefined);
  const backend = { saveGame } as unknown as GameBackend;
  game.revision = 'first';
  const first = saveSnapshot(backend, user, game);
  game.players[0].score = 9;
  game.previousRevision = 'first';
  game.revision = 'second';
  const second = saveSnapshot(backend, user, game);
  game.players[0].score = 0;
  game.previousRevision = 'second';
  game.revision = 'third';
  await Promise.all([first, second, saveSnapshot(backend, user, game)]);
  const writes = saveGame.mock.calls.map(([payload]) => payload);
  expect(writes.map((x) => x.players[0].score)).toEqual([0, 9, 0]);
  expect(writes[1].previousRevision).toBe(writes[0].revision);
  expect(writes[2].previousRevision).toBe(writes[1].revision);
});
it('resends a timed out request with the original revision before advancing', async () => {
  const game = createMockGameData();
  const saveGame = vi
    .fn()
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValue(undefined);
  const backend = { saveGame, deleteGame: vi.fn() } as unknown as GameBackend;
  await expect(saveSnapshot(backend, user, game)).rejects.toThrow('timeout');
  await saveSnapshot(backend, user, {
    ...game,
    previousRevision: saveGame.mock.calls[0][0].revision,
    completed: true,
  });
  expect(saveGame.mock.calls[0][0].revision).toBe(saveGame.mock.calls[1][0].revision);
  expect(lastSynced(user, game.id)).toBe(saveGame.mock.calls[2][0].revision);
  await deleteSnapshot(backend, user, game.id);
  expect(lastSynced(user, game.id)).toBeNull();
});

it('retries pending saves without structuredClone and isolates synchronous copy failures', async () => {
  vi.stubGlobal('structuredClone', undefined);
  try {
    const game = createMockGameData({ owner_id: user.id, revision: 'pending' });
    writeValidated(gameKey(user, game.id), game);
    const saveGame = vi.fn().mockResolvedValue(undefined);
    const backend = { saveGame } as unknown as GameBackend;
    const broken = {
      ...game,
      toJSON() {
        throw new Error('copy failed');
      },
    };
    await expect(saveSnapshot(backend, user, broken)).rejects.toThrow('copy failed');
    await expect(retryPending(backend, user)).resolves.toMatchObject([
      { status: 'fulfilled' },
    ]);
    expect(lastSynced(user, game.id)).toBe('pending');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('never borrows an unrelated acknowledged revision', async () => {
  const saveGame = vi.fn().mockResolvedValue(undefined);
  const backend = { saveGame } as unknown as GameBackend;
  const game = createMockGameData({ revision: 'final', completed: true });
  await saveSnapshot(backend, user, game);
  await expect(
    saveSnapshot(backend, user, {
      ...game,
      completed: false,
      revision: 'stale',
      previousRevision: 'old',
    }),
  ).rejects.toThrow('changed');
  expect(saveGame).toHaveBeenCalledTimes(1);
  expect(lastSynced(user, game.id)).toBe('final');
});
