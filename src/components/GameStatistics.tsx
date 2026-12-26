import React, { useState, useEffect } from 'react';

import { isSuperseded, pendingWrite } from '../backend/gameWrites';
import { type GameStatisticsProps, type GameData } from '../types/game';
import { gameKey } from '../utils/gameStorage';
import { isValidGameData } from '../utils/gameValidation';
import { readValidated } from '../utils/storage';

import GameSummary from './GameSummary';

/**
 * Post-game route: fetches the finished game (localStorage first, then the
 * cloud backend) and renders the
 * shared GameSummary in `post-game` context.
 */
const GameStatistics: React.FC<GameStatisticsProps> = ({
  gameId,
  backend,
  startNewGame,
  user,
}) => {
  const [gameData, setGameData] = useState<GameData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const fetchGameData = async () => {
      setLoading(true);
      setError('');
      try {
        if (!gameId) {
          setError('No game ID provided');
          return;
        }
        const readLocal = () =>
          readValidated(gameKey(user, gameId), isValidGameData, null);
        let local = readLocal();
        // Manual completion navigates immediately. If the final device write
        // failed, let its cloud request settle before checking the old cache.
        if (user && !local?.completed) {
          await pendingWrite(user, gameId)?.catch(() => undefined);
          if (cancelled) return;
          local = readLocal();
        }
        const data =
          local && (!user || !isSuperseded(user, local))
            ? local
            : await backend.getGame(gameId);
        if (!cancelled) setGameData(data);
      } catch {
        if (!cancelled) setError('Failed to load game data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchGameData();
    return () => {
      cancelled = true;
    };
  }, [gameId, backend, user]);

  if (loading) {
    return (
      <div
        className="flex items-center justify-center h-64"
        role="status"
        aria-label="Loading game statistics..."
      >
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500 dark:border-blue-400"></div>
        <span className="sr-only">Loading game statistics...</span>
      </div>
    );
  }

  if (error || !gameData) {
    return (
      <div className="bg-red-100 dark:bg-red-900 border border-red-400 dark:border-red-700 text-red-700 dark:text-red-300 px-4 py-3 rounded relative">
        <strong className="font-bold">Error!</strong>
        <span className="block sm:inline"> {error || 'Failed to load game data'}</span>
        <div className="mt-4">
          <button
            onClick={startNewGame}
            className="bg-blue-600 dark:bg-blue-700 text-white px-4 py-2 rounded hover:bg-blue-700 dark:hover:bg-blue-800"
          >
            Start New Game
          </button>
        </div>
      </div>
    );
  }

  return (
    <GameSummary game={gameData} context="post-game" onStartNewGame={startNewGame} />
  );
};

export default GameStatistics;
