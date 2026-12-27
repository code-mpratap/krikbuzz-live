import { expect, test, type Page } from '@playwright/test';

const feed = (page: Page) => page.getByRole('region', { name: 'Ball by ball' }).getByRole('listitem');
const status = (page: Page) => page.getByRole('region', { name: 'Scoreboard' }).getByRole('status');
const open = async (page: Page) => {
  await page.goto('/?match=demo');
  await expect(status(page)).toHaveText('Live');
  await expect(feed(page).first()).toBeVisible();
};
/** On a phone each panel has its own tab. On a wide screen they are all visible. */
const show = async (page: Page, panel: 'Predict' | 'Chat') => {
  const tab = page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: panel });
  if (await tab.isVisible()) await tab.click();
};
const signUp = async (page: Page) => {
  const name = `Fan ${Math.random().toString(36).slice(2, 8)}`;
  await page.getByRole('button', { name: 'Log in' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create an account' }).click();
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Email').fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  await dialog.getByLabel('Password').fill(`pw-${Math.random()}-${Math.random()}`);
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog).toBeHidden();
  return name;
};

test('new balls appear by themselves, and the page fits the screen', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 2; i++) {
    const before = await feed(page).first().innerText();
    await expect.poll(() => feed(page).first().innerText(), { timeout: 8000 }).not.toBe(before);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('new balls do not move the chat while a fan is using it', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'on a phone the chat has its own tab');
  await page.setViewportSize({ width: 1280, height: 400 });
  await open(page);
  await expect.poll(() => feed(page).count(), { timeout: 40_000 }).toBeGreaterThan(8);
  const box = page.getByRole('log', { name: 'Messages' });
  // Reading down the list, with a ball at the top of the screen, is when the browser used to move the page.
  await feed(page).nth(4).evaluate((e) => scrollBy(0, e.getBoundingClientRect().top + 10));
  await page.waitForTimeout(300);
  const before = (await box.boundingBox())!.y;
  const first = await feed(page).first().innerText();
  await page.waitForTimeout(8000);
  expect(await feed(page).first().innerText()).not.toBe(first);
  expect(Math.abs((await box.boundingBox())!.y - before)).toBeLessThan(2);
  // Text for screen readers must stay inside the list's own box, or it stretches the page with empty space.
  expect(await feed(page).first().locator('.sr-only').evaluate((e) => !!(e as HTMLElement).offsetParent?.closest('ol'))).toBe(true);
});

test('a fan signs up and predicts an over once', async ({ page }) => {
  await open(page);
  await signUp(page);
  await show(page, 'Predict');
  const ranges = page.getByRole('group', { name: /^Runs in over/ });
  // Start just after an over begins, so that the next one cannot begin in the middle of this test.
  const over = await ranges.getAttribute('aria-label');
  await expect(ranges).not.toHaveAttribute('aria-label', over!, { timeout: 40_000 });
  await ranges.getByRole('button', { name: '6-10' }).click();
  await expect(page.getByText('You said 6-10. Good luck.')).toBeVisible();
  for (const range of await ranges.getByRole('button').all()) await expect(range).toBeDisabled();
  await expect(ranges.getByRole('button', { name: '6-10' })).toHaveAttribute('aria-pressed', 'true');
});

test('one fan reads what another writes', async ({ page, browser }, info) => {
  const { defaultBrowserType: _, ...device } = info.project.use as Record<string, unknown>;
  const other = await (await browser.newContext(device)).newPage();
  await Promise.all([open(page), open(other)]);
  const name = await signUp(page);
  await Promise.all([show(page, 'Chat'), show(other, 'Chat')]);
  const text = `Good over, number ${Math.floor(Math.random() * 1e6)}`;
  await page.getByLabel('Message', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  const seen = other.getByRole('log', { name: 'Messages' }).getByText(text);
  await expect(seen).toBeVisible();
  await expect(seen).toContainText(name);
  await other.context().close();
});

test('after losing the network, a fan gets every missed ball in order', async ({ page, context }) => {
  const seqs: number[] = [];
  const joins: string[] = [];
  let cut = () => {};
  let network = Promise.resolve();
  await page.routeWebSocket(/\/ws\?/, async (ws) => {
    await network;
    joins.push(ws.url());
    const server = ws.connectToServer();
    server.onMessage((m) => {
      const msg = JSON.parse(String(m));
      if (msg.type === 'ball') seqs.push(msg.seq);
      ws.send(m);
    });
    cut = () => { void server.close(); void ws.close({ code: 3001, reason: 'network lost' }); };
  });
  await open(page);
  await expect.poll(() => seqs.length).toBeGreaterThan(1);

  let restore = () => {};
  network = new Promise((r) => { restore = r; });
  await context.setOffline(true);
  cut();
  const last = seqs.at(-1)!;
  await expect(status(page)).toContainText('Offline');
  await page.waitForTimeout(9000); // At least three balls.
  expect(seqs.at(-1)).toBe(last);

  await context.setOffline(false);
  restore();
  await expect(status(page)).toHaveText('Live', { timeout: 15_000 });
  await expect.poll(() => seqs.at(-1)! - last).toBeGreaterThanOrEqual(3);
  expect(joins.at(-1)).toContain(`since=${last}`);
  expect(seqs).toEqual(seqs.map((_, i) => seqs[0] + i));
});

test('commentary changes to Hindi and stays that way', async ({ page }) => {
  await open(page);
  const hindi = page.getByRole('button', { name: 'हिंदी' });
  await hindi.click();
  await expect(feed(page).first()).toContainText(/[\u0900-\u097f]/);
  await page.reload();
  await expect(hindi).toHaveAttribute('aria-pressed', 'true');
  await expect(feed(page).first()).toContainText(/[\u0900-\u097f]/);
});

test('home leads to the live match, and a fan gets a fan dashboard but not the admin one', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Featured match' })).toContainText('Mumbai Meteors vs Chennai Comets');
  const name = await signUp(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: `${name}'s dashboard` })).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'This page is for admins' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New match' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Krikbuzz Live' }).click();
  await page.getByRole('link', { name: 'Watch ball by ball' }).click();
  await expect(status(page)).toHaveText('Live');
});

test('an admin lands on the admin dashboard and can pause a match', async ({ page }, info) => {
  test.skip(!!process.env.E2E_URL, 'needs the test admin');
  const match = info.project.name === 'phone' ? 'Jaipur Forts vs Lucknow Nawabs' : 'Bengaluru Chargers vs Hyderabad Falcons';
  await page.goto('/');
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('dialog').getByLabel('Email').fill('admin@example.com');
  await page.getByRole('dialog').getByLabel('Password').fill('e2e-admin-only');
  await page.getByRole('dialog').getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Admin dashboard' })).toBeVisible();
  await page.getByRole('button', { name: `Pause ${match}` }).click();
  await page.getByRole('button', { name: `Start ${match}` }).click();
  await expect(page.getByRole('button', { name: `Pause ${match}` })).toBeVisible();
  await page.getByRole('button', { name: 'New match' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'New match' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Featured match' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('two tabs of one browser can hold two different logins', async ({ page, context }) => {
  await page.goto('/');
  const first = await signUp(page);
  const other = await context.newPage();
  await other.goto('/dashboard');
  await expect(other.getByRole('heading', { name: `${first}'s dashboard` })).toBeVisible(); // A new tab starts with the latest login.
  await other.getByRole('button', { name: 'Log out' }).click();
  const second = await signUp(other);
  await expect(other.getByRole('heading', { name: `${second}'s dashboard` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: `${first}'s dashboard` })).toBeVisible();
  await other.reload();
  await expect(other.getByRole('heading', { name: `${second}'s dashboard` })).toBeVisible();
});

test('home lists matches with both sides, and opens a scorecard', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Matches' });
  const card = list.getByRole('listitem', { name: 'Jaipur Forts vs Lucknow Nawabs' });
  await expect(card).toContainText('Jaipur Forts');
  await expect(card).toContainText('Lucknow Nawabs');
  await list.getByRole('button', { name: 'Upcoming' }).click();
  await expect(list.getByRole('listitem', { name: 'Delhi Rhinos vs Kolkata Tides' })).toContainText('Not started yet');
  await list.getByRole('button', { name: 'Recent' }).click();
  await expect(card).toHaveCount(0);
  await list.getByRole('button', { name: 'Live' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.getByRole('link', { name: 'Scorecard' }).click();
  await expect(page.getByRole('region', { name: 'Scorecard' })).toBeVisible();
});

test('highlights show only fours, sixes and wickets, next to the number watching', async ({ page }) => {
  await open(page);
  await expect(page.getByText(/^\d+ watching$/)).toBeVisible();
  await expect.poll(() => feed(page).count(), { timeout: 40_000 }).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Highlights' }).click();
  for (const row of await feed(page).all()) await expect(row.locator('.sr-only')).toHaveText(/^(wicket|noball|4 runs|6 runs)/);
  await page.getByRole('button', { name: 'Highlights' }).click();
  await expect.poll(() => feed(page).count()).toBeGreaterThan(8);
});

test('every part of the match opens and fits the screen', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('region', { name: 'In the middle' })).toContainText('Partnership');
  await expect.poll(() => page.getByText(/^End of over \d+/).count(), { timeout: 60_000 }).toBeGreaterThan(1);
  for (const part of ['Scorecard', 'Overs', 'Graphs', 'Squads']) {
    await page.getByRole('navigation', { name: 'Match', exact: true }).getByRole('button', { name: part }).click();
    await expect(page.getByRole('region', { name: part })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), part).toBe(true);
  }
});

test('home tells what the app does, with the match that is on now', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByRole('region', { name: 'Featured match' });
  const runs = () => hero.getByText(/^\d+\/\d+$/).innerText();
  const before = await runs();
  await expect.poll(runs, { timeout: 40_000 }).not.toBe(before); // The score moves without a reload.
  await expect(hero.getByRole('img')).toHaveAccessibleName(/boundaries this innings/);
  const step = page.getByRole('heading', { name: 'Ask', exact: true });
  await step.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await expect(page.getByText('Who is the top scorer?').filter({ visible: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
