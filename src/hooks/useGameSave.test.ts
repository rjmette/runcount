import { describe, it, expect, vi, beforeEach } from 'vitest';

import { deviceGames, retryPending, syncStatus } from '../backend/gameWrites';
import { GameConflictError } from '../lib/awsApiClient';
import { createMockGameData, createMockPlayer } from '../testing/factories';
import { activeKey, gameKey, storageScope } from '../utils/gameStorage';
import { writeValidated } from '../utils/storage';

import { persistGameHelper } from './useGameSave';

import type { GameBackend } from '../backend/types';
import type { GameData } from '../types/game';

describe('persistGameHelper', () => {
  const players = [createMockPlayer({ id: 0, name: 'A' })];
  const actions: any[] = [];
  const gameId = 'game-123';

  let saveGameState: any;
  let clearGameState: any;
  let backend: any;
  let saveGameSpy: any;

  beforeEach(() => {
    localStorage.clear();
    saveGameState = vi.fn();
    clearGameState = vi.fn();
    saveGameSpy = vi.fn(async () => undefined);
    backend = {
      saveGame: saveGameSpy,
    };
    vi.spyOn(window.localStorage.__proto__, 'setItem');
    (window.localStorage.setItem as any).mockClear();
  });

  it('keeps a stale tab draft separate from a newer finish, including on retry', async () => {
    const user = { id: 'two-tabs' };
    const first: { current: GameData | null } = { current: null };
    const options = {
      user,
      backend,
      gameId,
      players,
      actions,
      saveGameState,
      clearGameState,
      completed: false,
      winner_id: null,
    };
    await persistGameHelper({ ...options, saveHead: first });
    const stale = { current: first.current };
    await persistGameHelper({
      ...options,
      saveHead: first,
      completed: true,
      winner_id: 0,
    });
    await persistGameHelper({ ...options, saveHead: stale });
    await persistGameHelper({
      ...options,
      saveHead: stale,
      players: [{ ...players[0], score: 7 }],
    });
    await retryPending(backend, user);
    expect(saveGameSpy).toHaveBeenCalledTimes(2);
    expect(saveGameSpy.mock.calls[1][0].previousRevision).toBe(
      saveGameSpy.mock.calls[0][0].revision,
    );
    expect(saveGameState).toHaveBeenCalledTimes(1);
    expect(clearGameState).toHaveBeenCalledTimes(1);
    expect(deviceGames(user)).toHaveLength(2);
    expect(deviceGames(user).find((g) => g.id === gameId)).toMatchObject({
      completed: true,
      winner_id: 0,
    });
    expect(deviceGames(user).find((g) => g.conflictOf === gameId)?.players[0].score).toBe(
      7,
    );
  });
  it('leaves another tab’s active match intact through scoring and completion', async () => {
    const user = { id: 'player' };
    const options = {
      user,
      backend,
      gameId,
      players,
      actions,
      saveGameState,
      clearGameState,
      saveHead: { current: null },
      winner_id: null,
    };
    writeValidated(
      activeKey(user),
      createMockGameData({ id: 'different', owner_id: user.id }),
    );
    await persistGameHelper({ ...options, completed: false });
    await persistGameHelper({ ...options, completed: true });
    expect(saveGameSpy).toHaveBeenCalledTimes(2);
    expect(saveGameState).not.toHaveBeenCalled();
    expect(clearGameState).not.toHaveBeenCalled();
  });
  it('replays the uncertain turn then collapses offline turns after restart', async () => {
    const user = { id: 'offline' };
    const options = {
      user,
      backend,
      gameId,
      players,
      actions,
      saveGameState,
      clearGameState,
      saveHead: { current: null },
      winner_id: null,
    };
    await persistGameHelper({ ...options, completed: false });
    saveGameSpy.mockRejectedValue(new Error('offline'));
    for (const score of [1, 2, 3]) {
      await persistGameHelper({
        ...options,
        players: [{ ...players[0], score }],
        completed: score === 3,
      });
    }
    const uncertain = saveGameSpy.mock.calls[1][0];
    saveGameSpy.mockReset().mockResolvedValue(undefined);
    await retryPending(backend, user);
    expect(saveGameSpy.mock.calls[0][0]).toEqual(uncertain);
    expect(saveGameSpy.mock.calls[1][0]).toMatchObject({
      previousRevision: uncertain.revision,
      completed: true,
      players: [{ score: 3 }],
    });
    await retryPending(backend, user);
    expect(saveGameSpy).toHaveBeenCalledTimes(2);
  });
  it('saves to localStorage and context but not backend when user is null', async () => {
    await persistGameHelper({
      backend,
      user: null,
      saveGameState,
      clearGameState,
      matchStartTime: '2025-08-17T00:00:00.000Z',
      matchEndTime: undefined,
      gameId,
      players,
      actions,
      breakingPlayerId: 1,
      completed: false,
      winner_id: null,
    });

    expect(saveGameState).toHaveBeenCalledTimes(1);
    expect(saveGameState).toHaveBeenCalledWith(
      expect.objectContaining({ breakingPlayerId: 1 }),
    );
    expect(clearGameState).not.toHaveBeenCalled();
    expect(window.localStorage.setItem).toHaveBeenCalledWith(
      `guest:runcount_game_${gameId}`,
      expect.stringContaining('"breakingPlayerId":1'),
    );
    expect(saveGameSpy).not.toHaveBeenCalled();
  });

  it('saves to cloud backend when user is present', async () => {
    const user = { id: 'user-42' };

    await persistGameHelper({
      backend,
      user,
      saveGameState,
      clearGameState,
      matchStartTime: '2025-08-17T00:00:00.000Z',
      matchEndTime: '2025-08-17T01:00:00.000Z',
      gameId,
      players,
      actions,
      breakingPlayerId: 1,
      completed: false,
      winner_id: 0,
    });

    expect(saveGameState).toHaveBeenCalledTimes(1);
    expect(saveGameSpy).toHaveBeenCalledTimes(1);
    const payload = saveGameSpy.mock.calls[0][0];
    expect(payload).toMatchObject({
      id: gameId,
      players,
      actions,
      breakingPlayerId: 1,
      completed: false,
      winner_id: 0,
      deleted: false,
      startTime: '2025-08-17T00:00:00.000Z',
      endTime: '2025-08-17T01:00:00.000Z',
    });
    expect(saveGameSpy.mock.calls[0][1]).toBe(user);
    expect(typeof payload.date).toBe('string');
  });

  it('clears context when completed=true and still persists', async () => {
    const user = { id: 'user-42' };

    await persistGameHelper({
      backend,
      user,
      saveGameState,
      clearGameState,
      matchStartTime: undefined,
      matchEndTime: undefined,
      gameId,
      players,
      actions,
      completed: true,
      winner_id: null,
    });

    expect(clearGameState).toHaveBeenCalledTimes(1);
    expect(saveGameState).not.toHaveBeenCalled();
    expect(window.localStorage.setItem).toHaveBeenCalled();
    expect(saveGameSpy).toHaveBeenCalled();
  });
});

describe('scoring with full device storage', () => {
  const user = { id: 'quota' };
  const gameId = 'quota-game';
  const history = gameKey(user, gameId);
  const receipt = storageScope(user) + 'revision:' + gameId;
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    localStorage.clear();
    const saveHead = { current: null as GameData | null };
    const saveGame = vi.fn().mockResolvedValue(undefined);
    const save = (score: number) =>
      persistGameHelper({
        user,
        gameId,
        saveHead,
        backend: { saveGame } as unknown as GameBackend,
        players: [createMockPlayer({ score })],
        actions: [],
        completed: false,
        winner_id: null,
        saveGameState: (game) => writeValidated(activeKey(user), game),
        clearGameState: vi.fn(),
      });
    const original = localStorage.setItem.bind(localStorage);
    const fail = (blocked: (key: string) => boolean) => {
      vi.spyOn(localStorage, 'setItem').mockImplementation(function (
        this: Storage,
        key,
        value,
      ) {
        if (blocked(key)) throw new DOMException('full', 'QuotaExceededError');
        original(key, value);
      });
    };
    return { save, saveHead, saveGame, fail };
  }

  it.each(['history', 'all'])(
    'chains rapid conditional saves when %s writes fail and resumes persistence',
    async (mode) => {
      const { save, saveGame, fail } = setup();
      await save(1);
      fail((key) => mode === 'all' || key === history);
      await Promise.all([save(2), save(3)]);
      expect(deviceGames(user)[0].players[0].score).toBe(1);
      vi.restoreAllMocks();
      await save(4);
      const writes = saveGame.mock.calls.map(([game]) => game);
      expect(writes.map((game) => game.players[0].score)).toEqual([1, 2, 3, 4]);
      expect(writes.slice(1).map((game) => game.previousRevision)).toEqual(
        writes.slice(0, -1).map((game) => game.revision),
      );
      expect(deviceGames(user)).toHaveLength(1);
      expect(deviceGames(user)[0].revision).toBe(writes[3].revision);
      expect(JSON.parse(localStorage.getItem(activeKey(user))!).data.revision).toBe(
        writes[3].revision,
      );
      await retryPending({ saveGame } as unknown as GameBackend, user);
      expect(saveGame).toHaveBeenCalledTimes(4);
    },
  );

  it.each([false, true])(
    'recovers unjournaled offline turns after losing a receipt and restarting (competing edit: %s)',
    async (competing) => {
      const { save, saveGame, fail } = setup();
      await save(1);
      fail((key) => key === receipt);
      await save(2);
      const parent = saveGame.mock.calls[1][0];
      expect(JSON.parse(localStorage.getItem(receipt + ':sending')!).data).toEqual(
        parent,
      );
      vi.restoreAllMocks();
      fail((key) => key.endsWith(':sending'));
      saveGame.mockRejectedValue(new Error('offline'));
      await save(3);
      await save(4);
      vi.restoreAllMocks();

      // Discard the session and reconnect map, keeping only device storage.
      vi.resetModules();
      const restarted = await import('../backend/gameWrites');
      const client = await import('../lib/awsApiClient');
      let cloud = competing ? 'another-tab' : parent.revision;
      const upload = vi.fn(async (game: GameData) => {
        if (game.revision === cloud) return;
        if (game.previousRevision !== cloud)
          throw new client.GameConflictError('changed');
        cloud = game.revision;
      });
      const backend = { saveGame: upload } as unknown as GameBackend;
      await restarted.retryPending(backend, user);
      expect(upload.mock.calls[0][0]).toEqual(parent);
      const [latest] = restarted.deviceGames(user);
      expect(latest.players[0].score).toBe(4);
      if (competing) {
        expect(cloud).toBe('another-tab');
        expect(restarted.syncStatus(user)).toMatchObject({ count: 1, conflict: true });
        expect(localStorage.getItem(receipt + ':sending')).not.toBeNull();
      } else {
        expect(upload.mock.calls[1][0].previousRevision).toBe(parent.revision);
        expect(cloud).toBe(latest.revision);
        expect(localStorage.getItem(receipt + ':sending')).toBeNull();
        expect(await restarted.retryPending(backend, user)).toEqual([]);
      }
    },
  );

  it('does not retry superseded history or reject the active revision on resume', async () => {
    const { save, saveHead, saveGame, fail } = setup();
    await save(1);
    fail((key) => key === history);
    await save(2);
    vi.restoreAllMocks();
    const backend = { saveGame } as unknown as GameBackend;
    expect(await retryPending(backend, user)).toEqual([]);
    saveHead.current = JSON.parse(localStorage.getItem(activeKey(user))!).data;
    await save(3);
    expect(saveGame).toHaveBeenCalledTimes(3);
    expect(saveGame.mock.calls[2][0].previousRevision).toBe(
      saveGame.mock.calls[1][0].revision,
    );
  });

  it.each(['history', 'receipt'])(
    'still isolates a competing %s after quota failure',
    async (source) => {
      const { save, saveGame, saveHead, fail } = setup();
      await save(1);
      fail(() => true);
      await save(2);
      vi.restoreAllMocks();
      if (source === 'history')
        writeValidated(history, { ...saveHead.current, revision: 'other' });
      else localStorage.setItem(receipt, 'other');
      await save(3);
      expect(saveHead.current?.conflictOf).toBe(gameId);
      expect(saveGame).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['all', 'history only'])(
    'replays an accepted timeout on reconnect when storage recovers first (%s)',
    async (recovered) => {
      const { save, saveGame, fail } = setup();
      let cloud: string | undefined;
      let online = true;
      saveGame.mockImplementation(async (game: GameData) => {
        if (!online) throw new Error('offline');
        if (game.revision === cloud) return;
        if (game.previousRevision !== cloud) throw new GameConflictError('changed');
        cloud = game.revision;
        if (game.players[0].score === 2) {
          online = false;
          throw new Error('response lost');
        }
      });
      await save(1);
      fail(() => true);
      await save(2);
      vi.restoreAllMocks();
      if (recovered === 'history only') fail((key) => key.endsWith(':sending'));
      await save(3);
      vi.restoreAllMocks();
      const uncertain = saveGame.mock.calls[1][0];
      if (recovered === 'all')
        expect(
          JSON.parse(localStorage.getItem(receipt + ':sending') ?? 'null')?.data,
        ).toEqual(uncertain);
      online = true;
      const backend = { saveGame } as unknown as GameBackend;
      await retryPending(backend, user);
      expect(cloud).toBe(deviceGames(user)[0].revision);
      expect(syncStatus(user).count).toBe(0);
      expect(await retryPending(backend, user)).toEqual([]);
      expect(saveGame.mock.calls[3][0]).toEqual(uncertain);
      expect(saveGame.mock.calls[4][0].previousRevision).toBe(uncertain.revision);
      await save(4);
      expect(saveGame).toHaveBeenCalledTimes(6);
      expect(saveGame.mock.calls[5][0].previousRevision).toBe(
        saveGame.mock.calls[4][0].revision,
      );
    },
  );

  it.each([false, true])(
    'resumes without a superseded marker and protects competing history (%s)',
    async (competing) => {
      const { save, saveGame, saveHead, fail } = setup();
      await save(1);
      fail(
        (key) =>
          key === history || key.endsWith(':superseded') || key.endsWith(':sending'),
      );
      await save(2);
      await save(3);
      vi.restoreAllMocks();
      saveHead.current = JSON.parse(localStorage.getItem(activeKey(user))!).data;
      if (competing) writeValidated(history, { ...saveHead.current, revision: 'other' });
      expect(syncStatus(user).count).toBe(competing ? 1 : 0);
      if (!competing)
        expect(await retryPending({ saveGame } as unknown as GameBackend, user)).toEqual(
          [],
        );
      await save(4);
      if (competing) {
        expect(saveHead.current?.conflictOf).toBe(gameId);
        expect(saveGame).toHaveBeenCalledTimes(3);
      } else {
        expect(saveHead.current?.conflictOf).toBeUndefined();
        expect(saveGame).toHaveBeenCalledTimes(4);
        expect(saveGame.mock.calls[3][0].previousRevision).toBe(
          saveGame.mock.calls[2][0].revision,
        );
      }
    },
  );

  it('replays a timeout exactly when the request could only be retained in memory', async () => {
    const { save, saveGame, fail } = setup();
    await save(1);
    fail(() => true);
    saveGame.mockRejectedValueOnce(new Error('timeout'));
    await save(2);
    await save(3);
    const writes = saveGame.mock.calls.map(([game]) => game);
    expect(writes[2]).toEqual(writes[1]);
    expect(writes[3].previousRevision).toBe(writes[1].revision);
  });
});
