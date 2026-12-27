import { lastSynced } from '../../../backend/gameWrites';
import { gameKey } from '../../../utils/gameStorage';
import { isValidGameData } from '../../../utils/gameValidation';
import { readValidated } from '../../../utils/storage';

import type { AppUser } from '../../../types/auth';
import type { GameData, Player } from '../../../types/game';

// The API round-trips the entire player record. Tag only the saved opening
// inning, never live or replayed players. Undo cannot recreate this marker.
export const openingPlayers = (players: Player[], breaker: number) =>
  players.map((player, index) =>
    index === breaker ? { ...player, pendingOpeningBreak: true } : player,
  );

export function hasPendingBreak(game: GameData | null, id: string, breaker: number) {
  return !!(
    game &&
    game.id === id &&
    !game.completed &&
    game.winner_id === null &&
    !game.deleted &&
    !game.endTime &&
    !game.conflictOf &&
    game.actions.length === 0 &&
    game.players.length === 2 &&
    game.players.every(
      (player, index) =>
        player.innings === (index === breaker ? 1 : 0) &&
        !player.score &&
        !player.highRun &&
        !player.fouls &&
        !player.consecutiveFouls &&
        !player.missedShots &&
        !player.safeties,
    ) &&
    game.breakingPlayerId === breaker &&
    game.players[breaker]?.pendingOpeningBreak === true
  );
}

// Check both durable slots again on confirmation, including guest tabs which
// have no cloud revision. A pending ancestor upload is safe in the write queue.
export function ownsOpeningBreak(
  head: GameData,
  active: GameData | null,
  user: AppUser | null,
) {
  const breaker = head.breakingPlayerId;
  if (breaker === undefined || head.owner_id !== user?.id) return false;
  const history = readValidated(gameKey(user, head.id), isValidGameData, null);
  const matches = (game: GameData | null) =>
    game &&
    hasPendingBreak(game, head.id, breaker) &&
    game.owner_id === head.owner_id &&
    game.revision === head.revision &&
    new Date(game.date).getTime() === new Date(head.date).getTime();
  const synced = user && lastSynced(user, head.id);
  return (
    matches(active) &&
    matches(history) &&
    (!synced || synced === head.revision || head.ancestors?.includes(synced))
  );
}
