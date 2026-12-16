import { useState, useEffect } from 'react';

import { DEFAULT_SHOT_CLOCK_SECONDS } from '../constants/gameSettings';
import { storageScope } from '../utils/gameStorage';
import {
  isFiniteNumber,
  isNullableFiniteNumber,
  isNumberRecord,
  isStringArray,
  readValidated,
  writeValidated,
} from '../utils/storage';

/**
 * Custom hook for managing and persisting game settings
 * Stores last used players, target scores, breaking player ID, and shot clock
 *
 * All reads go through validated storage helpers so corrupt or wrong-shaped
 * localStorage entries fall back to defaults instead of crashing the app.
 */
export const useGameSettings = (scope = storageScope()) => {
  const [lastPlayers, setLastPlayers] = useState<string[]>(() =>
    readValidated(scope + 'runcount_lastPlayers', isStringArray, []),
  );

  const [lastPlayerTargetScores, setLastPlayerTargetScores] = useState<
    Record<string, number>
  >(() => readValidated(scope + 'runcount_lastPlayerTargetScores', isNumberRecord, {}));

  const [lastBreakingPlayerId, setLastBreakingPlayerId] = useState<number>(() =>
    readValidated(scope + 'runcount_lastBreakingPlayerId', isFiniteNumber, 0),
  );

  const [lastShotClockSeconds, setLastShotClockSeconds] = useState<number | null>(() =>
    readValidated(
      scope + 'runcount_lastShotClockSeconds',
      isNullableFiniteNumber,
      DEFAULT_SHOT_CLOCK_SECONDS,
    ),
  );

  // Persist game settings to localStorage
  useEffect(() => {
    if (lastPlayers.length > 0) {
      writeValidated(scope + 'runcount_lastPlayers', lastPlayers);
    }
  }, [scope, lastPlayers]);

  useEffect(() => {
    if (Object.keys(lastPlayerTargetScores).length > 0) {
      writeValidated(scope + 'runcount_lastPlayerTargetScores', lastPlayerTargetScores);
    }
  }, [scope, lastPlayerTargetScores]);

  useEffect(() => {
    writeValidated(scope + 'runcount_lastBreakingPlayerId', lastBreakingPlayerId);
  }, [scope, lastBreakingPlayerId]);

  useEffect(() => {
    writeValidated(scope + 'runcount_lastShotClockSeconds', lastShotClockSeconds);
  }, [scope, lastShotClockSeconds]);

  return {
    lastPlayers,
    setLastPlayers,
    lastPlayerTargetScores,
    setLastPlayerTargetScores,
    lastBreakingPlayerId,
    setLastBreakingPlayerId,
    lastShotClockSeconds,
    setLastShotClockSeconds,
  };
};
