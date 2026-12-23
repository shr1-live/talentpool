import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PEOPLE, open, signIn } from './helpers';

const PAGES: Record<string, string[]> = {
  sales: ['/sales/dashboard', '/sales/requirements', '/sales/requirements?new=1', '/sales/ranked', '/sales/pool', '/sales/invites', '/sales/approvals', '/sales/reports', '/sales/account'],
  manager: ['/sales/team'],
  admin: ['/sales/admin'],
  invited: ['/candidate/overview', '/candidate/opportunities', '/candidate/interviews', '/candidate/profile', '/candidate/resume'],
};

for (const theme of ['ff55', 'industry']) {
  for (const [who, paths] of Object.entries(PAGES)) {
    test(`${who} pages fit, stay quiet and are accessible (${theme})`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      await open(page);
      await page.addInitScript(t => localStorage.setItem('tp.theme', t), theme);
      await signIn(page, PEOPLE[who as keyof typeof PEOPLE]);
      for (const path of paths) {
        await page.goto(path);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('.skeleton')).toHaveCount(0);
        await page.waitForTimeout(250);
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect.soft(violations.map(v => `${v.id}: ${v.nodes.slice(0, 4).map(n => n.target.join(' ')).join(' | ')}`), path).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
}
