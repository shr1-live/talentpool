import { expect, test } from '@playwright/test';
import { PEOPLE, open, signIn, signOut } from './helpers';

test.beforeEach(async ({ page }) => { await open(page); page.on('dialog', d => void d.accept()); });

test('every overview card equals the list and chart it opens', async ({ page }) => {
  await signIn(page, PEOPLE.sales);
  for (const period of ['30 days', '90 days', '12 months']) {
    await page.getByRole('button', { name: period }).click();
    await expect(page.locator('.board')).toHaveAttribute('aria-busy', 'false');
    const cards = page.getByRole('tablist', { name: 'Numbers' }).getByRole('tab');
    await expect(cards).toHaveCount(5);
    for (let i = 0; i < 5; i++) {
      await cards.nth(i).click();
      const value = Number(await cards.nth(i).locator('.stat__v').innerText());
      await expect(page.locator('.panel .rows li button')).toHaveCount(value);
    }
    await cards.first().click();
    const held = Number(await cards.first().locator('.stat__v').innerText());
    // Polled: the chart is drawn a frame after the click.
    await expect.poll(async () => {
      const parts = (await page.locator('tp-outcome-chart .key b').allInnerTexts()).map(Number);
      return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
    }).toBe(held);
  }
});

test('staff access is asked for at sign-up and given by an admin', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByRole('radio', { name: /Sales/ }).click();
  await page.getByLabel('Full name').fill('Ravi Menon');
  await page.getByLabel('Work email').fill('ravi@company.test');
  await page.locator('input[type=password]').fill('river7Stone!');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/candidate\//);
  await expect(page.locator('main')).toContainText('You asked for Sales access');
  await page.goto('/sales/pool');
  await expect(page).toHaveURL(/\/candidate\//);
  await signOut(page);
  await signIn(page, PEOPLE.admin);
  await page.goto('/sales/admin');
  await expect(page.getByLabel('Role for Paul Bennett')).toHaveValue('sales'); // once showed everyone as a candidate
  await page.getByRole('button', { name: 'Give Sales access' }).click();
  await expect(page.locator('.asks')).toHaveCount(0);
  await signOut(page);
  await signIn(page, 'ravi@company.test', 'river7Stone!');
  await expect(page).toHaveURL(/\/sales\/dashboard/);
});

test('post a role, shortlist, book one person, move it, and the candidate answers', async ({ page }) => {
  await signIn(page, PEOPLE.sales);
  await page.getByRole('link', { name: 'New requirement' }).click();
  await page.getByLabel('Role title').fill('Angular Lead');
  const must = page.getByLabel('Must-have skills', { exact: true }).last();
  await must.fill('Angular'); await must.press('Enter');
  await page.getByRole('button', { name: 'Post and rank' }).click();
  await expect(page).toHaveURL(/\/sales\/ranked/);
  const john = page.locator('article', { hasText: 'John Carter' });
  await john.getByRole('button', { name: 'Shortlist' }).click();
  await expect(john.getByRole('button', { name: 'Shortlisted' })).toBeVisible();
  const james = page.locator('article', { hasText: 'James Wilson' });
  await james.getByRole('button', { name: 'Shortlist' }).click();
  await expect(james.getByRole('button', { name: 'Shortlisted' })).toBeVisible();

  await page.getByRole('link', { name: 'Schedule interviews' }).click();
  await page.getByRole('checkbox', { name: /James Wilson/ }).uncheck();
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.locator('.ses')).toHaveCount(1);
  await expect(page.locator('.ses')).toContainText('John Carter');
  await expect(page.locator('.ses')).not.toContainText('James Wilson');
  // A second session can be booked while the first is still ahead.
  await page.getByRole('checkbox', { name: /James Wilson/ }).check();
  await page.getByLabel('Date and time').fill(inDays(5, 15));
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.locator('.ses')).toHaveCount(2);

  await page.locator('.ses', { hasText: 'John Carter' }).getByRole('button', { name: 'Move' }).click();
  await page.getByLabel('Date and time').fill(inDays(6, 10));
  await page.getByRole('button', { name: /^Move/ }).last().click();
  await expect(page.locator('.ses', { hasText: 'John Carter' })).toContainText('moved from');
  await signOut(page);

  await signIn(page, PEOPLE.candidate);
  await page.goto('/candidate/interviews');
  const card = page.locator('.card', { hasText: 'Angular Lead' }).first();
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(card).toContainText('You accepted');
});

test('a manager sees only their own people, and the numbers filter them', async ({ page }) => {
  await signIn(page, PEOPLE.manager);
  await page.goto('/sales/team');
  await expect(page.locator('.cand tbody tr')).toHaveCount(6);
  const free = page.locator('.nums button', { hasText: 'free 20 h' });
  const n = Number(await free.locator('b').innerText());
  await free.click();
  await expect(page.locator('.cand tbody tr')).toHaveCount(n);
  await page.getByRole('tab', { name: 'Who reports to whom' }).click();
  await expect(page.locator('.org')).toContainText('Sophie Taylor');
  await expect(page.locator('.org')).not.toContainText('Paul Bennett');
});

function inDays(days: number, hour: number) {
  const d = new Date(Date.now() + days * 86_400_000), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(hour)}:00`;
}
