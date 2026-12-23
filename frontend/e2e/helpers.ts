import { Page, expect } from '@playwright/test';

export const PEOPLE = {
  sales: 'paul.bennett@demo.55', manager: 'maya.fernandes@demo.55', admin: 'sarah.mitchell@demo.55',
  candidate: 'john.carter@demo.55', invited: 'sophie.taylor@demo.55',
};

export async function open(page: Page) {
  await page.route(/googleapis|gstatic/, r => r.abort()); // tests do not depend on Google Fonts
}
export async function signIn(page: Page, email: string, password = 'Test@1234') {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/(sales|candidate)\//);
}
export async function signOut(page: Page) {
  await page.locator('.me').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}
