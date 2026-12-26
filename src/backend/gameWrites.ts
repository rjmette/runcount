import { v4 as uuid } from 'uuid';

import { GameConflictError } from '../lib/awsApiClient';
import {
  activeKey,
  gameKey,
  storageScope,
  deviceKeys,
  forkRejectedImport,
  forkPendingGame,
  copyDeviceGames,
} from '../utils/gameStorage';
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

export const syncEvent = 'runcount:sync';
const notify = () => window.dispatchEvent(new Event(syncEvent));
const conflicts = new Set<string>();
const tails = new Map<string, Promise<void>>();
const keyFor = (user: AppUser, id: string) => storageScope(user) + 'revision:' + id;
export const lastSynced = (user: AppUser, id: string) => safeGet(keyFor(user, id));

export const pendingWrite = (user: AppUser, id: string) => tails.get(keyFor(user, id));

// Completion clears the active slot. If even the marker cannot fit, keep
// the exact superseded revision available for the post-game route.
const supersededInMemory = new Map<string, string>();
export function isSuperseded(user: AppUser, game: GameData) {
  if (!game.revision) return false;
  const key = keyFor(user, game.id);
  if (
    supersededInMemory.get(key) === game.revision ||
    safeGet(key + ':superseded') === game.revision
  )
    return true;
  const active = readValidated(activeKey(user), isValidGameData, null);
  return (
    active?.id === game.id &&
    active.owner_id === user.id &&
    !!active.revision &&
    active.revision === lastSynced(user, game.id) &&
    Array.isArray(active.ancestors) &&
    active.ancestors.includes(game.revision)
  );
}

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

// When storage is full, keep the exact request and receipt for the lifetime
// of this scoring session. Never mask a receipt changed by another tab.
export type WriteSession = {
  receipt?: { stored: string | null; revision: string };
  interrupted?: GameData;
};

// A reconnect can retry outside the scoring hook. Share a memory-only
// request only with the exact account, match and pending revision.
const retrySessions = new Map<string, { revision: string; session: WriteSession }>();

export async function saveSnapshot(
  backend: GameBackend,
  user: AppUser,
  game: GameData,
  session?: WriteSession,
  unsavedHistoryBase?: string,
) {
  const key = keyFor(user, game.id);
  // Player objects can be mutated by the next turn before this request runs.
  const snapshot = JSON.parse(
    JSON.stringify({ ...game, revision: game.revision ?? uuid() }),
  ) as GameData;
  const request = serialize(key, async () => {
    const acknowledgedRevision = () => {
      const stored = safeGet(key);
      return session?.receipt?.stored === stored ? session.receipt.revision : stored;
    };
    const send = async (payload: GameData) => {
      const before = safeGet(key);
      try {
        await backend.saveGame(payload, user);
      } catch (error) {
        if (error instanceof GameConflictError && !before && !safeGet(key)) {
          const copy = forkRejectedImport(user, payload, snapshot);
          if (copy) {
            safeRemove(key + ':sending');
            await saveSnapshot(backend, user, copy);
            return false;
          }
        }
        throw error;
      }
      // Another tab may have replayed this write and advanced while we waited.
      if (safeGet(key) !== before) return;
      if (session) session.interrupted = undefined;
      const recorded = safeSet(key, payload.revision!);
      if (!recorded) {
        if (!session) throw new Error('Unable to record sync status');
        session.receipt = { stored: before, revision: payload.revision! };
      } else if (session) session.receipt = undefined;
      // A smaller receipt can fit even when the updated game cannot.
      // Keep the old cache for offline reads without queuing it as an edit.
      if (unsavedHistoryBase && payload.revision === snapshot.revision) {
        if (!safeSet(key + ':superseded', unsavedHistoryBase))
          supersededInMemory.set(key, unsavedHistoryBase);
        else supersededInMemory.delete(key);
      }
      // A memory receipt cannot replace the replayable parent after restart.
      if (!recorded) return;
      const journal = readValidated(key + ':sending', isValidGameData, null);
      if (
        journal?.revision &&
        (journal.revision === payload.revision ||
          journal.revision === payload.previousRevision)
      )
        safeRemove(key + ':sending');
    };
    // Preserve the exact request across an ambiguous timeout. A duplicate revision
    // is acknowledged by the API without updating the row a second time.
    const journal = readValidated(key + ':sending', isValidGameData, null);
    // A retained, already acknowledged journal must not hide a newer timeout.
    const durable = journal?.revision === acknowledgedRevision() ? null : journal;
    const interrupted = durable ?? session?.interrupted;
    const { ancestors, ...payload } = snapshot;
    const lineage =
      ancestors ?? (payload.previousRevision ? [payload.previousRevision] : []);
    const conflict = () =>
      new GameConflictError('This match changed elsewhere. Review your local copy.');
    if (payload.revision === acknowledgedRevision()) return;
    if (interrupted?.revision && interrupted.revision !== acknowledgedRevision()) {
      if (
        interrupted.revision !== payload.revision &&
        !lineage.includes(interrupted.revision)
      )
        throw conflict();
      // Storage may recover before the network. Journal the original
      // conditional request before trying it again, even while offline.
      if (!durable && session && writeValidated(key + ':sending', interrupted))
        session.interrupted = undefined;
      if ((await send(interrupted)) === false) return;
      if (interrupted.revision === payload.revision) return;
    }
    const acknowledged = acknowledgedRevision();
    if (acknowledged === payload.revision) return;
    if (acknowledged && !lineage.includes(acknowledged)) throw conflict();
    // Only collapse offline turns onto a known ancestor of this scoring session.
    if (acknowledged) payload.previousRevision = acknowledged;
    if (!writeValidated(key + ':sending', payload) && session)
      session.interrupted = payload;
    await send(payload);
  });
  notify();
  return request
    .then(
      () => {
        conflicts.delete(key);
        retrySessions.delete(key);
      },
      (error: unknown) => {
        if (
          session?.interrupted &&
          snapshot.revision &&
          readValidated(gameKey(user, snapshot.id), isValidGameData, null)?.revision ===
            snapshot.revision
        )
          retrySessions.set(key, { revision: snapshot.revision, session });
        else if (retrySessions.get(key)?.session === session) retrySessions.delete(key);
        if (error instanceof GameConflictError) conflicts.add(key);
        throw error;
      },
    )
    .finally(notify);
}

export function deleteSnapshot(backend: GameBackend, user: AppUser, id: string) {
  const key = keyFor(user, id);
  return serialize(key, async () => {
    const local = readValidated(gameKey(user, id), isValidGameData, null);
    if (!local?.conflictOf) await backend.deleteGame(id);
    safeRemove(key + ':sending');
    safeRemove(key + ':superseded');
    supersededInMemory.delete(key);
    safeRemove(key);
    safeRemove(gameKey(user, id));
    conflicts.delete(key);
    retrySessions.delete(key);
    notify();
  });
}

export function deviceGames(user: AppUser) {
  const games: GameData[] = [];
  try {
    const prefix = gameKey(user);
    for (const key of deviceKeys()) {
      if (!key.startsWith(prefix) || key === prefix + 'settings') continue;
      const game = readValidated(key, isValidGameData, null);
      if (
        game &&
        game.owner_id === user.id &&
        !game.deleted &&
        key === gameKey(user, game.id)
      )
        games.push(game);
    }
  } catch {
    return games;
  }
  return games;
}

export const isPending = (user: AppUser, game: GameData) =>
  Boolean(
    game.revision &&
    game.revision !== lastSynced(user, game.id) &&
    !isSuperseded(user, game),
  );
export function syncStatus(user: AppUser) {
  const pending = deviceGames(user).filter((game) => isPending(user, game));
  return {
    count: pending.length,
    busy: pending.some((game) => tails.has(keyFor(user, game.id))),
    conflict: pending.some((game) => conflicts.has(keyFor(user, game.id))),
  };
}

export function retryPending(backend: GameBackend, user: AppUser) {
  const queued = deviceGames(user).filter(
    (game) => isPending(user, game) && !tails.has(keyFor(user, game.id)),
  );
  return Promise.allSettled(
    queued.map(async (game) => {
      try {
        const retry = retrySessions.get(keyFor(user, game.id));
        await saveSnapshot(
          backend,
          user,
          game,
          retry && retry.revision === game.revision ? retry.session : undefined,
        );
      } catch (error) {
        // Pre-upgrade saves have neither a parent nor an ancestor list. Try
        // exact replay/create first, but never infer a parent from a receipt
        // or a different interrupted request (either may be another tab's).
        const key = keyFor(user, game.id);
        if (
          !(error instanceof GameConflictError) ||
          game.ancestors !== undefined ||
          game.previousRevision !== undefined ||
          game.conflictOf ||
          tails.has(key) ||
          !isPending(user, game)
        )
          throw error;
        const copy = forkPendingGame(user, game);
        if (!copy) throw error;
        conflicts.delete(key);
        await saveSnapshot(backend, user, copy);
      }
    }),
  );
}

export async function importDeviceGames(backend: GameBackend, user: AppUser | null) {
  const remote = user ? await backend.listGames(user) : [];
  const copies = copyDeviceGames(user, remote);
  if (!user) return;
  for (const { copy, reuse } of copies) {
    if (reuse && copy.revision && !safeSet(keyFor(user, copy.id), copy.revision))
      throw new Error('Unable to record sync status');
  }
  await Promise.all(
    copies
      .filter(({ reuse }) => !reuse)
      .map(({ copy }) => saveSnapshot(backend, user, copy)),
  );
}
