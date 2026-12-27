import { useState, useEffect, useRef } from 'react';

import { flushSync } from 'react-dom';
import { v4 as uuidv4 } from 'uuid';

import { type Player, type GameAction, type GameData } from '../../../types/game';
import { onActiveRecovery } from '../../../utils/gameStorage';
import { openingPlayers } from '../utils/openingBreak';
import { replayActions } from '../utils/replayActions';

interface UseScoringSessionProps {
  players: string[];
  playerTargetScores: Record<string, number>;
  gameId: string | null;
  setGameId: (id: string) => void;
  breakingPlayerId: number;
  getGameState: () => GameData | null;
  persistGame: (
    gameId: string,
    players: Player[],
    actions: GameAction[],
    completed: boolean,
    winner_id: number | null,
    turnStartTime?: Date,
    matchStartTime?: Date,
  ) => void;
}

const getRestoredBreakingPlayerIndex = (
  savedGameState: GameData,
  fallbackBreakingPlayerId: number,
) => {
  if (typeof savedGameState.breakingPlayerId === 'number') {
    return savedGameState.breakingPlayerId;
  }

  const inningPlayerIndex = savedGameState.players.findIndex(
    (player) => player.innings > 0,
  );
  return inningPlayerIndex === -1 ? fallbackBreakingPlayerId : inningPlayerIndex;
};

/** In-game scoring session state: players, actions, timers, and table state. */
export const useScoringSession = ({
  players,
  playerTargetScores,
  gameId,
  setGameId,
  breakingPlayerId,
  getGameState,
  persistGame,
}: UseScoringSessionProps) => {
  const [currentBreakingPlayerId, setCurrentBreakingPlayerId] = useState(() => {
    const saved = getGameState();
    if (saved && saved.id === gameId) {
      return getRestoredBreakingPlayerIndex(saved, breakingPlayerId);
    }
    return breakingPlayerId;
  });

  const [activePlayerIndex, setActivePlayerIndexState] = useState(
    currentBreakingPlayerId,
  );
  const setActivePlayerIndex = (index: number, turn = new Date()) => {
    setActivePlayerIndexState(index);
    setTurnStartTime(turn);
  };
  const [playerData, setPlayerData] = useState<Player[]>([]);
  const [actions, setActions] = useState<GameAction[]>([]);
  const [currentInning, setCurrentInning] = useState(1);
  const [currentRun, setCurrentRun] = useState<number>(0);
  const [ballsOnTable, setBallsOnTable] = useState(15);
  const [gameWinner, setGameWinner] = useState<Player | null>(null);
  const [isUndoEnabled, setIsUndoEnabled] = useState(false);
  const [playerNeedsReBreak, setPlayerNeedsReBreak] = useState<number | null>(null);
  const [matchStartTime, setMatchStartTime] = useState<Date | null>(() => {
    const saved = getGameState();
    if (saved && saved.id === gameId && saved.startTime) {
      return new Date(saved.startTime);
    }
    return null;
  });

  const [matchEndTime, setMatchEndTime] = useState<Date | null>(() => {
    const saved = getGameState();
    if (saved && saved.id === gameId && saved.endTime) {
      return new Date(saved.endTime);
    }
    return null;
  });

  const [turnStartTime, setTurnStartTime] = useState<Date | null>(() => {
    const saved = getGameState();
    if (saved && saved.id === gameId) {
      if (saved.turnStartTime) {
        return new Date(saved.turnStartTime);
      }
      return new Date(saved.startTime ?? saved.date);
    }
    return null;
  });

  const saveHead = useRef<GameData | null>(null);
  useEffect(
    () =>
      onActiveRecovery((original, replacement) => {
        const head = saveHead.current;
        if (
          !head ||
          head.conflictOf ||
          head.id !== original.id ||
          head.owner_id !== original.owner_id ||
          !head.revision ||
          head.revision !== original.revision
        )
          return;
        // Recovery changes identity only. Keep the live table and timers intact.
        saveHead.current = replacement;
        // Commit the new ID before another input can use the old handlers.
        flushSync(() => setGameId(replacement.id));
      }),
    [setGameId],
  );

  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const savedGameState = getGameState();
    if (savedGameState && savedGameState.id === gameId) {
      // A legacy cloud row has no revision to condition an edit on. Continue
      // under a fresh ID, leaving the original untouched until and after a save.
      if (savedGameState.owner_id && !savedGameState.revision) setGameId(uuidv4());
      saveHead.current = savedGameState;
      setActions(savedGameState.actions);

      const restoredBreakingPlayer = getRestoredBreakingPlayerIndex(
        savedGameState,
        breakingPlayerId,
      );

      setCurrentBreakingPlayerId(restoredBreakingPlayer);
      const replayedState = replayActions({
        players,
        playerTargetScores,
        breakingPlayerId: restoredBreakingPlayer,
        actions: savedGameState.actions,
      });

      setPlayerData(replayedState.playerData);
      // Restoring a shooter does not start a new turn.
      setActivePlayerIndexState(replayedState.activePlayerIndex);
      setCurrentInning(replayedState.currentInning);
      setCurrentRun(replayedState.currentRun);
      setBallsOnTable(replayedState.ballsOnTable);
      setPlayerNeedsReBreak(replayedState.playerNeedsReBreak);
      setIsUndoEnabled(savedGameState.actions.length > 0);
    } else {
      const { playerData: initialPlayerData } = replayActions({
        players,
        playerTargetScores,
        breakingPlayerId,
        actions: [],
      });

      setPlayerData(initialPlayerData);
      const newGameId = uuidv4();
      setGameId(newGameId);
      setCurrentInning(1);
      if (activePlayerIndex !== breakingPlayerId) {
        setActivePlayerIndex(breakingPlayerId);
      }
      setPlayerNeedsReBreak(null);

      const startTime = new Date();
      setMatchStartTime(startTime);
      setMatchEndTime(null);
      setTurnStartTime(startTime);

      persistGame(
        newGameId,
        openingPlayers(initialPlayerData, breakingPlayerId),
        [],
        false,
        null,
        startTime,
        startTime,
      );
    }
  }, []);

  return {
    saveHead,
    currentBreakingPlayerId,
    setCurrentBreakingPlayerId,
    activePlayerIndex,
    setActivePlayerIndex,
    playerData,
    setPlayerData,
    actions,
    setActions,
    currentInning,
    setCurrentInning,
    currentRun,
    setCurrentRun,
    ballsOnTable,
    setBallsOnTable,
    gameWinner,
    setGameWinner,
    isUndoEnabled,
    setIsUndoEnabled,
    playerNeedsReBreak,
    setPlayerNeedsReBreak,
    matchStartTime,
    setMatchStartTime,
    matchEndTime,
    setMatchEndTime,
    turnStartTime,
    setTurnStartTime,
  };
};
