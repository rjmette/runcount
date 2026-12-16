import { describe, it, expect, vi, beforeEach } from 'vitest';

import { createMockPlayer } from '../testing/factories';

import { persistGameHelper } from './useGameSave';

describe('persistGameHelper', () => {
  const players = [createMockPlayer({ id: 0, name: 'A' })];
  const actions: any[] = [];
  const gameId = 'game-123';

  let saveGameState: any;
  let clearGameState: any;
  let backend: any;
  let saveGameSpy: any;

  beforeEach(() => {
    saveGameState = vi.fn();
    clearGameState = vi.fn();
    saveGameSpy = vi.fn(async () => undefined);
    backend = {
      saveGame: saveGameSpy,
    };
    vi.spyOn(window.localStorage.__proto__, 'setItem');
    (window.localStorage.setItem as any).mockClear();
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
