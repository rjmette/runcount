import { describe, it, expect, vi, beforeEach } from 'vitest';

import { deviceGames, retryPending } from '../backend/gameWrites';
import { createMockGameData, createMockPlayer } from '../testing/factories';
import { activeKey } from '../utils/gameStorage';
import { writeValidated } from '../utils/storage';

import { persistGameHelper } from './useGameSave';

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
