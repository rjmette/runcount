import { expect, test } from '../setup';

import type { Page } from '@playwright/test';

const createPlayer = (id: number, name: string, score: number, targetScore = 75) => ({
  id,
  name,
  score,
  innings: 0,
  highRun: score,
  fouls: 0,
  consecutiveFouls: 0,
  safeties: 0,
  missedShots: 0,
  targetScore,
});

const gameHistory = [
  {
    id: 'game-alice-charlie',
    date: '2026-04-10T18:00:00.000Z',
    players: [createPlayer(1, 'Alice', 75), createPlayer(2, 'Charlie', 62)],
    winner_id: 1,
    completed: true,
    actions: [],
    deleted: false,
  },
  {
    id: 'game-alice-bob',
    date: '2026-04-02T18:00:00.000Z',
    players: [createPlayer(1, 'Alice', 60), createPlayer(2, 'Bob', 75)],
    winner_id: 2,
    completed: true,
    actions: [],
    deleted: false,
  },
  {
    id: 'game-dana-eli',
    date: '2026-03-20T18:00:00.000Z',
    players: [createPlayer(1, 'Dana', 30), createPlayer(2, 'Eli', 28)],
    winner_id: null,
    completed: false,
    actions: [],
    deleted: false,
  },
];

const seedLocalHistory = async (page: Page, games: unknown[]) => {
  await page.addInitScript((seedGames) => {
    for (const game of seedGames) {
      const id = (game as { id: string }).id;
      localStorage.setItem(`guest:runcount_game_${id}`, JSON.stringify(game));
    }
  }, games);
};

test.describe('Game history enhancements', () => {
  test('filters, sorts, visualizes, and exports game history', async ({ page }) => {
    await seedLocalHistory(page, gameHistory);

    await page.goto('/');
    await page.evaluate(() => window.dispatchEvent(new Event('switchToHistory')));

    await expect(page.getByRole('heading', { name: 'Game History' })).toBeVisible();
    await expect(page.getByTestId('game-history-count')).toHaveText('3');

    // Date range + sort live behind the range control / filter sheet.
    await page.getByRole('button', { name: 'Date range' }).click();
    await page.getByLabel('From', { exact: true }).fill('2026-04-01');
    await page.getByLabel('To', { exact: true }).fill('2026-04-30');
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByLabel('Opponent', { exact: true }).fill('char');

    await expect(page.getByText('Showing 1 of 3 games')).toBeVisible();
    await expect(page.getByText('Charlie')).toBeVisible();
    await expect(page.getByText('Bob')).toBeHidden();
    await expect(page.getByText('Dana')).toBeHidden();

    await page.getByLabel('Opponent', { exact: true }).fill('');
    await page.getByLabel('Sort', { exact: true }).selectOption('total-score-desc');

    const visibleGameCards = page.getByTestId('game-list-item').filter({
      hasText: /Alice|Bob|Charlie/,
    });
    await expect(visibleGameCards.first()).toContainText('Charlie');

    // Exports live in the filter sheet.
    await page.getByRole('button', { name: 'Date range' }).click();

    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toBe('runcount-game-history.csv');

    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toBe('runcount-game-history.json');
  });
});

test('reviews and deletes only the confirmed undecided match', async ({ page }) => {
  await seedLocalHistory(page, [
    ...gameHistory,
    { ...gameHistory[2], id: 'stopped', completed: true },
  ]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Game' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('switchToHistory')));
  await page.getByRole('button', { name: 'Undecided' }).click();
  const cards = page.getByTestId('game-list-item');
  await expect(cards).toHaveCount(1);
  const openDelete = async () => {
    await cards.getByRole('button', { name: /Game options/ }).click();
    await page.getByRole('menuitem', { name: /Delete game/ }).click();
  };
  await openDelete();
  const dialog = page.getByRole('dialog', { name: 'Delete Game' });
  await expect(dialog).toContainText('Dana 30 vs Eli 28');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(cards).toHaveCount(1);
  await openDelete();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(cards).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(cards).toHaveCount(3);
  await expect(page.getByText('Dana')).toBeVisible();
});
