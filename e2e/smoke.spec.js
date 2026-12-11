import { test, expect } from '@playwright/test';

test('loads blueprint, checks sidebar clearance, traverses via keyboard, runs simulation at 4.0x, and previews Ghost Diff', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');

  // 1. Wait for workspace hydration, load Distributed E-Commerce Core deterministically,
  //    and verify leftmost node clears left floating sidebar (>= 220px)
  await expect(page.getByLabel('Active workspace')).not.toBeEmpty();
  await page.getByRole('button', { name: /Distributed E-Commerce Core/i }).click();

  const clientNode = page.locator('[data-node-id="node-client"]');
  await expect(clientNode).toBeVisible();
  const box = await clientNode.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(220);

  // Verify Zoom In / Reset 100% buttons work cleanly
  await page.getByLabel('Zoom in').click();
  await page.getByRole('button', { name: /click to reset to 100%/i }).click();
  await expect(page.getByRole('button', { name: /Zoom 100%, click to reset to 100%/i })).toBeVisible();
  await page.getByLabel('Fit view').click();

  // 2. Topological keyboard traversal (ArrowRight from empty -> node-client -> node-lb)
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Node configuration inspector')).toContainText('Global Clients');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Node configuration inspector')).toContainText('Edge Load Balancer');

  // 3. Load Flash Sale Spike blueprint and click Simulate
  await page.getByRole('button', { name: /Flash Sale Spike/i }).click();
  await page.getByTestId('simulate-btn').click();
  await expect(page.locator('.telemetry-dock')).toBeVisible();

  // 4. Set Traffic multiplier slider to 4.0x
  const slider = page.getByLabel('Traffic multiplier');
  await slider.fill('4');

  // 5. Assert bottleneck alert in telemetry dock, ARIA live status announcement, and ✨ Auto-Fix button
  await expect(page.locator('.telemetry-dock').getByText(/Bottleneck/i)).toBeVisible();
  await expect(page.getByTestId('aria-live-telemetry')).toContainText(/Warning:/);

  const autoFixBtn = page.getByRole('button', { name: /Auto-Fix/i });
  await expect(autoFixBtn).toBeVisible();

  // 6. Hover ✨ Auto-Fix to render translucent Ghost Diff node directly on canvas
  await autoFixBtn.hover();
  await expect(page.locator('.arch-node.is-ghost').first()).toBeVisible();

  expect(errors).toEqual([]);
});
