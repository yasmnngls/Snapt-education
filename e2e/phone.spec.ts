import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

test('every screen fits a phone, even with long names', async ({ page }) => {
  await seedSlide(page);
  await page.evaluate(`import('/src/db.ts').then(async ({ db }) => {
    await db.classes.update('c1', { name: 'Introduction to the biology of cells and tissues' });
    await db.lectures.update('l1', { title: 'Cell division, growth and repair in detail' });
  })`);
  const fits = async () => expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(375);

  for (const path of ['/', '/classes/c1', '/lectures/l1', '/lectures/l1/study', '/handwriting', '/lectures/l1/capture']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await fits();
  }

  const slide = Buffer.from(await page.screenshot());
  await page.locator('input[type=file]').setInputFiles({ name: 'slide.png', mimeType: 'image/png', buffer: slide });
  await expect(page.getByRole('button', { name: 'Read this slide' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Crop ne' })).toBeInViewport({ ratio: 1 });
  await fits();
});

test('the notes sheet slides instead of jumping', async ({ page }) => {
  await seedSlide(page);
  const sheet = page.locator('.studio-panel');
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((element) => element.ownerDocument.defaultView!.getComputedStyle(element).transitionProperty)).toBe('transform');
});
