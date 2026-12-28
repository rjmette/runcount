import { expect, test } from '../setup';

import { startNewGame } from './helpers';

import type { Page } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true });

async function checkBoard(page: Page, shooter: string) {
  const active = page.getByTestId('player-card').filter({ hasText: 'At table' });
  await expect(active.getByRole('heading', { name: shooter })).toBeInViewport({
    ratio: 1,
  });
  await expect(active.getByText('At table')).toBeInViewport({ ratio: 1 });
  for (const id of ['player-score-0', 'player-score-1'])
    await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });

  // A tap auto-scrolls. Check the untouched layout and hit targets first.
  for (const name of ['Miss', 'Safety', 'Foul', 'Rack']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const target = await button.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        width,
        height,
        uncovered: el.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
      };
    });
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.uncovered).toBe(true);
  }
}

async function score(page: Page, action: string, remaining: number) {
  await page.getByRole('button', { name: action, exact: true }).tap();
  const picker = page.getByTestId('balls-on-table-modal');
  const ball = picker.getByRole('button', { name: String(remaining), exact: true });
  await expect(ball).toBeInViewport({ ratio: 1 });
  await ball.tap();
  await expect(picker).toBeHidden();
}

for (const [device, width, height] of [
  ['phone', 375, 667],
  ['large phone', 390, 844],
  ['iPad', 768, 1024],
] as const) {
  test(
    device + ' keeps scoring controls reachable through rotation',
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await startNewGame(page);
      await checkBoard(page, 'Alice');
      await score(page, 'Rack', 1);
      await expect(page.getByTestId('player-score-0')).toHaveText('14');
      await page.setViewportSize({ width: height, height: width });
      await checkBoard(page, 'Alice');
      await expect(page.getByTestId('player-score-0')).toHaveText('14');
      await score(page, 'Miss', 15);
      await checkBoard(page, 'Bob');
      await page.setViewportSize({ width, height });
      await checkBoard(page, 'Bob');
      await score(page, 'Safety', 15);
      await checkBoard(page, 'Alice');
    },
  );
}

test('landscape phone keeps scoring clear of the notch and home indicator', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await startNewGame(page);
  await page.addStyleTag({
    content:
      ':root { --safe-area-inset-left:47px; --safe-area-inset-right:47px; --safe-area-inset-bottom:21px; }',
  });
  await checkBoard(page, 'Alice');
  const actions = page.getByRole('button', { name: /^(Miss|Safety|Foul|Rack)$/ });
  for (const button of await actions.all()) {
    const rect = await button.boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(47);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(844 - 47);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(390 - 21);
  }
  await score(page, 'Rack', 1);
  await score(page, 'Foul', 15);
  await checkBoard(page, 'Bob');
});

for (const [device, width, height, breaker] of [
  ['phone', 390, 844, 1],
  ['tablet', 768, 1024, 0],
] as const) {
  const players = ['Alice', 'Bob'];
  for (const decision of ['accept', 'repeat'] as const) {
    const repeat = decision === 'repeat';
    const balls = repeat ? 15 : 14;
    const shooter = repeat ? breaker : 1 - breaker;
    const inning = !repeat && breaker === 1 ? 2 : 1;
    test(`${device} restores clocks and the ${decision} decision through reload and undo`, async ({
      page,
    }) => {
      const start = Date.UTC(2026, 0, 1, 12);
      await page.clock.setFixedTime(start);
      await page.setViewportSize({ width, height });
      await startNewGame(page, { breakingPlayerIndex: breaker ? 0 : 1 });
      await page.getByRole('button', { name: 'Change breaker' }).tap();
      await page.getByRole('button', { name: players[breaker] }).tap();
      await page.getByRole('button', { name: 'Confirm' }).tap();
      await checkBoard(page, players[breaker]);
      await page.getByRole('button', { name: 'Foul', exact: true }).tap();
      await page.getByRole('button', { name: /Illegal Break/ }).tap();
      await page
        .getByTestId('balls-on-table-modal')
        .getByRole('button', { name: '14' })
        .tap();
      const dismiss = page.getByTestId('alert-modal').getByRole('button', { name: 'OK' });
      await dismiss.tap();
      const prompt = page.getByRole('heading', { name: 'Foul on the Break' });
      await expect(prompt).toBeVisible();
      await expect(page.getByRole('button', { name: 'Change breaker' })).toHaveCount(0);
      await page.reload();
      await expect(prompt).toBeVisible();
      await expect(page.getByRole('button', { name: 'Change breaker' })).toHaveCount(0);

      // Separate match and turn start times so a fallback to either clock fails.
      await page.clock.setFixedTime(start + 60000);
      if (decision === 'accept') {
        await page.getByRole('button', { name: 'Accept the table as-is' }).tap();
      } else {
        await page
          .getByRole('button', { name: `Require ${players[breaker]} to break again` })
          .tap();
        await dismiss.tap();
      }
      const checkDecision = async () => {
        await checkBoard(page, players[shooter]);
        await expect(prompt).toBeHidden();
        await expect(page.getByTestId('player-score-' + breaker)).toHaveText('-1');
        await expect(page.getByTestId('bot-indicator')).toHaveText(String(balls));
        await expect(page.getByText('Inning ' + inning, { exact: true })).toBeVisible();
        await expect(page.getByText('Re-Break', { exact: true })).toHaveCount(
          repeat ? 1 : 0,
        );
      };
      await checkDecision();
      await page.setViewportSize({ width: height, height: width });
      await page.clock.setFixedTime(start + 97000);
      await page.reload();
      await checkDecision();
      await expect(page.getByTestId('turn-timer')).toHaveText('00:37');
      await expect(page.getByText('00:01:37', { exact: true })).toBeVisible();

      await score(page, 'Miss', balls);
      await checkBoard(page, players[1 - shooter]);
      await expect(page.getByTestId('turn-timer')).toHaveText('00:00');
      await page.getByRole('button', { name: 'Undo last action' }).tap();
      await checkDecision();
      await page.reload();
      await checkDecision();
      await page.getByRole('button', { name: 'End Game', exact: true }).tap();
      await expect(page.getByRole('heading', { name: 'End Game?' })).toBeVisible();
      await page.getByRole('button', { name: 'End Game', exact: true }).last().tap();
      await expect(page.getByTestId('game-summary-panel')).toBeVisible();
    });
  }
}

for (const breaker of [0, 1] as const) {
  test(
    'changes the opening break from player ' + (breaker + 1) + ' until the first event',
    async ({ page, context }) => {
      const start = Date.UTC(2026, 0, 1, 12);
      await page.clock.setFixedTime(start);
      const names = ['Alice', 'Bob'];
      const portrait = { width: 375, height: 667 };
      const landscape = { width: 667, height: 375 };
      await page.setViewportSize(breaker ? landscape : portrait);
      await startNewGame(page, { breakingPlayerIndex: breaker, playerOneTarget: 60 });
      const button = page.getByRole('button', { name: 'Change breaker' });
      const dialog = page.getByRole('dialog', { name: 'Who breaks?' });
      const change = async (from: number) => {
        await checkBoard(page, names[from]);
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await button.tap();
        await expect(
          dialog.getByRole('button', { name: names[from], pressed: true }),
        ).toBeVisible();
        const confirm = dialog.getByRole('button', { name: 'Confirm' });
        await expect(confirm).toBeDisabled();
        await dialog.getByRole('button', { name: names[1 - from] }).tap();
        await expect(confirm).toBeInViewport({ ratio: 1 });
        await confirm.tap();
        await checkBoard(page, names[1 - from]);
      };
      await button.tap();
      await dialog.getByRole('button', { name: names[1 - breaker] }).tap();
      await dialog.getByRole('button', { name: 'Cancel' }).tap();
      await context.setOffline(true);
      await page.clock.setFixedTime(start + 30000);
      await change(breaker);
      await change(1 - breaker);
      await change(breaker);
      await context.setOffline(false);
      await page.setViewportSize(breaker ? portrait : landscape);
      await page.clock.setFixedTime(start + 41000);
      await page.reload();
      await checkBoard(page, names[1 - breaker]);
      await expect(page.getByTestId('turn-timer')).toHaveText('00:11');
      await expect(page.getByText('00:00:41', { exact: true })).toBeVisible();
      await expect(button).toBeVisible();
      await score(page, breaker ? 'Safety' : 'Rack', breaker ? 14 : 1);
      await expect(button).toHaveCount(0);
      await expect(page.getByTestId('player-score-' + (1 - breaker))).toHaveText(
        breaker ? '1' : '14',
      );
      await page.getByRole('button', { name: 'Undo last action' }).tap();
      await checkBoard(page, names[1 - breaker]);
      await expect(button).toHaveCount(0);
      await page.reload();
      await checkBoard(page, names[1 - breaker]);
      await expect(button).toHaveCount(0);
    },
  );
}

test('a stale chooser cannot replace another tab’s first event', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startNewGame(page);
  await page.getByRole('button', { name: 'Change breaker' }).tap();
  await page.getByRole('button', { name: 'Bob' }).tap();
  const stale = await page.evaluate(
    () => localStorage.getItem('guest:runcount_active_game')!,
  );
  const other = await context.newPage();
  await other.goto('/');
  await score(other, 'Miss', 14);
  await page.getByRole('button', { name: 'Confirm' }).tap();
  await expect(page.getByText(/This match changed/)).toBeVisible();
  // Simulate interruption between history and active writes.
  await page.evaluate(
    (value) => localStorage.setItem('guest:runcount_active_game', value),
    stale,
  );
  await page.reload();
  await checkBoard(page, 'Bob');
  await expect(page.getByTestId('player-score-0')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Change breaker' })).toHaveCount(0);
});

test('tablet landscape keeps the full toolbar tappable as browser height changes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'runcount.auth.mock-user',
      JSON.stringify({
        id: 'mock-user-1',
        email: 'pool'.repeat(15) + '@' + 'example'.repeat(8) + '.test',
      }),
    ),
  );
  await page.route('https://api.example.test/**', (route) =>
    route.fulfill({ json: { games: [] } }),
  );
  await startNewGame(page);
  await score(page, 'Miss', 12);
  await page.addStyleTag({
    content:
      ':root { --safe-area-inset-top:24px; --safe-area-inset-bottom:20px; --safe-area-inset-left:16px; --safe-area-inset-right:16px; }',
  });
  const undo = page.getByRole('button', { name: 'Undo last action' });
  for (const [width, height] of [
    [1024, 768],
    [1180, 820],
    [1024, 640],
    [1024, 560],
  ]) {
    await page.setViewportSize({ width, height });
    await checkBoard(page, 'Bob');

    await expect(page.getByTestId('player-score-0')).toHaveText('3');
    await expect(page.getByTestId('turn-timer')).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => [scrollX, scrollY, document.documentElement.scrollWidth]),
    ).toEqual([0, 0, width]);
    const header = await page.getByRole('banner').boundingBox();
    expect(header!.height).toBeLessThanOrEqual(56);
    for (const name of [
      'Open profile menu',
      'Innings',
      'Undo last action',
      'End Game',
      'Show help',
    ]) {
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeEnabled();
      const rect = await button.evaluate((el) => {
        const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
        const x = left + width / 2;
        return {
          left,
          top,
          right,
          bottom,
          width,
          height,
          clear: [top + 3, top + height / 2, bottom - 3].every((y) =>
            el.contains(document.elementFromPoint(x, y)),
          ),
        };
      });
      expect(rect.left).toBeGreaterThanOrEqual(16);
      expect(rect.right).toBeLessThanOrEqual(width - 16);
      expect(rect.top).toBeGreaterThanOrEqual(24);
      expect(rect.bottom).toBeLessThanOrEqual(height - 20);
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
      expect(rect.clear).toBe(true);
    }
  }
  // Exercise the native stylesheet's fixed toolbar override without a native bridge.
  await page
    .locator('[data-scoring]')
    .evaluate((el) => el.setAttribute('data-native', 'true'));

  await expect(page.locator('.rc-toolbar')).toHaveCSS('position', 'static');
  await expect(undo).toBeInViewport({ ratio: 1 });
  const box = await undo.boundingBox();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await checkBoard(page, 'Alice');
  await expect(page.getByTestId('player-score-0')).toHaveText('0');
  await page.setViewportSize({ width: 1024, height: 280 });
  const end = page.getByRole('button', { name: 'End Game', exact: true });
  await expect(end).not.toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(end).toBeInViewport({ ratio: 1 });
  await page
    .locator('[data-scoring]')
    .evaluate((el) => el.removeAttribute('data-native'));
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkBoard(page, 'Alice');
});
