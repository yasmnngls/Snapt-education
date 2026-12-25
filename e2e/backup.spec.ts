import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

test('a backup brings a deleted class back', async ({ page }) => {
  await seedSlide(page);
  await page.goto('/');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^snapt-backup-\d{4}-\d\d-\d\d\.snapt$/);
  const file = await download.path();

  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('link', { name: /Biology 101/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download backup' })).toBeDisabled();

  await page.getByLabel('Restore from backup').setInputFiles(file);
  await expect(page.getByText('Restored 1 slide.')).toBeVisible();
  await page.getByRole('link', { name: /Biology 101/ }).click();
  await page.goto('/lectures/l1/slides/s1');
  await expect(page.locator('.stage-wrap canvas')).toBeVisible();
  await expect(page.locator('.note-card')).toHaveCount(2);
});
