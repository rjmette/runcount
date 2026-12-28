import { ballChoices, reviewEntries } from '../GameScoring/utils/scoreReview';
import { pocketed } from '../GameScoring/utils/scoringRules';

import type { GameData } from '../../types/game';

export function progression({ players, actions, breakingPlayerId }: GameData) {
  const unavailable =
    'Score progression unavailable. Incomplete or unsupported inning history.';
  if (
    players.length !== 2 ||
    players[0].id === players[1].id ||
    players.some((p) => !Number.isInteger(p.targetScore) || p.targetScore <= 0) ||
    !actions?.length ||
    breakingPlayerId === undefined ||
    !players[breakingPlayerId] ||
    actions.some(
      (a) =>
        !a ||
        !Number.isInteger(a.value) ||
        !Number.isInteger(a.ballsOnTable) ||
        !['miss', 'safety', 'score', 'foul'].includes(a.type),
    )
  )
    return unavailable;

  const entries = reviewEntries(players, actions, players[breakingPlayerId].id);
  const best = [0, 0];
  let lastLeader: number | undefined;
  let changes = 0;
  const points = [];
  for (const entry of entries) {
    const { before, after, action, inning, left } = entry;
    const shooter = before.activePlayerIndex;
    if (
      before.gameWinner ||
      before.playerData[shooter].id !== action.playerId ||
      left === undefined ||
      !ballChoices(entry).includes(left) ||
      (action.type === 'foul' &&
        (action.value >= 0 ||
          (action.isBreakFoul && !action.reBreak && !action.breakDecision))) ||
      ((action.type === 'miss' || action.type === 'safety') && action.value !== 0)
    )
      return unavailable;

    const scores = after.playerData.map((p) => p.score);
    const leader = scores[0] === scores[1] ? undefined : scores[0] > scores[1] ? 0 : 1;
    // Ties preserve the previous outright leader. The opening lead isn't a change.
    const changed =
      leader !== undefined && lastLeader !== undefined && leader !== lastLeader;
    if (changed) changes++;
    if (leader !== undefined) lastLeader = leader;

    const run =
      action.type === 'score'
        ? after.gameWinner
          ? after.currentRun
          : 0
        : before.currentRun + pocketed(before.ballsOnTable, left);
    best[shooter] = Math.max(best[shooter], run);
    points.push({ scores, inning, shooter, leader, changed, run, type: action.type });
  }
  const final = entries[entries.length - 1].after.playerData;
  if (
    players.some((p, i) => p.score !== final[i].score || p.innings !== final[i].innings)
  ) {
    return 'Score progression unavailable. Recorded innings do not match the saved result.';
  }
  return { points, changes, best };
}
