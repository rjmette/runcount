import { type GameAction, type Player } from '../../../types/game';
import { reviewEntries } from '../../GameScoring/utils/scoreReview';
import { pocketed } from '../../GameScoring/utils/scoringRules';

export interface InningAction {
  inningNumber: number;
  playerId: number;
  endAction: GameAction;
  pointsInInning: number;
  run: number;
  endTime: Date;
  currentScore: number;
}

export const calculateInningActions = (
  actions: GameAction[],
  players: Player[],
): InningAction[] => {
  const inningActions: InningAction[] = [];
  for (const { action, before, after, inning } of reviewEntries(players, actions)) {
    if (action.type === 'score') continue;
    const player = after.playerData.find((p) => p.id === action.playerId);
    const prior = before.playerData.find((p) => p.id === action.playerId);
    if (!player || !prior) continue;
    inningActions.push({
      inningNumber: inning,
      playerId: action.playerId,
      endAction: action,
      pointsInInning: before.currentRun + player.score - prior.score,
      run:
        before.currentRun +
        pocketed(before.ballsOnTable, action.ballsOnTable ?? before.ballsOnTable),
      endTime: new Date(action.timestamp),
      currentScore: player.score,
    });
  }
  return inningActions;
};
