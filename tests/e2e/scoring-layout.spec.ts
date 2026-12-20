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
