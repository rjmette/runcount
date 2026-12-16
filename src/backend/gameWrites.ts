import { v4 as uuid } from 'uuid';

import { storageScope } from '../utils/gameStorage';
import { isValidGameData } from '../utils/gameValidation';
import {
  safeGet,
  safeSet,
  safeRemove,
  writeValidated,
  readValidated,
} from '../utils/storage';

import type { GameBackend } from './types';
import type { AppUser } from '../types/auth';
import type { GameData } from '../types/game';

const tails = new Map<string, Promise<void>>();
const keyFor = (user: AppUser, id: string) => storageScope(user) + 'revision:' + id;
export const lastSynced = (user: AppUser, id: string) => safeGet(keyFor(user, id));

function serialize(key: string, task: () => Promise<void>) {
  const previous = tails.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(task)
    .finally(() => {
      if (tails.get(key) === next) tails.delete(key);
    });
  tails.set(key, next);
  return next;
}

export function saveSnapshot(backend: GameBackend, user: AppUser, game: GameData) {
  const key = keyFor(user, game.id);
  // Player objects can be mutated by the next turn before this request runs.
  const snapshot = structuredClone({ ...game, revision: game.revision ?? uuid() });
  return serialize(key, async () => {
    const send = async (payload: GameData) => {
      await backend.saveGame(payload, user);
      if (!safeSet(key, payload.revision!))
        throw new Error('Unable to record sync status');
      safeRemove(key + ':sending');
    };
    // Preserve the exact request across an ambiguous timeout. A duplicate revision
    // is acknowledged by the API without updating the row a second time.
    const interrupted = readValidated(key + ':sending', isValidGameData, null);
    if (interrupted?.revision && interrupted.revision !== safeGet(key))
      await send(interrupted);
    const previousRevision = safeGet(key) ?? undefined;
    if (snapshot.revision === previousRevision) return;
    const payload = { ...snapshot, previousRevision };
    writeValidated(key + ':sending', payload);
    await send(payload);
  });
}

export function deleteSnapshot(backend: GameBackend, user: AppUser, id: string) {
  const key = keyFor(user, id);
  return serialize(key, async () => {
    await backend.deleteGame(id);
    safeRemove(key + ':sending');
    safeRemove(key);
  });
}
