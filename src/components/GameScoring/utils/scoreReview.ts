import { replayActions } from './replayActions';
import {
  applyAction,
  availableBallCounts,
  isThirdFoul,
  pocketed,
  type ScoringState,
} from './scoringRules';

import type { GameAction, Player } from '../../../types/game';

export function reviewEntries(
  players: Player[],
  actions: GameAction[],
  breaker?: number,
) {
  const first = breaker ?? actions[0]?.playerId ?? players[0]?.id;
  const initial = replayActions({
    players: players.map((p) => p.name),
    playerTargetScores: Object.fromEntries(players.map((p) => [p.name, p.targetScore])),
    breakingPlayerId: players.findIndex((p) => p.id === first),
    actions: [],
  });
  // Historical games can have non-positional IDs.
  initial.playerData.forEach((p, i) => {
    p.id = players[i].id;
  });
  let state = initial;
  return actions.map((action) => {
    const before = state;
    state = applyAction(before, action);
    // A modern rack stores the reset table and the points, not the final ball choice.
    const left =
      action.type === 'score'
        ? action.ballsOnTable === 15
          ? before.ballsOnTable - action.value
          : undefined
        : action.ballsOnTable;
    // The ledger groups turns by each player's inning, including a second-player break.
    const inning =
      before.playerData.find((p) => p.id === action.playerId)?.innings ||
      before.currentInning;
    return { action, before, after: state, left, inning };
  });
}

type Entry = ReturnType<typeof reviewEntries>[number];

export function ballChoices({ action, before }: Entry) {
  return availableBallCounts(before.ballsOnTable, action.type === 'score');
}

function needsDecision(state: ScoringState, action: GameAction) {
  return isThirdFoul(
    state.playerData[state.activePlayerIndex].consecutiveFouls,
    state.ballsOnTable,
    action.ballsOnTable ?? state.ballsOnTable,
  );
}

export function previewCorrection(
  entries: Entry[],
  index: number,
  left: number,
):
  | { error: string; state?: never; actions?: never }
  | { error?: never; state: ScoringState; actions: GameAction[] } {
  const selected = entries[index];
  if (
    !selected ||
    !ballChoices(selected).includes(left) ||
    !ballChoices(selected).includes(selected.left ?? -1)
  )
    return { error: 'This entry has no editable ball count.' } as const;

  let state = entries[0].before;
  const actions: GameAction[] = [];
  for (const [i, entry] of entries.entries()) {
    let { action } = entry;
    const error = (message: string) =>
      ({ error: 'Entry ' + (i + 1) + ' ' + message }) as const;
    if (state.gameWinner) return error('would follow a winning score.');
    if (state.playerData[state.activePlayerIndex]?.id !== action.playerId)
      return error('does not match the shooter.');
    if (i === index || state.ballsOnTable !== entry.before.ballsOnTable) {
      const count = i === index ? left : entry.left;
      if (count === undefined || !ballChoices(entry).includes(count))
        return error('has an ambiguous ball count.');
      if (count > state.ballsOnTable)
        return error('would leave more balls than are available.');
      action =
        action.type === 'score'
          ? { ...action, value: pocketed(state.ballsOnTable, count) }
          : { ...action, ballsOnTable: count };
    }
    if (
      action.type === 'foul' &&
      !action.isBreakFoul &&
      needsDecision(entry.before, entry.action) !== needsDecision(state, action)
    )
      return error('would change a three-foul decision.');
    actions.push(action);
    state = applyAction(state, action);
  }
  return { actions, state } as const;
}
