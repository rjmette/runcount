import { type Player, type GameAction } from '../../../types/game';
import {
  applyAction,
  createFoul,
  pocketed,
  THREE_FOUL_PENALTY,
} from '../utils/scoringRules';

interface UseGameActionsProps {
  playerData: Player[];
  activePlayerIndex: number;
  currentRun: number;
  ballsOnTable: number;
  actions: GameAction[];
  gameId: string;
  currentInning: number;
  persistGame: (
    gameId: string,
    players: Player[],
    actions: GameAction[],
    completed: boolean,
    winner_id: number | null,
    turnStartTime?: Date,
  ) => void;
  setPlayerData: (data: Player[]) => void;
  setActions: (actions: GameAction[]) => void;
  setBallsOnTable: (count: number) => void;
  setCurrentRun: (run: number) => void;
  setActivePlayerIndex: (index: number) => void;
  setTurnStartTime: (time: Date | null) => void;
  setCurrentInning: (inning: number) => void;
  setGameWinner: (winner: Player | null) => void;
  setShowEndGameModal: (show: boolean) => void;
  setPlayerNeedsReBreak: (playerId: number | null) => void;
  setShowAlertModal: (show: boolean) => void;
  setAlertMessage: (message: string) => void;
  setIsUndoEnabled: (enabled: boolean) => void;
  playerNeedsReBreak: number | null;
  setMatchEndTime: (endTime: Date | null) => void;
}

interface AddFoulOptions {
  manualConsecutiveDecision?: 'regular' | 'threeFoul';
  playerIdOverride?: number;
}

export const useGameActions = ({
  playerData,
  activePlayerIndex,
  currentRun,
  ballsOnTable,
  actions,
  gameId,
  currentInning,
  persistGame,
  setPlayerData,
  setActions,
  setBallsOnTable,
  setCurrentRun,
  setActivePlayerIndex,
  setTurnStartTime,
  setCurrentInning,
  setGameWinner,
  setShowEndGameModal,
  setPlayerNeedsReBreak,
  setShowAlertModal,
  setAlertMessage,
  setIsUndoEnabled,
  playerNeedsReBreak,
  setMatchEndTime,
}: UseGameActionsProps) => {
  const state = {
    playerData,
    activePlayerIndex,
    currentRun,
    ballsOnTable,
    currentInning,
    playerNeedsReBreak,
    gameWinner: null,
  };
  const active = playerData[activePlayerIndex];

  const showFoulAlert = (
    action: GameAction,
    index: number,
    player: Player,
    manual: boolean,
  ) => {
    const actualPenalty = Math.abs(action.value);
    const playerName = player.name;
    if (action.reBreak) {
      const prefix =
        manual && playerData[index].consecutiveFouls < 2
          ? `${playerName} has been assessed a manual three-foul penalty. `
          : `${playerName} has committed three consecutive fouls! `;
      setAlertMessage(
        `${prefix}${actualPenalty + THREE_FOUL_PENALTY}-point penalty applied (${
          actualPenalty
        } for ${action.isBreakFoul ? 'break ' : ''}foul + ${THREE_FOUL_PENALTY} for three consecutive fouls). ${playerName} must re-break all 15 balls under opening break requirements.`,
      );

      setShowAlertModal(true);
    } else if (player.consecutiveFouls === 2) {
      const deduction = action.isBreakFoul ? 'foul' : '1-point';
      setAlertMessage(
        `Warning: ${playerName} has two consecutive fouls. A third consecutive foul will result in a 15-point penalty plus the regular ${deduction} deduction.`,
      );
      setShowAlertModal(true);
    } else if (action.isBreakFoul) {
      const incomingPlayerName = playerData[(index + 1) % playerData.length].name;
      setAlertMessage(
        `${playerName} fouled on the break! ${actualPenalty}-point penalty applied. ${incomingPlayerName} can choose to accept the table as-is or require ${playerName} to break again (with the same foul penalties if they foul again).`,
      );
      setShowAlertModal(true);
    }
  };

  const commit = (action: GameAction, index = activePlayerIndex, manual = false) => {
    const next = applyAction(state, action, actions);
    const nextActions = [...actions, action];
    setActions(nextActions);
    setIsUndoEnabled(true);
    setBallsOnTable(next.ballsOnTable);
    setCurrentRun(next.currentRun);
    setPlayerData(next.playerData);
    if (next.playerNeedsReBreak !== playerNeedsReBreak)
      setPlayerNeedsReBreak(next.playerNeedsReBreak);
    if (next.currentInning !== currentInning) setCurrentInning(next.currentInning);
    let turn: Date | undefined;
    if (next.activePlayerIndex !== activePlayerIndex) {
      setActivePlayerIndex(next.activePlayerIndex);
      turn = new Date();
      setTurnStartTime(turn);
    }
    if (action.type === 'foul')
      showFoulAlert(action, index, next.playerData[index], manual);
    const winner = next.gameWinner;
    if (winner) {
      setGameWinner(winner);
      setMatchEndTime(new Date());
      setShowEndGameModal(true);
    }
    persistGame(gameId, next.playerData, nextActions, !!winner, winner?.id ?? null, turn);
    return { needsBOTInput: false };
  };

  const handleAddScore = (_score: number, botsValue?: number) => {
    if (botsValue === undefined) return { needsBOTInput: true, action: 'newrack' };
    return commit({
      type: 'score',
      playerId: active.id,
      value: pocketed(ballsOnTable, botsValue),
      timestamp: new Date(),
      ballsOnTable: 15,
    });
  };
  const handleAddFoul = (
    botsValue?: number,
    foulPenalty?: number,
    options?: AddFoulOptions,
  ) => {
    if (botsValue === undefined) return { needsBOTInput: true, action: 'foul' };
    const override = playerData.findIndex((p) => p.id === options?.playerIdOverride);
    const index = override === -1 ? activePlayerIndex : override;
    const decision = options?.manualConsecutiveDecision;
    return commit(
      createFoul(
        state,
        actions.length,
        playerData[index],
        botsValue,
        new Date(),
        foulPenalty,
        decision,
      ),
      index,
      decision === 'threeFoul',
    );
  };
  const endTurn = (type: 'safety' | 'miss', botsValue?: number) => {
    if (botsValue === undefined) return { needsBOTInput: true, action: type };
    return commit({
      type,
      playerId: active.id,
      value: 0,
      timestamp: new Date(),
      ballsOnTable: botsValue,
    });
  };
  return {
    handleAddScore,
    handleAddFoul,
    handleAddMiss: (bots?: number) => endTurn('miss', bots),
    handleAddSafety: (bots?: number) => endTurn('safety', bots),
  };
};
