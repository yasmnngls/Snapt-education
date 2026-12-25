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

test('a handwriting style can be backed up without classes', async ({ page }) => {
  await page.goto('/');
  const backup = page.getByRole('button', { name: 'Download backup' });
  await expect(page.getByRole('button', { name: 'Create class' })).toBeVisible();
  await expect(backup).toBeDisabled();
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.profile.put({
    id: 'local', styleId: 'loose', inkColor: '#3157d8', inkFromSample: false, updatedAt: 1,
  }))`);
  await page.reload();
  const [download] = await Promise.all([page.waitForEvent('download'), backup.click()]);
  const file = await download.path();
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.profile.clear())`);
  await page.getByLabel('Restore from backup').setInputFiles(file);
  await expect(page.getByText('Restored your handwriting style.')).toBeVisible();
});
