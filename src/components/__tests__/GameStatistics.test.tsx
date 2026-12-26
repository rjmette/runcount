import React from 'react';

import { render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { persistGameHelper } from '../../hooks/useGameSave';
import { gameKey, storageScope } from '../../utils/gameStorage';
import { writeValidated } from '../../utils/storage';
import GameStatistics from '../GameStatistics';

import type { GameBackend } from '../../backend/types';
import type { GameData } from '../../types/game';

// Mock the shared summary body — GameStatistics is now a data-fetch wrapper
// around it.
vi.mock('../GameSummary', () => ({
  default: ({ game }: { game: GameData }) => (
    <div data-testid="game-summary-panel">
      {game.players[1].score} {game.completed ? 'final' : 'playing'}
    </div>
  ),
}));

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value.toString();
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

const mockBackend = {
  getGame: vi.fn(async () => null),
  saveGame: vi.fn(async () => undefined),
};

const mockGameData: GameData = {
  id: 'game-1',
  date: '2023-01-01T00:00:00.000Z',
  players: [
    {
      id: 0,
      name: 'Alice',
      score: 50,
      innings: 5,
      highRun: 15,
      fouls: 2,
      consecutiveFouls: 0,
      safeties: 3,
      missedShots: 1,
      targetScore: 100,
    },
    {
      id: 1,
      name: 'Bob',
      score: 75,
      innings: 6,
      highRun: 12,
      fouls: 1,
      consecutiveFouls: 0,
      safeties: 2,
      missedShots: 2,
      targetScore: 100,
    },
  ],
  winner_id: 1,
  completed: true,
  actions: [],
  startTime: '2023-01-01T00:00:00.000Z',
  endTime: '2023-01-01T01:00:00.000Z',
};

describe('GameStatistics Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBackend.getGame.mockResolvedValue(null);
    mockBackend.saveGame.mockResolvedValue(undefined);
    localStorage.clear();
  });

  test('renders loading state initially', async () => {
    render(
      <GameStatistics
        gameId="game-1"
        backend={mockBackend as any}
        startNewGame={vi.fn()}
        viewHistory={vi.fn()}
        user={null}
      />,
    );

    expect(
      screen.getByRole('status', { name: 'Loading game statistics...' }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/error/i)).toBeInTheDocument();
    });
  });

  test('shows error when no game ID provided', async () => {
    render(
      <GameStatistics
        gameId=""
        backend={mockBackend as any}
        startNewGame={vi.fn()}
        viewHistory={vi.fn()}
        user={null}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('No game ID provided')).toBeInTheDocument();
    });
  });

  test('loads game data from localStorage', async () => {
    localStorage.setItem('guest:runcount_game_game-1', JSON.stringify(mockGameData));

    render(
      <GameStatistics
        gameId="game-1"
        backend={mockBackend as any}
        startNewGame={vi.fn()}
        viewHistory={vi.fn()}
        user={null}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('game-summary-panel')).toBeInTheDocument();
    });
  });

  test.each(['history', 'history and receipt', 'all storage'])(
    'waits for the acknowledged finish when %s writes fail',
    async (failure) => {
      const user = { id: 'summary' };
      const old = {
        ...mockGameData,
        owner_id: user.id,
        revision: 'old-' + failure,
        completed: false,
        winner_id: null,
      };
      const key = gameKey(user, old.id);
      const receipt = storageScope(user) + 'revision:' + old.id;
      writeValidated(key, old);
      localStorage.setItem(receipt, old.revision);
      const original = localStorageMock.setItem.getMockImplementation()!;
      localStorageMock.setItem.mockImplementation((target, value) => {
        if (
          target === key ||
          failure === 'all storage' ||
          (failure !== 'history' && target === receipt)
        )
          throw new DOMException('full', 'QuotaExceededError');
        original(target, value);
      });
      try {
        let confirm!: () => void;
        const pending = new Promise<void>((resolve) => {
          confirm = resolve;
        });
        const saveGame = vi.fn((_game: GameData) => pending);
        const getGame = vi.fn(async () => saveGame.mock.calls[0][0]);
        const backend = { saveGame, getGame } as unknown as GameBackend;
        const saving = persistGameHelper({
          backend,
          user,
          gameId: old.id,
          saveHead: { current: old },
          players: [old.players[0], { ...old.players[1], score: 100 }],
          actions: [],
          completed: true,
          winner_id: 1,
          saveGameState: vi.fn(),
          clearGameState: vi.fn(),
        });
        render(
          <GameStatistics
            gameId={old.id}
            backend={backend}
            user={user}
            startNewGame={vi.fn()}
            viewHistory={vi.fn()}
          />,
        );
        await waitFor(() => expect(saveGame).toHaveBeenCalledTimes(1));
        expect(screen.queryByTestId('game-summary-panel')).toBeNull();
        expect(getGame).not.toHaveBeenCalled();
        confirm();
        await saving;
        expect(await screen.findByTestId('game-summary-panel')).toHaveTextContent(
          '100 final',
        );
        expect(getGame).toHaveBeenCalledWith(old.id);
        expect(JSON.parse(localStorage.getItem(key)!).data).toEqual(old);
      } finally {
        localStorageMock.setItem.mockImplementation(original);
      }
    },
  );

  test('shows error message when game data fails to load', async () => {
    // Mock localStorage to return invalid JSON
    localStorage.setItem('guest:runcount_game_game-1', 'invalid-json');

    render(
      <GameStatistics
        gameId="game-1"
        backend={mockBackend as any}
        startNewGame={vi.fn()}
        viewHistory={vi.fn()}
        user={null}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/error/i)).toBeInTheDocument();
    });
  });

  test('renders the summary when game data is loaded (with user)', async () => {
    localStorage.setItem(
      'account:user-1:runcount_game_game-1',
      JSON.stringify(mockGameData),
    );

    render(
      <GameStatistics
        gameId="game-1"
        backend={mockBackend as any}
        startNewGame={vi.fn()}
        viewHistory={vi.fn()}
        user={{ id: 'user-1' } as any}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('game-summary-panel')).toBeInTheDocument();
    });
  });
});
