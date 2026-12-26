import { useState } from 'react';

import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';

import { retryPending, deviceGames } from '../../../../backend/gameWrites';
import { persistGameHelper } from '../../../../hooks/useGameSave';
import { createMockGameData } from '../../../../testing/factories';
import { activeKey, gameKey, storageScope } from '../../../../utils/gameStorage';
import { writeValidated } from '../../../../utils/storage';
import { useScoringSession } from '../useScoringSession';

import type { GameBackend } from '../../../../backend/types';
import type { GameAction, GameData, Player } from '../../../../types/game';

const makePlayers = (names: string[], targetScores: number[] = []): Player[] => {
  return names.map((name, i) => ({
    id: i,
    name,
    score: 0,
    innings: i === 0 ? 1 : 0,
    highRun: 0,
    fouls: 0,
    consecutiveFouls: 0,
    safeties: 0,
    missedShots: 0,
    targetScore: targetScores[i] ?? 100,
  }));
};

describe('useScoringSession', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
  });

  test('moves only the matching mounted head and continues on the recovered revision', async () => {
    const user = { id: 'account' };
    const game = createMockGameData({ owner_id: user.id, revision: 'legacy' });
    writeValidated(activeKey(user), game);
    writeValidated(gameKey(user, game.id), game);
    localStorage.setItem(storageScope(user) + 'revision:' + game.id, 'elsewhere');
    const mount = (saved: GameData) => {
      return renderHook(() => {
        const [gameId, setGameId] = useState(saved.id);
        const session = useScoringSession({
          players: ['Alice', 'Bob'],
          playerTargetScores: {},
          gameId,
          setGameId,
          breakingPlayerId: 0,
          getGameState: () => saved,
          persistGame: vi.fn(),
        });
        return { ...session, gameId };
      });
    };
    const current = mount(game);
    const stale = mount({ ...game, revision: 'older' });
    const saveGame = vi.fn();
    const backend = { saveGame } as unknown as GameBackend;
    await act(async () => {
      await retryPending(backend, user);
    });
    const [copy] = deviceGames(user);
    expect(copy.id).not.toBe(game.id);
    expect(current.result.current.gameId).toBe(copy.id);
    expect(stale.result.current.gameId).toBe(game.id);
    expect(stale.result.current.saveHead.current?.revision).toBe('older');
    const { saveHead, playerData, actions } = current.result.current;
    expect(saveHead.current).toMatchObject({ id: copy.id, revision: copy.revision });
    await persistGameHelper({
      backend,
      user,
      saveHead,
      gameId: current.result.current.gameId,
      players: [{ ...playerData[0], score: 1 }, playerData[1]],
      actions,
      completed: false,
      winner_id: null,
      saveGameState: (next) => writeValidated(activeKey(user), next),
      clearGameState: vi.fn(),
    });
    expect(saveGame.mock.calls[1][0]).toMatchObject({
      id: copy.id,
      previousRevision: copy.revision,
    });
    expect(deviceGames(user)).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(activeKey(user))!).data.players[0].score).toBe(
      1,
    );
  });

  test('initializes new game when no saved state', () => {
    const persistGame = vi.fn();
    const setGameId = vi.fn();

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: null,
        setGameId,
        breakingPlayerId: 0,
        getGameState: () => null,
        persistGame,
      }),
    );

    expect(setGameId).toHaveBeenCalledTimes(1);
    expect(result.current.currentInning).toBe(1);
    expect(result.current.activePlayerIndex).toBe(0);
    expect(result.current.playerData[0].name).toBe('Alice');
    expect(result.current.playerData[0].innings).toBe(1);
    expect(result.current.playerData[1].innings).toBe(0);
    expect(result.current.ballsOnTable).toBe(15);
    expect(result.current.currentRun).toBe(0);
    expect(result.current.matchStartTime).not.toBeNull();
    expect(result.current.matchEndTime).toBeNull();
  });

  test('continues a recovered unversioned account game under a fresh ID', () => {
    const setGameId = vi.fn();
    const saved: GameData = {
      id: 'legacy',
      owner_id: 'one',
      date: new Date(),
      players: makePlayers(['Alice', 'Bob']),
      actions: [],
      completed: false,
      winner_id: null,
    };
    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: {},
        gameId: saved.id,
        setGameId,
        breakingPlayerId: 0,
        getGameState: () => saved,
        persistGame: vi.fn(),
      }),
    );
    expect(setGameId).toHaveBeenCalledWith(expect.any(String));
    expect(setGameId).not.toHaveBeenCalledWith(saved.id);
    expect(result.current.saveHead.current).toBe(saved);
  });

  test('restores existing game state including timing and inning', () => {
    const now = new Date('2025-01-01T15:00:00Z');
    const turn = new Date(now.getTime() + 45000);
    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions: [],
      startTime: now.toISOString(),
      turnStartTime: turn.toISOString(),
      endTime: undefined,
    };

    const getGameState = () => saved;
    const setGameId = vi.fn();

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId,
        breakingPlayerId: 1,
        getGameState,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.matchStartTime).toEqual(now);
    expect(result.current.turnStartTime).toEqual(turn);
    act(() => result.current.setActivePlayerIndex(1));
    expect(result.current.turnStartTime?.getTime()).toBeGreaterThan(turn.getTime());
    expect(result.current.currentInning).toBe(1);
    expect(setGameId).not.toHaveBeenCalled(); // Should not generate new ID for existing game
  });

  test('restores active player from saved breaking player before any actions', () => {
    const now = new Date();
    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions: [],
      breakingPlayerId: 1,
      startTime: now.toISOString(),
    };

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState: () => saved,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.activePlayerIndex).toBe(1);
  });

  test('derives active player from saved innings when breaking player is missing', () => {
    const now = new Date();
    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]).map((player, index) => ({
        ...player,
        innings: index === 1 ? 1 : 0,
      })),
      winner_id: null,
      completed: false,
      actions: [],
      startTime: now.toISOString(),
    };

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState: () => saved,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.activePlayerIndex).toBe(1);
  });

  test('restores game state with actions and calculates current state correctly', () => {
    const now = new Date();
    const actions: GameAction[] = [
      {
        type: 'score',
        playerId: 0,
        value: 5,
        ballsOnTable: 10,
        timestamp: now.toISOString(),
      },
      {
        type: 'miss',
        playerId: 0,
        value: 0,
        ballsOnTable: 10,
        timestamp: now.toISOString(),
      },
      {
        type: 'score',
        playerId: 1,
        value: 3,
        ballsOnTable: 7,
        timestamp: now.toISOString(),
      },
    ];

    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions,
      startTime: now.toISOString(),
      endTime: undefined,
    };

    const getGameState = () => saved;

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.activePlayerIndex).toBe(1); // Bob is active after Alice's miss
    expect(result.current.currentInning).toBe(1);
    expect(result.current.ballsOnTable).toBe(7); // Last action set balls to 7
    expect(result.current.currentRun).toBe(3); // Bob's current run
    expect(result.current.isUndoEnabled).toBe(true); // Actions exist
  });

  test('handles re-break scenario correctly', () => {
    const now = new Date();
    const actions: GameAction[] = [
      {
        type: 'foul',
        playerId: 0,
        value: -1,
        ballsOnTable: 15,
        reBreak: true,
        timestamp: now.toISOString(),
      },
    ];

    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions,
      startTime: now.toISOString(),
      endTime: undefined,
    };

    const getGameState = () => saved;

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.playerNeedsReBreak).toBe(0); // Alice needs re-break
    expect(result.current.activePlayerIndex).toBe(0); // Alice stays active for re-break
  });

  test('advances inning when turn cycles back to first player', () => {
    const now = new Date();
    const actions: GameAction[] = [
      {
        type: 'miss',
        playerId: 0,
        value: 0,
        ballsOnTable: 15,
        timestamp: now.toISOString(),
      },
      {
        type: 'miss',
        playerId: 1,
        value: 0,
        ballsOnTable: 15,
        timestamp: now.toISOString(),
      },
    ];

    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions,
      startTime: now.toISOString(),
      endTime: undefined,
    };

    const getGameState = () => saved;

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState,
        persistGame: vi.fn(),
      }),
    );

    expect(result.current.currentInning).toBe(2); // Should advance to inning 2
    expect(result.current.activePlayerIndex).toBe(0); // Back to Alice
  });

  test('restores ballsOnTable to 15 after a three-foul re-break, not the stale pre-rack value', () => {
    const now = new Date();
    // Alice fouls three times in a row on a rack that had 8 balls left,
    // triggering a re-break (re-rack to 15) on her fourth turn action.
    const actions: GameAction[] = [
      {
        type: 'foul',
        playerId: 0,
        value: -1,
        ballsOnTable: 8,
        timestamp: now.toISOString(),
      },
      {
        type: 'foul',
        playerId: 1,
        value: 0,
        ballsOnTable: 8,
        timestamp: now.toISOString(),
      },
      {
        type: 'foul',
        playerId: 0,
        value: -1,
        ballsOnTable: 8,
        timestamp: now.toISOString(),
      },
      {
        type: 'foul',
        playerId: 1,
        value: 0,
        ballsOnTable: 8,
        timestamp: now.toISOString(),
      },
      {
        type: 'foul',
        playerId: 0,
        value: -1,
        ballsOnTable: 8,
        reBreak: true,
        timestamp: now.toISOString(),
      },
    ];

    const saved: GameData = {
      id: 'game-1',
      date: now.toISOString(),
      players: makePlayers(['Alice', 'Bob'], [75, 60]),
      winner_id: null,
      completed: false,
      actions,
      startTime: now.toISOString(),
      endTime: undefined,
    };

    const getGameState = () => saved;

    const { result } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: 'game-1',
        setGameId: vi.fn(),
        breakingPlayerId: 0,
        getGameState,
        persistGame: vi.fn(),
      }),
    );

    // The re-break re-racks the table to 15, not the stale pre-rack value (8).
    expect(result.current.ballsOnTable).toBe(15);
    expect(result.current.playerNeedsReBreak).toBe(0);
    expect(result.current.activePlayerIndex).toBe(0);
    // Alice's re-break foul applies the three-foul penalty.
    expect(result.current.playerData[0].score).toBe(-11);
  });

  test('does not initialize twice with ref guard', () => {
    const persistGame = vi.fn();
    const setGameId = vi.fn();

    const { rerender } = renderHook(() =>
      useScoringSession({
        players: ['Alice', 'Bob'],
        playerTargetScores: { Alice: 75, Bob: 60 },
        gameId: null,
        setGameId,
        breakingPlayerId: 0,
        getGameState: () => null,
        persistGame,
      }),
    );

    // Force a re-render
    rerender();

    // Should only initialize once
    expect(setGameId).toHaveBeenCalledTimes(1);
    expect(persistGame).toHaveBeenCalledTimes(1);
  });
});
