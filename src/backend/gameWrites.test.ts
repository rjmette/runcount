import { createMockGameData } from '../testing/factories';

import { saveSnapshot, deleteSnapshot, lastSynced } from './gameWrites';

import type { GameBackend } from './types';
const user = { id: 'one' };
beforeEach(() => localStorage.clear());
it('serializes rapid scores and undo using immutable snapshots', async () => {
  const game = createMockGameData();
  const saveGame = vi.fn().mockResolvedValue(undefined);
  const backend = { saveGame } as unknown as GameBackend;
  const first = saveSnapshot(backend, user, game);
  game.players[0].score = 9;
  const second = saveSnapshot(backend, user, game);
  game.players[0].score = 0;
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
  await saveSnapshot(backend, user, { ...game, completed: true });
  expect(saveGame.mock.calls[0][0].revision).toBe(saveGame.mock.calls[1][0].revision);
  expect(lastSynced(user, game.id)).toBe(saveGame.mock.calls[2][0].revision);
  await deleteSnapshot(backend, user, game.id);
  expect(lastSynced(user, game.id)).toBeNull();
});
