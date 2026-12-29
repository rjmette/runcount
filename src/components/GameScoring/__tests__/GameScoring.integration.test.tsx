import React from 'react';

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import GameScoring from '..';
import { deviceGames } from '../../../backend/gameWrites';
import { gameKey } from '../../../utils/gameStorage';
import { writeValidated } from '../../../utils/storage';

import type * as GamePersistContextModule from '../../../context/GamePersistContext';

vi.mock('../../../context/GamePersistContext', async () => {
  const actual = await vi.importActual<typeof GamePersistContextModule>(
    '../../../context/GamePersistContext',
  );
  return {
    ...actual,
    useGamePersist: () => ({
      saveGameState: vi.fn(),
      getGameState: () => null,
      clearGameState: vi.fn(),
      saveGameSettings: vi.fn(),
      getGameSettings: vi.fn(),
      hasActiveGame: false,
    }),
  };
});

const backend = {
  saveGame: vi.fn(async () => undefined),
  deleteGame: vi.fn(async () => undefined),
} as any;

describe('GameScoring integration', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
  });

  const renderSignedIn = () => {
    const user = { id: 'scorer' };
    const setGameId = vi.fn();
    const finishGame = vi.fn();
    const scoring = (id: string | null) => (
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={id}
        setGameId={setGameId}
        finishGame={finishGame}
        backend={backend}
        user={user}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />
    );
    const { rerender } = render(scoring(null));
    const [original] = deviceGames(user);
    rerender(scoring(original.id));
    return { original, user, finishGame, setGameId };
  };

  test('keeps the current snapshot on offline failure and retries only its deletion', async () => {
    backend.deleteGame.mockRejectedValueOnce(new Error('offline'));
    const { original, user, finishGame } = renderSignedIn();
    const past = { ...original, id: 'past', completed: true };
    writeValidated(gameKey(user, past.id), past);
    const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
    await click('End Game');
    await click('Discard Game');
    expect(backend.deleteGame).not.toHaveBeenCalled();
    await click('Discard Game');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Couldn’t confirm removal',
    );
    expect(finishGame).not.toHaveBeenCalled();
    expect(deviceGames(user)).toContainEqual(original);
    await click('Discard Game');
    await waitFor(() => expect(finishGame).toHaveBeenCalledWith('setup'));
    expect(backend.deleteGame.mock.calls).toEqual([[original.id], [original.id]]);
    expect(deviceGames(user)).toEqual([past]);
  });

  test('refuses to discard a newer version from another tab', async () => {
    const { original, user, finishGame } = renderSignedIn();
    const newer = { ...original, revision: 'other-tab' };
    writeValidated(gameKey(user, original.id), newer);
    for (const name of ['End Game', 'Discard Game', 'Discard Game'])
      await userEvent.click(screen.getByRole('button', { name }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This game changed');
    expect(backend.deleteGame).not.toHaveBeenCalled();
    expect(finishGame).not.toHaveBeenCalled();
    expect(deviceGames(user)).toEqual([newer]);
  });

  test('opens the device copy in the summary when a stale tab finishes', async () => {
    const { original, user, finishGame, setGameId } = renderSignedIn();
    writeValidated(gameKey(user, original.id), { ...original, revision: 'other-tab' });

    await userEvent.click(screen.getByRole('button', { name: 'End Game' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save to History' }));

    const draft = deviceGames(user).find((game) => game.conflictOf === original.id);
    expect(draft?.completed).toBe(true);
    expect(setGameId).toHaveBeenLastCalledWith(draft?.id);
    expect(finishGame).toHaveBeenCalledTimes(1);
  });

  test('renders two players and allows opening Balls On Table flow', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    // Player cards should render
    await waitFor(() => {
      expect(screen.getAllByTestId('player-card').length).toBe(2);
    });
  });

  test('logs Player 2 as the acting player when Player 2 breaks', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={1}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Miss$/i }));
    await userEvent.click(await screen.findByRole('button', { name: '15' }));
    await userEvent.click(screen.getByRole('button', { name: /Innings/i }));

    const rows = await screen.findAllByRole('row');
    const firstDataRow = rows[1];

    expect(within(firstDataRow).getByText('Bob')).toBeInTheDocument();
    expect(within(firstDataRow).getByText('Miss')).toBeInTheDocument();
  });

  test('shows the break-foul penalty chooser only on the opening break', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Foul$/i }));

    expect(await screen.findByText('Break Foul Penalty')).toBeInTheDocument();
    expect(screen.queryByTestId('balls-on-table-modal')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    await userEvent.click(screen.getByRole('button', { name: /^Miss$/i }));
    await userEvent.click(await screen.findByRole('button', { name: '15' }));

    await userEvent.click(screen.getByRole('button', { name: /^Foul$/i }));

    expect(await screen.findByTestId('balls-on-table-modal')).toBeInTheDocument();
    expect(screen.queryByText('Break Foul Penalty')).not.toBeInTheDocument();
  });

  test('supports the illegal-break flow on the opening shot', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Foul$/i }));
    await userEvent.click(
      await screen.findByRole('button', { name: /Illegal Break \(-2 points\)/i }),
    );
    await userEvent.click(await screen.findByRole('button', { name: '15' }));

    expect(await screen.findByText('Foul on the Break')).toBeInTheDocument();
    expect(
      screen.getByText('Alice has fouled on the opening break.'),
    ).toBeInTheDocument();
  });

  test('opens in-game help with straight pool guidance', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /show help/i }));

    expect(await screen.findByText('14.1 Straight Pool Help')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Balls on Table\. When a turn ends, enter how many object balls remain/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Balls Per Inning/i)).toBeInTheDocument();

    // Scoring summary + link to the official ruleset
    expect(screen.getByText(/Scoring at a glance/i)).toBeInTheDocument();
    const rulesLink = screen.getByRole('link', { name: /WPA Official Rules of Play/i });
    expect(rulesLink).toHaveAttribute('href', 'https://wpapool.com/rules-of-play/');
  });

  test('does not offer fewer than two balls in the BOT dialog', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Miss$/i }));

    expect(await screen.findByRole('button', { name: '2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '0' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '1' })).not.toBeInTheDocument();
  });

  test('offers zero or one after tapping Rack with two balls on the table', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 100, Bob: 100 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Miss$/i }));
    await userEvent.click(await screen.findByRole('button', { name: '2' }));

    await userEvent.click(screen.getByRole('button', { name: /Rack/i }));

    expect(await screen.findByRole('button', { name: '0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '2' })).not.toBeInTheDocument();
  });

  test('opens Rack flow at any ball count (no rack-point gating)', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 100, Bob: 100 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /^Miss$/i }));
    await userEvent.click(await screen.findByRole('button', { name: '5' }));

    const rackButton = screen.getByRole('button', { name: /Rack/i });
    expect(rackButton).toBeEnabled();

    await userEvent.click(rackButton);
    // The shooter can re-rack at any time; a new rack always offers the rack
    // endings (1 = left the break ball, 0 = cleared all), never 2+.
    expect(await screen.findByTestId('balls-on-table-modal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '5' })).not.toBeInTheDocument();
  });

  test('shows BOT in a dedicated status strip above the action buttons', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={15}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    expect(screen.getByTestId('bot-indicator')).toHaveAttribute(
      'aria-label',
      'Balls on Table: 15',
    );
    expect(screen.queryByTestId('match-timer-bot')).not.toBeInTheDocument();
  });

  test('shows running turn timer without limit badge when shot clock is off', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={null}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    expect(await screen.findByTestId('turn-timer')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Shot clock set to/i)).not.toBeInTheDocument();
  });

  test('shows the configured shot clock duration when enabled', async () => {
    render(
      <GameScoring
        players={['Alice', 'Bob']}
        playerTargetScores={{ Alice: 5, Bob: 5 }}
        gameId={null}
        setGameId={() => {}}
        finishGame={() => {}}
        backend={backend}
        user={null}
        breakingPlayerId={0}
        shotClockSeconds={35}
        matchStartTime={null}
        matchEndTime={null}
        setMatchStartTime={() => {}}
        setMatchEndTime={() => {}}
        turnStartTime={null}
        setTurnStartTime={() => {}}
        ballsOnTable={15}
        setBallsOnTable={() => {}}
      />,
    );

    expect(
      await screen.findByLabelText('Shot clock set to 35 seconds'),
    ).toHaveTextContent('35s');
  });
});
