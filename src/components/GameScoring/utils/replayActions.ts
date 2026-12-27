import { type GameAction, type Player } from '../../../types/game';
import { targetForPlayer } from '../../../utils/playerNames';

import { applyAction, type ScoringState } from './scoringRules';

interface ReplayActionsParams {
  players: string[];
  playerTargetScores: Record<string, number>;
  breakingPlayerId: number;
  actions: GameAction[];
}

const createInitialPlayerData = (
  players: string[],
  playerTargetScores: Record<string, number>,
  breakingPlayerId: number,
): Player[] =>
  players.map((name, index) => ({
    id: index,
    name,
    score: 0,
    innings: index === breakingPlayerId ? 1 : 0,
    highRun: 0,
    fouls: 0,
    consecutiveFouls: 0,
    safeties: 0,
    missedShots: 0,
    targetScore: targetForPlayer(playerTargetScores, name) || 100,
  }));

export const replayActions = ({
  players,
  playerTargetScores,
  breakingPlayerId,
  actions,
}: ReplayActionsParams): ScoringState => {
  const initial: ScoringState = {
    playerData: createInitialPlayerData(players, playerTargetScores, breakingPlayerId),
    currentInning: 1,
    activePlayerIndex: breakingPlayerId,
    ballsOnTable: 15,
    currentRun: 0,
    playerNeedsReBreak: null,
    gameWinner: null,
  };
  return actions.reduce((state, action) => applyAction(state, action), initial);
};
