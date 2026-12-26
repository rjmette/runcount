import { v4 as uuid } from 'uuid';

import { isValidGameData } from './gameValidation';
import { readValidated, safeGet, safeRemove, safeSet, writeValidated } from './storage';

import type { AppUser } from '../types/auth';
import type { GameData } from '../types/game';

export const storageScope = (user?: AppUser | null) =>
  user ? 'account:' + encodeURIComponent(user.id) + ':' : 'guest:';
export const gameKey = (user?: AppUser | null, id = '') =>
  storageScope(user) + 'runcount_game_' + id;
export const activeKey = (user?: AppUser | null) =>
  storageScope(user) + 'runcount_active_game';

export function deviceKeys() {
  return Array.from({ length: localStorage.length }, (_, i) =>
    localStorage.key(i),
  ).filter((key): key is string => key !== null);
}

const importedKey = (user: AppUser, id: string) => storageScope(user) + 'import:' + id;

export function hasImportedCopy(user: AppUser, id: string) {
  const destination = safeGet(importedKey(user, id));
  return !!destination && !!safeGet(gameKey(user, destination));
}

export function importCandidates(user: AppUser | null) {
  const prefix = user ? gameKey(null) : 'runcount_game_';
  const active = user ? activeKey(null) : 'runcount_active_game';
  const candidates = new Map<string, { key: string; active: boolean }>();
  try {
    const keys = deviceKeys().filter(
      (k) => k.startsWith(prefix) && k !== prefix + 'settings',
    );
    if (safeGet(active)) keys.push(active);
    for (const key of keys) {
      const game = readValidated(key, isValidGameData, null);
      if (!game || game.owner_id || game.deleted || safeGet(gameKey(user, game.id)))
        continue;
      if (user && hasImportedCopy(user, game.id)) continue;
      candidates.set(game.id, { key, active: key === active && !game.completed });
    }
  } catch {
    return [];
  }
  return Array.from(candidates.values());
}

// Compare the fields persisted by the API. DynamoDB map order isn't stable.
function matchContent(game: GameData) {
  const {
    date,
    players,
    actions,
    completed,
    winner_id: winnerId,
    breakingPlayerId,
    startTime,
    endTime,
    turnStartTime,
  } = game;
  return JSON.stringify(
    [
      date,
      players,
      actions,
      completed,
      winnerId,
      breakingPlayerId,
      startTime,
      endTime,
      turnStartTime,
    ],
    (_, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value,
  );
}

export function copyDeviceGames(user: AppUser | null, remote: GameData[]) {
  const byId = new Map(remote.map((game) => [game.id, game]));
  const copied = [];
  for (const { key, active } of importCandidates(user)) {
    const game = readValidated(key, isValidGameData, null);
    if (!game || game.owner_id) continue;
    const existing = user && byId.get(game.id);
    const reuse = existing && matchContent(existing) === matchContent(game);
    const copy: GameData = {
      ...game,
      owner_id: user?.id,
      id: existing && !reuse ? uuid() : game.id,
      revision: reuse ? existing.revision : user ? uuid() : undefined,
      previousRevision: undefined,
      ancestors: undefined,
      conflictOf: undefined,
    };
    if (!writeValidated(gameKey(user, copy.id), copy))
      throw new Error('Device storage full');
    if (user && copy.id !== game.id && !safeSet(importedKey(user, game.id), copy.id))
      throw new Error('Unable to record imported game');
    if (active && !safeGet(activeKey(user)) && !writeValidated(activeKey(user), copy))
      throw new Error('Unable to restore active game');
    copied.push({ copy, reuse: !!reuse });
  }
  return copied;
}

// A deleted row is absent from history but still reserves its ID. Also handles
// older clients that queued an import before checking the account's history.
export function forkRejectedImport(user: AppUser, rejected: GameData, latest: GameData) {
  if (rejected.previousRevision || !rejected.revision || !latest.revision) return null;
  const id = rejected.id;
  const original = [gameKey(null, id), activeKey(null)].some((key) => {
    const guest = readValidated(key, isValidGameData, null);
    return (
      guest &&
      !guest.owner_id &&
      !guest.deleted &&
      guest.id === id &&
      matchContent(guest) === matchContent(rejected)
    );
  });
  if (!original || hasImportedCopy(user, id)) return null;
  return forkPendingGame(user, latest);
}

// Notify only mounted sessions in this tab. Other tabs must still pass
// the ordinary stale-write checks when they next score.
type RecoveryListener = (original: GameData, replacement: GameData) => void;
const recoveryListeners = new Set<RecoveryListener>();

export function onActiveRecovery(listener: RecoveryListener) {
  recoveryListeners.add(listener);
  return () => {
    recoveryListeners.delete(listener);
  };
}

// Commit the replacement before retiring the only durable copy. The mapping
// also keeps a resumed tab from recreating the old ID after the move.
export function forkPendingGame(user: AppUser, latest: GameData) {
  const { id } = latest;
  const stored = readValidated(gameKey(user, id), isValidGameData, null);
  if (stored?.owner_id !== user.id || stored.revision !== latest.revision) return null;
  const copy = {
    ...stored,
    id: uuid(),
    revision: uuid(),
    previousRevision: undefined,
    ancestors: [],
  };
  const active = readValidated(activeKey(user), isValidGameData, null);
  const movesActive =
    active?.id === id &&
    active.owner_id === user.id &&
    active.revision === stored.revision;
  const target = gameKey(user, copy.id);
  if (!writeValidated(target, copy)) throw new Error('Device storage full');
  if (
    !safeSet(importedKey(user, id), copy.id) ||
    (movesActive && !writeValidated(activeKey(user), copy))
  ) {
    safeRemove(target);
    safeRemove(importedKey(user, id));
    throw new Error('Unable to restore pending game');
  }
  safeRemove(gameKey(user, id));
  if (movesActive) recoveryListeners.forEach((listener) => listener(stored, copy));
  return copy;
}
