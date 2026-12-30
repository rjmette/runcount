import { useState } from 'react';

import { type Player, type GameAction } from '../../../types/game';
import { replayActions } from '../utils/replayActions';

interface UseGameScoringHistoryProps {
  players: string[];
  playerTargetScores: Record<string, number>;
  breakingPlayerId: number;
  actions: GameAction[];
  gameId: string;
  persistGame: (
    gameId: string,
    players: Player[],
    actions: GameAction[],
    completed: boolean,
    winner_id: number | null,
    turn: Date,
  ) => void;
  setGameWinner: (winner: Player | null) => void;
  setMatchEndTime: (end: Date | null) => void;
  setPlayerData: (data: Player[]) => void;
  setActions: (actions: GameAction[]) => void;
  setActivePlayerIndex: (index: number, turn: Date) => void;
  setCurrentInning: (inning: number) => void;
  setBallsOnTable: (count: number) => void;
  setCurrentRun: (run: number) => void;
  setPlayerNeedsReBreak: (playerId: number | null) => void;
  setIsUndoEnabled: (enabled: boolean) => void;
}

export const useGameScoringHistory = ({
  players,
  playerTargetScores,
  breakingPlayerId,
  actions,
  gameId,
  persistGame,
  setGameWinner,
  setMatchEndTime,
  setPlayerData,
  setActions,
  setActivePlayerIndex,
  setCurrentInning,
  setBallsOnTable,
  setCurrentRun,
  setPlayerNeedsReBreak,
  setIsUndoEnabled,
}: UseGameScoringHistoryProps) => {
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const handleUndoLastAction = () => {
    if (actions.length === 0) return;

    // Remove the last action
    const previousActions = [...actions.slice(0, -1)];

    const replayedState = replayActions({
      players,
      playerTargetScores,
      breakingPlayerId,
      actions: previousActions,
    });

    const { gameWinner } = replayedState;
    setGameWinner(gameWinner);
    if (!gameWinner) setMatchEndTime(null);
    setPlayerData(replayedState.playerData);
    const turn = new Date();
    setActivePlayerIndex(replayedState.activePlayerIndex, turn);
    setCurrentInning(replayedState.currentInning);
    setBallsOnTable(replayedState.ballsOnTable);
    setCurrentRun(replayedState.currentRun);
    setActions(previousActions);
    setPlayerNeedsReBreak(replayedState.playerNeedsReBreak);

    // If no more actions, disable undo
    if (previousActions.length === 0) {
      setIsUndoEnabled(false);
    }

    // Update game in database
    persistGame(
      gameId,
      replayedState.playerData,
      previousActions,
      !!gameWinner,
      gameWinner?.id ?? null,
      turn,
    );
  };

  return {
    showHistoryModal,
    setShowHistoryModal,
    handleUndoLastAction,
  };
};
