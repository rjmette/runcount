import type { GameAction, Player } from '../../../types/game';

export const THREE_FOUL_PENALTY = 15;

export interface ScoringState {
  playerData: Player[];
  activePlayerIndex: number;
  currentInning: number;
  ballsOnTable: number;
  currentRun: number;
  playerNeedsReBreak: number | null;
  gameWinner: Player | null;
}

export const isBreakShot = (
  actionCount: number,
  inning: number,
  reBreaker: number | null,
  playerId?: number,
) => (actionCount === 0 && inning === 1) || reBreaker === playerId;

export const pocketed = (before: number, after: number) => Math.max(0, before - after);

export const isThirdFoul = (prior: number, before: number, after: number) =>
  prior >= 2 && pocketed(before, after) === 0;

const isBreakingFoul = (action: GameAction) => action.isBreakFoul && action.value === -2;

// Only new actions infer a penalty. Recorded flags remain authoritative on replay.
export function createFoul(
  state: ScoringState,
  actionCount: number,
  player: Player,
  remaining: number,
  timestamp: Date,
  penalty?: number,
  decision?: 'regular' | 'threeFoul',
): GameAction {
  const isBreakFoul = isBreakShot(
    actionCount,
    state.currentInning,
    state.playerNeedsReBreak,
    player.id,
  );
  const action: GameAction = {
    type: 'foul',
    playerId: player.id,
    timestamp,
    ballsOnTable: remaining,
    isBreakFoul,
    value: -Math.abs(penalty ?? (isBreakFoul ? 2 : 1)),
  };
  action.reBreak = decision
    ? decision === 'threeFoul'
    : !isBreakingFoul(action) &&
      isThirdFoul(player.consecutiveFouls, state.ballsOnTable, remaining);
  if (decision === 'regular') action.manualRegular = true;
  return action;
}

export function applyAction(
  state: ScoringState,
  action: GameAction,
  priorActions?: GameAction[],
): ScoringState {
  const index = state.playerData.findIndex((player) => player.id === action.playerId);
  if (index === -1) return state;

  const playerData = state.playerData.map((player) => ({ ...player }));
  const player = playerData[index];
  let { currentInning, ballsOnTable, playerNeedsReBreak } = state;
  let activePlayerIndex = index;

  // Old records can omit the table count. A rack score already carries its points.
  const remaining = action.ballsOnTable;
  const points =
    action.type === 'score'
      ? action.value
      : remaining === undefined
        ? 0
        : pocketed(ballsOnTable, remaining);
  if (remaining !== undefined) ballsOnTable = remaining === 0 ? 15 : remaining;
  // A live session may supply a run without a rack entry. Replayed runs
  // always originate from a score action and have already been credited.
  if (
    action.type !== 'score' &&
    state.currentRun &&
    priorActions &&
    !priorActions.some((a) => a.type === 'score' && a.playerId === action.playerId)
  ) {
    player.score += state.currentRun;
  }
  player.score += points;
  const run = state.currentRun + points;
  player.highRun = Math.max(player.highRun, run);

  let advance = false;
  if (action.type === 'foul') {
    player.fouls++;
    player.score += action.value;
    // A two-point illegal break doesn't count. A legal shot resets the streak.
    if (!isBreakingFoul(action)) {
      player.consecutiveFouls = points > 0 ? 1 : player.consecutiveFouls + 1;
      if (player.consecutiveFouls >= 3) player.consecutiveFouls = 1;
    }
    if (action.manualRegular) player.consecutiveFouls = 1;
    if (action.reBreak) {
      player.score -= THREE_FOUL_PENALTY;
      player.consecutiveFouls = 0;
    }
    if (action.reBreak || action.breakDecision === 'repeat') {
      ballsOnTable = 15;
      playerNeedsReBreak = player.id;
    } else if (!action.isBreakFoul || action.breakDecision === 'accept') {
      playerNeedsReBreak = null;
      advance = true;
    }
  } else {
    player.consecutiveFouls = 0;
    if (playerNeedsReBreak === player.id) playerNeedsReBreak = null;
    if (action.type === 'miss') player.missedShots++;
    if (action.type === 'safety') player.safeties++;
    advance = action.type !== 'score';
  }

  if (advance) {
    activePlayerIndex = (index + 1) % playerData.length;
    if (activePlayerIndex === 0) currentInning++;
    playerData[activePlayerIndex].innings++;
  }
  return {
    playerData,
    activePlayerIndex,
    currentInning,
    ballsOnTable,
    currentRun: action.type === 'score' ? run : 0,
    playerNeedsReBreak,
    gameWinner: player.score >= player.targetScore ? player : null,
  };
}

// A rack ends with the break ball or an empty table. Other shots leave at least two.
export function availableBallCounts(before: number, rack: boolean) {
  if (rack) return [0, 1];
  return Array.from({ length: Math.max(2, Math.min(15, before)) - 1 }, (_, i) => i + 2);
}
