import { expect, test } from '../setup';

import { recordMiss, startNewGame } from './helpers';

import type { GameData } from '../../src/types/game';

test('corrects an earlier turn, syncs, reloads, undoes and replays through History', async ({
  page,
}) => {
  const writes: GameData[] = [];
  await page.addInitScript(() =>
    localStorage.setItem(
      'runcount.auth.tokens',
      JSON.stringify({
        idToken: 'mock-id-token',
        accessToken: 'mock-access-token',
        expiresAt: Date.now() + 3600000,
      }),
    ),
  );
  await page.route('https://api.example.test/**', async (route) => {
    if (route.request().method() === 'PUT') writes.push(route.request().postDataJSON());
    const game = writes.at(-1);
    await route.fulfill({ json: { game, games: game ? [game] : [] } });
  });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await startNewGame(page, { breakingPlayerIndex: 1 });
  await expect.poll(() => writes.at(-1)?.breakingPlayerId).toBe(1);
  const opening = writes.at(-1)!;
  await click('Change breaker');
  await click('Alice');
  await click('Confirm');
  await expect.poll(() => writes.at(-1)?.breakingPlayerId).toBe(0);
  expect(writes.at(-1)).toMatchObject({
    id: opening.id,
    startTime: opening.startTime,
    actions: [],
    players: [{ innings: 1, pendingOpeningBreak: true }, { innings: 0 }],
  });
  await page.reload();
  await recordMiss(page, 12);
  await recordMiss(page, 9);
  await expect.poll(() => writes.at(-1)?.actions.length).toBe(2);
  const original = writes.at(-1)!;
  expect(original.breakingPlayerId).toBe(0);
  expect(original.actions[0].playerId).toBe(0);
  expect(original.players[0].pendingOpeningBreak).toBeUndefined();
  const edit = async () => {
    await click('Correct a score');
    await click('Previous entry');
    await page.getByLabel('Balls left after this shot').selectOption('11');
    await expect(page.getByText('Alice 3 → 4')).toBeVisible();
    await expect(page.getByText('Bob 3 → 2')).toBeVisible();
  };
  await click('Innings');
  await edit();
  await page.getByLabel('Balls left after this shot').selectOption('8');
  await expect(page.getByRole('alert')).toContainText('Entry 2');
  await expect(page.getByRole('button', { name: 'Apply correction' })).toBeDisabled();
  await click('Cancel');
  expect(writes.at(-1)).toEqual(original);
  await edit();
  await click('Apply correction');
  await expect.poll(() => writes.at(-1)?.actions[0]?.ballsOnTable).toBe(11);
  expect(writes.at(-1)).toMatchObject({
    id: original.id,
    owner_id: 'mock-user-1',
    turnStartTime: original.turnStartTime,
    actions: [{ ...original.actions[0], ballsOnTable: 11 }, original.actions[1]],
    players: [
      { score: 4, highRun: 4 },
      { score: 2, highRun: 2 },
    ],
  });
  await page.reload();
  await expect(page.getByTestId('player-score-0')).toHaveText('4');
  await expect(page.getByTestId('player-score-1')).toHaveText('2');
  await click('Undo last action');
  await expect(page.getByTestId('player-score-1')).toHaveText('0');
  await expect.poll(() => writes.at(-1)?.actions.length).toBe(1);
  expect(writes.at(-1)?.actions[0].ballsOnTable).toBe(11);
  await recordMiss(page, 9);
  await recordMiss(page, 8);
  await click('End Game');
  await page.getByRole('button', { name: 'End Game', exact: true }).last().click();
  await expect(page.getByTestId('game-summary-panel')).toBeVisible();
  const chart = page.getByRole('region', { name: 'Score progression' });
  await expect(chart).toContainText('Alice 5');
  await expect(chart).toContainText('Bob 2');
  await click('Game Summary');
  await page.getByRole('button', { name: /View game from/ }).click();
  const count = writes.length;
  for (const width of [375, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    await expect(chart).toBeVisible();
    await expect
      .poll(() => chart.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
  }
  await chart.getByRole('button', { name: /Alice best run 4/ }).click();
  await expect(chart).toContainText('Alice 4');
  await chart.getByLabel('Inspect scoring entry').selectOption('0');
  await expect(chart).toContainText('Alice 0');
  await click('Replay game');
  const replay = page.getByRole('region', { name: 'Game replay' });
  await expect(replay).toContainText('Alice 4');
  await click('Next entry');
  await expect(replay).toContainText('Bob 2');
  await click('Next entry');
  await expect(replay).toContainText('Alice 5');
  await expect(replay.getByLabel('Jump to inning')).toHaveValue('2');
  await replay.getByLabel('Jump to inning').selectOption('1');
  await expect(replay).toContainText('Alice 4');
  await expect(page.getByText('Correct a score')).toHaveCount(0);
  await click('Close replay');
  expect(writes.length).toBe(count);
});
