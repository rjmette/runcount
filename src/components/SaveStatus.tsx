import { useEffect, useState } from 'react';

import { retryPending, syncEvent, syncStatus } from '../backend/gameWrites';

import type { GameBackend } from '../backend/types';
import type { AppUser } from '../types/auth';

export const useSaveStatus = (backend: GameBackend, user: AppUser | null) => {
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    const changed = (event: Event) => {
      const { owner, savedLocally } = (
        event as CustomEvent<{ owner?: string; savedLocally: boolean }>
      ).detail;
      if (owner === user?.id) setStorageFailed(!savedLocally);
    };
    window.addEventListener('runcount:local-save', changed);
    return () => window.removeEventListener('runcount:local-save', changed);
  }, [user]);
  const [status, setStatus] = useState(() => (user ? syncStatus(user) : null));
  useEffect(() => {
    if (!user) return;
    const refresh = () => setStatus(syncStatus(user));
    const retry = () => {
      void retryPending(backend, user);
      refresh();
    };
    window.addEventListener(syncEvent, refresh);
    window.addEventListener('online', retry);
    window.addEventListener('storage', refresh);
    retry();
    return () => {
      window.removeEventListener(syncEvent, refresh);
      window.removeEventListener('online', retry);
      window.removeEventListener('storage', refresh);
    };
  }, [backend, user]);
  return { storageFailed, status, user, backend };
};

export const SaveStatus = ({
  state: { storageFailed, status, user, backend },
  showSaved = false,
  attentionOnly = false,
}: {
  state: ReturnType<typeof useSaveStatus>;
  showSaved?: boolean;
  attentionOnly?: boolean;
}) => {
  if (storageFailed)
    return (
      <div role="alert" className="text-center text-sm">
        Device save failed. Check available storage.
      </div>
    );
  if (attentionOnly && (!status?.count || status.busy)) return null;
  if (!status?.count && !showSaved) return null;
  const label = !user
    ? 'Device only'
    : !status?.count
      ? 'Synced'
      : status.busy
        ? 'Syncing...'
        : status.conflict
          ? 'Cloud conflict. Local changes retained.'
          : status.count + ' pending. Saved on device.';
  return (
    <div
      className="text-center text-xs py-1 dark:text-gray-200"
      role="status"
      data-sync={
        !user
          ? 'guest'
          : !status?.count
            ? 'synced'
            : status.conflict
              ? 'conflict'
              : 'pending'
      }
    >
      <span>{label}</span>
      {user && status && status.count > 0 && !status.busy && (
        <button
          className="px-3 py-2 underline"
          onClick={() => void retryPending(backend, user)}
        >
          Retry sync
        </button>
      )}
    </div>
  );
};
