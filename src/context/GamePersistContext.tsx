import React, { createContext, useContext, useState } from 'react';

import { type GameData, type GameSettings } from '../types/game';
import { storageScope } from '../utils/gameStorage';
import {
  isValidGameData,
  isValidGameSettings,
  migrateGameData,
} from '../utils/gameValidation';
import { readValidated, safeRemove, writeValidated } from '../utils/storage';

interface GamePersistContextType {
  saveGameState: (gameData: GameData) => void;
  getGameState: () => GameData | null;
  clearGameState: () => void;
  saveGameSettings: (settings: GameSettings) => void;
  getGameSettings: () => GameSettings | null;
  hasActiveGame: boolean;
}

const GamePersistContext = createContext<GamePersistContextType | undefined>(undefined);

export const ACTIVE_GAME_STORAGE_KEY = 'runcount_active_game';
export const GAME_SETTINGS_STORAGE_KEY = 'runcount_game_settings';

export const GamePersistProvider: React.FC<{
  children: React.ReactNode;
  scope?: string;
}> = ({ children, scope = storageScope() }) => {
  const activeKey = scope + ACTIVE_GAME_STORAGE_KEY;
  const settingsKey = scope + GAME_SETTINGS_STORAGE_KEY;
  const readActiveGame = (repair = false) => {
    const active = readValidated(activeKey, isValidGameData, null, migrateGameData);
    // History is written first. An interruption can leave the active slot
    // pointing at the opening inning after a shot (even one later undone).
    if (!active?.players.some((player) => player.pendingOpeningBreak === true))
      return active;
    const history = readValidated(
      scope + 'runcount_game_' + active.id,
      isValidGameData,
      null,
    );
    if (
      history &&
      history.id === active.id &&
      history.owner_id === active.owner_id &&
      !history.deleted &&
      !history.conflictOf &&
      (!history.players.some((player) => player.pendingOpeningBreak === true) ||
        (active.revision && history.ancestors?.includes(active.revision)) ||
        (!active.revision && new Date(history.date) > new Date(active.date)))
    ) {
      // Restore the revision used by the next conditional active-slot write.
      if (repair && !history.completed) writeValidated(activeKey, history);
      return history;
    }
    return active;
  };
  const [hasActiveGame, setHasActiveGame] = useState<boolean>(() => {
    const storedGame = readActiveGame(true);
    if (!storedGame) return false;
    // Clean up if completed
    if (storedGame.completed) {
      safeRemove(activeKey);
      return false;
    }
    return true;
  });

  const saveGameState = (gameData: GameData) => {
    if (writeValidated(activeKey, gameData)) {
      setHasActiveGame(true);
    }
  };

  const getGameState = (): GameData | null => {
    const parsedData = readActiveGame();
    if (!parsedData) return null;

    // Convert string dates back to Date objects (validation already passed)
    parsedData.date = new Date(parsedData.date);
    parsedData.actions = parsedData.actions.map((action) => ({
      ...action,
      timestamp: new Date(action.timestamp),
    }));

    // Convert timing fields back to Date objects
    if (parsedData.startTime) {
      parsedData.startTime = new Date(parsedData.startTime);
    }
    if (parsedData.endTime) {
      parsedData.endTime = new Date(parsedData.endTime);
    }
    if (parsedData.turnStartTime) {
      parsedData.turnStartTime = new Date(parsedData.turnStartTime);
    }

    return parsedData;
  };

  const clearGameState = () => {
    safeRemove(activeKey);
    setHasActiveGame(false);
  };

  const saveGameSettings = (settings: GameSettings) => {
    writeValidated(settingsKey, settings);
  };

  const getGameSettings = (): GameSettings | null =>
    readValidated(settingsKey, isValidGameSettings, null);

  return (
    <GamePersistContext.Provider
      value={{
        saveGameState,
        getGameState,
        clearGameState,
        saveGameSettings,
        getGameSettings,
        hasActiveGame,
      }}
    >
      {children}
    </GamePersistContext.Provider>
  );
};

export const useGamePersist = () => {
  const context = useContext(GamePersistContext);
  if (context === undefined) {
    throw new Error('useGamePersist must be used within a GamePersistProvider');
  }
  return context;
};
