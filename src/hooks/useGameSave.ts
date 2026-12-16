import { v4 as uuid } from 'uuid';

import { saveSnapshot } from '../backend/gameWrites';
import { GameConflictError } from '../lib/awsApiClient';
import { gameKey } from '../utils/gameStorage';
import { writeValidated } from '../utils/storage';

import type { GameBackend } from '../backend/types';
import type { AppUser } from '../types/auth';
import type { GameAction, GameData, Player } from '../types/game';

type UseGameSaveArgs = {
  backend: GameBackend;
  user: AppUser | null;
  saveGameState: (state: GameData) => void;
  clearGameState: () => void;
  matchStartTime?: string;
  matchEndTime?: string;
  turnStartTime?: string;
};

type WinnerId = number | string | null;

export const persistGameHelper = async (options: {
  backend: GameBackend;
  user: AppUser | null;
  saveGameState: (state: GameData) => void;
  clearGameState: () => void;
  matchStartTime?: string;
  matchEndTime?: string;
  turnStartTime?: string;
  breakingPlayerId?: number;
  gameId: string;
  players: Player[];
  actions: GameAction[];
  completed: boolean;
  winner_id: WinnerId;
}) => {
  const {
    backend,
    user,
    saveGameState,
    clearGameState,
    matchStartTime,
    matchEndTime,
    turnStartTime,
    breakingPlayerId,
    gameId,
    players,
    actions,
    completed,
    winner_id: winnerId,
  } = options;

  const snapshot: GameData = {
    revision: user ? uuid() : undefined,
    deleted: false,
    owner_id: user?.id,
    id: gameId,
    date: new Date().toISOString(),
    players,
    actions,
    breakingPlayerId,
    completed,
    winner_id: winnerId,
    startTime: matchStartTime,
    endTime: matchEndTime,
    turnStartTime,
  };
  const savedLocally = writeValidated(gameKey(user, gameId), snapshot);
  if (!completed) saveGameState(snapshot);
  else if (savedLocally) clearGameState();
  window.dispatchEvent(
    new CustomEvent('runcount:local-save', { detail: { savedLocally, owner: user?.id } }),
  );
  if (!savedLocally) {
    try {
      const evt = new CustomEvent('appError', {
        detail: 'Unable to save game locally. Check storage settings.',
      });
      window.dispatchEvent(evt);
    } catch (dispatchError) {
      console.warn('Unable to dispatch local save warning', dispatchError);
    }
  }

  if (!user) return;

  try {
    await saveSnapshot(backend, user, snapshot);
    if (completed && !savedLocally) clearGameState();
  } catch (err) {
    // SaveStatus already shows pending uploads and offers a manual retry.
    if (savedLocally && !(err instanceof GameConflictError)) return;
    console.error('Error saving game to cloud backend:', err);
    try {
      const evt = new CustomEvent('appError', {
        detail:
          err instanceof GameConflictError
            ? err.message
            : 'Game could not be saved. Keep this screen open.',
      });
      window.dispatchEvent(evt);
    } catch (dispatchError) {
      console.warn('Unable to dispatch cloud save warning', dispatchError);
    }
  }
};

export const useGameSave = ({
  backend,
  user,
  saveGameState,
  clearGameState,
  matchStartTime,
  matchEndTime,
}: UseGameSaveArgs) => {
  const persistGame = async (
    gameId: string,
    players: Player[],
    actions: GameAction[],
    completed: boolean,
    winnerId: WinnerId,
    startTime?: string,
    endTime?: string,
  ) => {
    await persistGameHelper({
      backend,
      user,
      saveGameState,
      clearGameState,
      matchStartTime: startTime || matchStartTime,
      matchEndTime: endTime || matchEndTime,
      gameId,
      players,
      actions,
      completed,
      winner_id: winnerId,
    });
  };

  return { persistGame };
};

export default useGameSave;
