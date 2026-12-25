import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

test('search opens the slide with the word, and going back keeps the results', async ({ page }) => {
  await seedSlide(page);
  await page.goto('/');
  const field = page.getByRole('searchbox', { name: 'Search your slides and notes' });
  const results = page.getByRole('list', { name: 'Search results' }).getByRole('link');
  await field.pressSequentially('gametes meiosis');
  await expect(field).toHaveValue('gametes meiosis');
  await expect(page.getByText('1 match', { exact: true })).toBeVisible();
  await expect(results).toContainText('Biology 101 · Cell division · Slide 1');
  // Search words stay out of the address, which a reload would send to the server.
  expect(new URL(page.url()).search).toBe('');
  await results.click();
  await expect(page).toHaveURL(/\/lectures\/l1\/slides\/s1$/);
  await page.goBack();
  await expect(field).toHaveValue('gametes meiosis');
  await expect(results).toHaveCount(1);

  await field.fill('zebra');
  await expect(page.getByText('No matches.')).toBeVisible();
  await field.fill('');
  await expect(page.getByText('No matches.')).toHaveCount(0);
});

test('search says when some slides have not been read', async ({ page }) => {
  await seedSlide(page);
  await page.goto('/');
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.update('s1', { reading: undefined }))`);
  await page.getByRole('searchbox').fill('mitosis');
  await expect(page.getByText('1 slide in Cell division has not been read yet')).toBeVisible();
});

test('deleting a class updates the results', async ({ page }) => {
  await seedSlide(page);
  await page.goto('/');
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.classes.put({ id: 'c2', name: 'History', createdAt: 2 }))`);
  await page.reload();
  await page.getByRole('searchbox').fill('mitosis');
  const results = page.getByRole('list', { name: 'Search results' }).getByRole('link');
  await expect(results).toHaveCount(1);
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('listitem').filter({ hasText: 'Biology 101' }).getByRole('button', { name: 'Delete' }).click();
  await expect(results).toHaveCount(0);
});
