import { v4 as uuid } from 'uuid';

import { isValidGameData } from './gameValidation';
import { readValidated, safeGet, safeSet, writeValidated } from './storage';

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
      const destination = user && safeGet(importedKey(user, game.id));
      if (destination && safeGet(gameKey(user, destination))) continue;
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
