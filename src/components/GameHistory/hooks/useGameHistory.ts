import { useState, useEffect } from 'react';

import { deleteSnapshot, deviceGames, isPending } from '../../../backend/gameWrites';
import { useError } from '../../../context/ErrorContext';
import { type GameData } from '../../../types/game';
import { gameKey } from '../../../utils/gameStorage';
import { isValidGameData } from '../../../utils/gameValidation';
import { readValidated } from '../../../utils/storage';

import type { GameBackend } from '../../../backend/types';
import type { AppUser } from '../../../types/auth';

interface UseGameHistoryProps {
  backend: GameBackend;
  user: AppUser | null;
}

const LOCAL_GAME_PREFIX = gameKey(null);

const isLocalGameKey = (key: string) =>
  key.startsWith(LOCAL_GAME_PREFIX) && key !== LOCAL_GAME_PREFIX + 'settings';

const loadLocalGames = () => {
  const games: GameData[] = [];

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key || !isLocalGameKey(key)) continue;

    // readValidated parses, validates shape, and auto-clears corrupt entries.
    const game = readValidated(key, isValidGameData, null);
    if (game && !game.owner_id) {
      games.push(game);
    }
  }

  return games.sort(
    (left, right) => new Date(right.date).getTime() - new Date(left.date).getTime(),
  );
};

export const useGameHistory = ({ backend, user }: UseGameHistoryProps) => {
  const [games, setGames] = useState<GameData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { addError } = useError();

  useEffect(() => {
    let cancelled = false;
    setGames([]);
    setError('');
    const fetchGames = async () => {
      try {
        setLoading(true);

        let data: GameData[];
        if (user) {
          const pending = deviceGames(user).filter(
            (game) => game.conflictOf || isPending(user, game),
          );
          const remote = await backend.listGames(user);
          const combined = new Map(
            (remote ?? []).filter(Boolean).map((game) => [game.id, game]),
          );
          for (const game of pending) combined.set(game.id, game);
          data = Array.from(combined.values());
        } else data = loadLocalGames();

        // Type cast and filter out any potentially invalid data
        const validGames = (data || [])
          .filter((game) => {
            if (!game || typeof game !== 'object') {
              console.error('Invalid game object:', game);
              return false;
            }

            // Check for required fields
            if (!game.id) {
              console.error('Game missing required ID:', game);
              return false;
            }

            // Check that players array exists and is properly formed
            if (!Array.isArray(game.players) || game.players.length === 0) {
              console.error('Game has invalid or empty players array:', game.id);
              return false;
            }

            return true;
          })
          .map((game) => game as unknown as GameData);

        if (!cancelled) setGames(validGames);
      } catch (err) {
        console.error('Error in fetchGames:', err);
        if (!cancelled) {
          const cached = user ? deviceGames(user) : [];
          if (cached.length) {
            setGames(cached);
            addError('Cloud history unavailable. Showing games saved on this device.');
          } else setError('Failed to load game history');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchGames();
    return () => {
      cancelled = true;
    };
  }, [backend, user, addError]);

  const deleteGame = async (gameId: string) => {
    try {
      if (user) {
        await deleteSnapshot(backend, user, gameId);
      }
      localStorage.removeItem(gameKey(user, gameId));

      // Update local state
      setGames(games.filter((g) => g.id !== gameId));

      return true;
    } catch (err) {
      // Surface as a transient toast rather than the hook's `error` state,
      // which replaces the entire history view with a full-page error.
      console.error('Error deleting game:', err);
      addError('Failed to delete game. Please try again.');
      return false;
    }
  };

  return {
    games,
    loading,
    error,
    deleteGame,
  };
};
