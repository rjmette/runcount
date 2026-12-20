import { GameConflictError } from '../lib/awsApiClient';
import { createMockGameData } from '../testing/factories';
import { activeKey, importCandidates, gameKey, storageScope } from '../utils/gameStorage';
import { isValidGameData } from '../utils/gameValidation';
import { safeSet, readValidated, writeValidated } from '../utils/storage';

import {
  importDeviceGames,
  syncStatus,
  saveSnapshot,
  deleteSnapshot,
  lastSynced,
  retryPending,
} from './gameWrites';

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

describe('recovering guest games into an account', () => {
  const source = createMockGameData({ revision: 'guest', previousRevision: 'foreign' });
  beforeEach(() => writeValidated(activeKey(null), source));
  it.each([undefined, 'cloud'])(
    'reuses identical content with revision %s',
    async (revision) => {
      const backend = {
        listGames: vi
          .fn()
          .mockResolvedValue([{ ...source, owner_id: user.id, revision, endTime: null }]),
        saveGame: vi.fn(),
      } as unknown as GameBackend;
      await importDeviceGames(backend, user);
      expect(backend.saveGame).not.toHaveBeenCalled();
      expect(readValidated(activeKey(user), isValidGameData, null)?.id).toBe(source.id);
      expect(lastSynced(user, source.id)).toBe(revision ?? null);
      expect(syncStatus(user).count).toBe(0);
    },
  );
  it('forks divergent legacy rows once and retries under the new ID', async () => {
    const saveGame = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const backend = {
      listGames: vi
        .fn()
        .mockResolvedValue([{ ...source, revision: undefined, completed: true }]),
      saveGame,
    } as unknown as GameBackend;
    await expect(importDeviceGames(backend, user)).rejects.toThrow('offline');
    const active = readValidated(activeKey(user), isValidGameData, null)!;
    expect(active.id).not.toBe(source.id);
    expect(active.revision).not.toBe(source.revision);
    expect(active.previousRevision).toBeUndefined();
    expect(readValidated(gameKey(user, active.id), isValidGameData, null)).toEqual(
      active,
    );
    expect(readValidated(activeKey(null), isValidGameData, null)).toEqual(source);
    expect(importCandidates(user)).toHaveLength(0);
    await retryPending(backend, user);
    expect(saveGame.mock.calls.map(([game]) => game.id)).toEqual([active.id, active.id]);
    expect(syncStatus(user).count).toBe(0);
  });
  it('recovers an import when a tombstone rejects the first upload after an offline retry', async () => {
    const saveGame = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new GameConflictError('deleted'))
      .mockResolvedValue(undefined);
    const backend = {
      listGames: vi.fn().mockResolvedValue([]),
      saveGame,
    } as unknown as GameBackend;
    await expect(importDeviceGames(backend, user)).rejects.toThrow('offline');
    await retryPending(backend, user);
    const active = readValidated(activeKey(user), isValidGameData, null)!;
    expect(active.id).not.toBe(source.id);
    expect(saveGame.mock.calls.map(([g]) => g.id)).toEqual([
      source.id,
      source.id,
      active.id,
    ]);
    expect(importCandidates(user)).toHaveLength(0);
    expect(syncStatus(user).count).toBe(0);
  });
  it('does not assume a missing cloud row when lookup fails', async () => {
    const backend = {
      listGames: vi.fn().mockRejectedValue(new Error('offline')),
    } as unknown as GameBackend;
    await expect(importDeviceGames(backend, user)).rejects.toThrow('offline');
    expect(importCandidates(user)).toHaveLength(1);
  });
});

it('does not roll back a newer acknowledgement or erase another tab’s pending upload', async () => {
  const game = createMockGameData({ revision: 'slow' });
  const key = storageScope(user) + 'revision:' + game.id;
  const newer = { ...game, revision: 'newer', previousRevision: 'finished' };
  const saveGame = vi.fn(async () => {
    safeSet(key, 'finished');
    writeValidated(key + ':sending', newer);
  });
  await saveSnapshot({ saveGame } as unknown as GameBackend, user, game);
  expect(lastSynced(user, game.id)).toBe('finished');
  expect(readValidated(key + ':sending', isValidGameData, null)).toEqual(newer);
});
it('discards device-only drafts without creating cloud tombstones', async () => {
  const draft = createMockGameData({ conflictOf: 'original', owner_id: user.id });
  writeValidated(gameKey(user, draft.id), draft);
  const deleteGame = vi.fn();
  await deleteSnapshot({ deleteGame } as unknown as GameBackend, user, draft.id);
  expect(deleteGame).not.toHaveBeenCalled();
  expect(readValidated(gameKey(user, draft.id), isValidGameData, null)).toBeNull();
});

describe('pending saves from before ancestry tracking', () => {
  const game = createMockGameData({
    owner_id: user.id,
    revision: 'latest',
    actions: [1, 2].map((value) => ({
      type: 'score' as const,
      value,
      playerId: 0,
      timestamp: new Date(),
    })),
  });
  const key = storageScope(user) + 'revision:' + game.id;
  beforeEach(() => {
    writeValidated(gameKey(user, game.id), game);
    writeValidated(activeKey(user), game);
  });

  it('keeps the original retryable when storing the recovery copy fails', async () => {
    safeSet(key, 'unknown');
    const saveGame = vi.fn();
    const backend = { saveGame } as unknown as GameBackend;
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      expect(await retryPending(backend, user)).toMatchObject([{ status: 'rejected' }]);
      expect(saveGame).not.toHaveBeenCalled();
      for (const slot of [gameKey(user, game.id), activeKey(user)])
        expect(readValidated(slot, isValidGameData, null)?.revision).toBe(game.revision);
    } finally {
      vi.restoreAllMocks();
    }
    await retryPending(backend, user);
    expect(saveGame).toHaveBeenCalledTimes(1);
    expect(syncStatus(user).count).toBe(0);
  });

  it('does not fork a modern root or move an edit made during recovery', async () => {
    const newer = { ...game, revision: 'new', ancestors: [] };
    const saveGame = vi.fn(async () => {
      writeValidated(gameKey(user, game.id), newer);
      throw new GameConflictError('changed');
    });
    const backend = { saveGame } as unknown as GameBackend;
    await retryPending(backend, user);
    await retryPending(backend, user);
    expect(saveGame).toHaveBeenCalledTimes(1);
    expect(readValidated(gameKey(user, game.id), isValidGameData, null)?.revision).toBe(
      'new',
    );
    expect(syncStatus(user)).toMatchObject({ count: 1, conflict: true });
  });

  it('replays the exact interrupted request if it is the pending revision', async () => {
    safeSet(key, 'base');
    writeValidated(key + ':sending', { ...game, previousRevision: 'base' });
    const saveGame = vi.fn();
    const backend = { saveGame } as unknown as GameBackend;
    await retryPending(backend, user);
    await retryPending(backend, user);
    expect(saveGame).toHaveBeenCalledTimes(1);
    expect(saveGame.mock.calls[0][0]).toMatchObject({
      id: game.id,
      revision: game.revision,
      previousRevision: 'base',
    });
    expect(syncStatus(user).count).toBe(0);
  });

  it.each(['receipt', 'interrupted', 'cloud conflict'])(
    'preserves both scores under one retryable ID with an unverifiable %s',
    async (reason) => {
      const saveGame = vi.fn();
      if (reason === 'receipt') safeSet(key, 'other');
      if (reason === 'interrupted')
        writeValidated(key + ':sending', { ...game, revision: 'earlier', actions: [] });
      if (reason === 'cloud conflict')
        saveGame.mockRejectedValueOnce(new GameConflictError('changed'));
      saveGame.mockRejectedValueOnce(new Error('offline'));
      const backend = { saveGame } as unknown as GameBackend;
      await retryPending(backend, user);
      const copy = readValidated(activeKey(user), isValidGameData, null)!;
      expect(copy.id).not.toBe(game.id);
      expect(copy.actions.map((a) => a.value)).toEqual([1, 2]);
      expect(syncStatus(user).count).toBe(1);
      await retryPending(backend, user);
      await retryPending(backend, user);
      const writes = saveGame.mock.calls.map(([payload]) => payload);
      expect(writes.map((g) => g.id)).toEqual([
        ...(reason === 'cloud conflict' ? [game.id] : []),
        copy.id,
        copy.id,
      ]);
      expect(writes.every((g) => !g.previousRevision)).toBe(true);
      expect(writes.at(-1)).toEqual(writes.at(-2));
      expect(syncStatus(user).count).toBe(0);
    },
  );
});
