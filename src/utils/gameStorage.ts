import { v4 as uuid } from 'uuid';

import { isValidGameData } from './gameValidation';
import { readValidated, safeGet, writeValidated } from './storage';

import type { AppUser } from '../types/auth';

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
      candidates.set(game.id, { key, active: key === active && !game.completed });
    }
  } catch {
    return [];
  }
  return Array.from(candidates.values());
}

export function copyDeviceGames(user: AppUser | null) {
  const copied = [];
  for (const { key, active } of importCandidates(user)) {
    const game = readValidated(key, isValidGameData, null);
    if (!game || game.owner_id) continue;
    const copy = { ...game, owner_id: user?.id, ...(user ? { revision: uuid() } : {}) };
    if (!writeValidated(gameKey(user, game.id), copy))
      throw new Error('Device storage full');
    if (active && !safeGet(activeKey(user)) && !writeValidated(activeKey(user), copy))
      throw new Error('Unable to restore active game');
    copied.push(copy);
  }
  return copied;
}
