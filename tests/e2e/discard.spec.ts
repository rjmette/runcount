import { expect, test } from '../setup';

import { completeRack, startNewGame } from './helpers';

import type { GameData } from '../../src/types/game';

test('cancel preserves play and confirmed guest discard survives reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await startNewGame(page);
  await completeRack(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const storage = () => page.evaluate(() => JSON.stringify(localStorage));
  const before = await storage();
  await button('End Game').click();
  await page.getByRole('radio', { name: 'Bob' }).check();
  await button('Discard Game').click();
  await expect(button('Cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button('Discard Game')).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Bob' })).toBeChecked();
  await button('Cancel').click();
  expect(await storage()).toBe(before);
  await expect(page.getByTestId('player-score-0')).toHaveText('14');
  await button('End Game').click();
  await page.setViewportSize({ width: 844, height: 390 });
  await button('Discard Game').click();
  await button('Discard Game').click();
  await expect(button('Start Game')).toBeVisible();
  await page.reload();
  await expect(button('Start Game')).toBeVisible();
  expect(await storage()).not.toContain('runcount_active_game');
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter(
        (k) => k.startsWith('guest:runcount_game_') && !k.endsWith('settings'),
      ),
    ),
  ).toEqual([]);
});

test('discard waits for a winning upload and removes it from History and Trends', async ({
  page,
}) => {
  let game: GameData | undefined;
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const deleted: string[] = [];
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
    const request = route.request();
    if (request.method() === 'PUT') {
      game = request.postDataJSON();
      if (game?.completed) await delayed;
    }
    if (request.method() === 'DELETE') {
      deleted.push(request.url());
      game = undefined;
      return route.fulfill({ status: 204 });
    }
    await route.fulfill({ json: { game, games: game ? [game] : [] } });
  });
  await startNewGame(page, { playerOneTarget: 14 });
  await completeRack(page);
  await expect.poll(() => game?.completed).toBe(true);
  const id = game!.id;
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('Discard Game');
  await click('Discard Game');
  await expect(page.getByText('Discarding…')).toBeVisible();
  expect(deleted).toEqual([]);
  release();
  await expect(page.getByRole('button', { name: 'Start Game' })).toBeVisible();
  expect(deleted).toEqual(['https://api.example.test/games/' + id]);
  await page.reload();
  await click('History');
  await expect(page.getByText('No games yet')).toBeVisible();
  await click('Trends');
  await expect(page.getByText('No completed games yet')).toBeVisible();
  expect(game).toBeUndefined();
});
