import { act, render, screen, waitFor } from '@testing-library/react';

import { retryPending, syncStatus } from '../backend/gameWrites';
import { persistGameHelper } from '../hooks/useGameSave';
import { createMockGameData } from '../testing/factories';

import { SaveStatus } from './SaveStatus';

import type { GameBackend } from '../backend/types';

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
  render(<SaveStatus user={user} backend={backend} showSaved />);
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
