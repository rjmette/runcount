import { act, render, screen, waitFor } from '@testing-library/react';

import { retryPending, syncStatus } from '../backend/gameWrites';
import { persistGameHelper } from '../hooks/useGameSave';
import { GameConflictError } from '../lib/awsApiClient';
import { createMockGameData } from '../testing/factories';

import { SaveStatus, useSaveStatus } from './SaveStatus';

import type { GameBackend } from '../backend/types';

const Status = ({
  backend,
  user,
  attentionOnly = false,
}: {
  backend: GameBackend;
  user: { id: string };
  attentionOnly?: boolean;
}) => (
  <SaveStatus
    state={useSaveStatus(backend, user)}
    showSaved
    attentionOnly={attentionOnly}
  />
);

describe('save notifications', () => {
  const onError = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    onError.mockClear();
    window.addEventListener('appError', onError);
  });

  afterEach(() => {
    window.removeEventListener('appError', onError);
    vi.restoreAllMocks();
  });

  function setup(error: Error) {
    const user = { id: 'offline-player' };
    const saveGame = vi.fn().mockRejectedValue(error);
    const backend = { saveGame } as unknown as GameBackend;
    const game = createMockGameData({ id: crypto.randomUUID() });
    render(<Status user={user} backend={backend} attentionOnly />);
    const saveHead = { current: null };
    const saveTurn = () =>
      act(async () => {
        await persistGameHelper({
          saveHead,
          backend,
          user,
          gameId: game.id,
          players: game.players,
          actions: game.actions,
          completed: false,
          winner_id: null,
          saveGameState: vi.fn(),
          clearGameState: vi.fn(),
        });
      });
    return { saveTurn, saveGame };
  }

  it('keeps one pending status without error toasts across offline turns', async () => {
    const { saveTurn, saveGame } = setup(new Error('offline'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await saveTurn();
    await saveTurn();
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('1 pending. Saved on device.');
    expect(screen.getByRole('button', { name: 'Retry sync' })).toBeEnabled();
    saveGame.mockResolvedValue(undefined);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(syncStatus({ id: 'offline-player' }).count).toBe(0);
  });

  it('still warns about a conflicting cloud revision', async () => {
    const { saveTurn } = setup(new GameConflictError('Game changed elsewhere'));
    await saveTurn();
    expect(screen.getByRole('status')).toHaveTextContent('Cloud conflict');
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ detail: 'Game changed elsewhere' }),
    );
  });

  it('still warns if neither the device nor the cloud can save', async () => {
    const { saveTurn } = setup(new Error('unreachable'));
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('Storage full');
    });
    await saveTurn();
    expect(screen.getByRole('alert')).toHaveTextContent('Device save failed');
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: 'Game could not be saved. Keep this screen open.',
      }),
    );
  });
});

it('recovers an offline finish for the same account on reconnect without duplicate submissions', async () => {
  localStorage.clear();
  const user = { id: 'a' };
  const saveGame = vi.fn().mockRejectedValue(new Error('offline'));
  const backend = { saveGame } as unknown as GameBackend;
  const game = createMockGameData({ completed: true, winner_id: 0 });
  await persistGameHelper({
    players: game.players,
    actions: game.actions,
    completed: true,
    winner_id: 0,
    gameId: game.id,
    backend,
    user,
    saveGameState: vi.fn(),
    clearGameState: vi.fn(),
  });
  const revision = saveGame.mock.calls[0][0].revision;
  await retryPending(backend, { id: 'b' });
  expect(saveGame).toHaveBeenCalledTimes(1);
  render(<Status user={user} backend={backend} />);
  await screen.findByRole('button', { name: 'Retry sync' });
  await waitFor(() => expect(saveGame).toHaveBeenCalledTimes(2));
  saveGame.mockResolvedValue(undefined);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
  });
  expect(await screen.findByText('Synced')).toBeInTheDocument();
  expect(saveGame).toHaveBeenCalledTimes(3);
  expect(saveGame.mock.calls[2][0]).toMatchObject({
    revision,
    completed: true,
    winner_id: 0,
  });
  expect(syncStatus(user).count).toBe(0);
});
