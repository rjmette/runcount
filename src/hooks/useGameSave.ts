import { useRef } from 'react';

import { v4 as uuid } from 'uuid';

import {
  lastSynced,
  saveSnapshot,
  isSuperseded,
  type WriteSession,
} from '../backend/gameWrites';
import { GameConflictError } from '../lib/awsApiClient';
import { activeKey, gameKey, hasImportedCopy } from '../utils/gameStorage';
import { isValidGameData } from '../utils/gameValidation';
import { readValidated, writeValidated } from '../utils/storage';

import type { GameBackend } from '../backend/types';
import type { AppUser } from '../types/auth';
import type { GameAction, GameData, Player } from '../types/game';

type UseGameSaveArgs = {
  backend: GameBackend;
  user: AppUser | null;
  saveGameState: (state: GameData) => void;
  clearGameState: () => void;
  matchStartTime?: string;
  matchEndTime?: string;
  turnStartTime?: string;
};

type WinnerId = number | string | null;

type SaveHead = { current: GameData | null };

// Keep per-tab bookkeeping off the persisted game and reset it on resume.
const sessions = new WeakMap<
  SaveHead,
  {
    head: GameData;
    historyRevision?: string;
    activeRevision?: string;
    writes: WriteSession;
  }
>();

export const persistGameHelper = async (options: {
  saveHead?: SaveHead;
  backend: GameBackend;
  user: AppUser | null;
  saveGameState: (state: GameData) => void;
  clearGameState: () => void;
  matchStartTime?: string;
  matchEndTime?: string;
  turnStartTime?: string;
  breakingPlayerId?: number;
  gameId: string;
  players: Player[];
  actions: GameAction[];
  completed: boolean;
  winner_id: WinnerId;
}) => {
  const {
    backend,
    user,
    saveGameState,
    clearGameState,
    matchStartTime,
    matchEndTime,
    turnStartTime,
    breakingPlayerId,
    gameId,
    players,
    actions,
    completed,
    winner_id: winnerId,
  } = options;

  const { saveHead } = options;
  const resumed = saveHead?.current;
  const prior = saveHead && sessions.get(saveHead);
  const session =
    prior &&
    prior.head === resumed &&
    resumed.id === gameId &&
    resumed.owner_id === user?.id
      ? prior
      : undefined;
  const activeRevision = session ? session.activeRevision : resumed?.revision;
  const ownsActiveSlot = () => {
    const active = readValidated(activeKey(user), isValidGameData, null);
    return (
      !active ||
      (active.id === (resumed?.id ?? gameId) && active.revision === activeRevision)
    );
  };
  const parent = (resumed?.conflictOf ?? resumed?.id) === gameId ? resumed : null;
  const previousRevision = parent?.revision;
  let historyRevision = session ? session.historyRevision : previousRevision;
  const ancestors =
    user && previousRevision
      ? [
          previousRevision,
          ...(lastSynced(user, gameId) === previousRevision
            ? []
            : (parent?.ancestors ?? [])),
        ]
      : [];
  const snapshot: GameData = {
    ...(user ? { previousRevision, ancestors } : {}),
    revision: user ? uuid() : undefined,
    deleted: false,
    owner_id: user?.id,
    id: gameId,
    date: new Date().toISOString(),
    players,
    actions,
    breakingPlayerId,
    completed,
    winner_id: winnerId,
    startTime: matchStartTime,
    endTime: matchEndTime,
    turnStartTime,
  };
  if (user) {
    const stored = readValidated(gameKey(user, gameId), isValidGameData, null);
    const synced = lastSynced(user, gameId);
    // After restart the active slot can be newer than the history cache.
    if (
      !session &&
      synced &&
      synced === previousRevision &&
      stored?.revision &&
      isSuperseded(user, stored)
    )
      historyRevision = stored.revision;
    if (
      parent?.conflictOf ||
      (!stored && previousRevision && hasImportedCopy(user, gameId)) ||
      (stored && stored.revision !== historyRevision) ||
      (synced && !ancestors.includes(synced))
    ) {
      // Keep the stale tab's work out of both the active slot and the upload queue.
      const draft = {
        ...snapshot,
        id: parent?.conflictOf ? parent.id : uuid(),
        conflictOf: gameId,
        revision: undefined,
      };
      if (saveHead) saveHead.current = draft;
      const saved = writeValidated(gameKey(user, draft.id), draft);
      window.dispatchEvent(
        new CustomEvent('appError', {
          detail: saved
            ? 'This match changed in another tab. Your edits are in a separate device copy in history.'
            : 'This match changed in another tab. Unable to save your edits. Keep this screen open.',
        }),
      );
      return;
    }
  }
  const savedLocally = writeValidated(gameKey(user, gameId), snapshot);
  const writes = session?.writes ?? {};
  if (saveHead) saveHead.current = snapshot;
  if (user && saveHead) {
    sessions.set(saveHead, {
      head: snapshot,
      historyRevision: savedLocally ? snapshot.revision : historyRevision,
      activeRevision,
      writes,
    });
  }
  if (!user || ownsActiveSlot()) {
    if (!completed) {
      // Keep the last durable history revision in the active slot even
      // after acknowledgements trim the ordinary offline ancestry.
      saveGameState(
        !savedLocally && user && historyRevision && !ancestors.includes(historyRevision)
          ? { ...snapshot, ancestors: [...ancestors, historyRevision] }
          : snapshot,
      );
      const saved = saveHead && sessions.get(saveHead);
      if (
        user &&
        saved &&
        readValidated(activeKey(user), isValidGameData, null)?.revision ===
          snapshot.revision
      )
        saved.activeRevision = snapshot.revision;
    } else if (savedLocally) clearGameState();
  }
  window.dispatchEvent(
    new CustomEvent('runcount:local-save', { detail: { savedLocally, owner: user?.id } }),
  );
  if (!savedLocally) {
    try {
      const evt = new CustomEvent('appError', {
        detail: 'Unable to save game locally. Check storage settings.',
      });
      window.dispatchEvent(evt);
    } catch (dispatchError) {
      console.warn('Unable to dispatch local save warning', dispatchError);
    }
  }

  if (!user) return;

  try {
    await saveSnapshot(
      backend,
      user,
      snapshot,
      writes,
      savedLocally ? undefined : historyRevision,
    );
    if (completed && !savedLocally && ownsActiveSlot()) clearGameState();
  } catch (err) {
    // SaveStatus already shows pending uploads and offers a manual retry.
    if (savedLocally && !(err instanceof GameConflictError)) return;
    console.error('Error saving game to cloud backend:', err);
    try {
      const evt = new CustomEvent('appError', {
        detail:
          err instanceof GameConflictError
            ? err.message
            : 'Game could not be saved. Keep this screen open.',
      });
      window.dispatchEvent(evt);
    } catch (dispatchError) {
      console.warn('Unable to dispatch cloud save warning', dispatchError);
    }
  }
};

export const useGameSave = ({
  backend,
  user,
  saveGameState,
  clearGameState,
  matchStartTime,
  matchEndTime,
}: UseGameSaveArgs) => {
  const saveHead = useRef<GameData | null>(null);
  const persistGame = async (
    gameId: string,
    players: Player[],
    actions: GameAction[],
    completed: boolean,
    winnerId: WinnerId,
    startTime?: string,
    endTime?: string,
  ) => {
    await persistGameHelper({
      saveHead,
      backend,
      user,
      saveGameState,
      clearGameState,
      matchStartTime: startTime || matchStartTime,
      matchEndTime: endTime || matchEndTime,
      gameId,
      players,
      actions,
      completed,
      winner_id: winnerId,
    });
  };

  return { persistGame };
};

export default useGameSave;
