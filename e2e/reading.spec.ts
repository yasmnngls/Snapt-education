import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

// Recording copies the multi-megabyte reader files, which can slow this test by minutes.
test.use({ trace: 'off', video: 'off' });

test('reads a slide with the real reader, without other servers, and keeps changes on a re-read', async ({ page, context }) => {
  test.setTimeout(300_000);
  const outside: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== 'localhost') outside.push(request.url());
  });

  const readAt = () =>
    page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.get('s1')).then((slide) => slide.reading?.readAt ?? 0)`) as Promise<number>;
  await seedSlide(page);
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.update('s1', { reading: undefined }))`);
  await page.reload();
  await expect.poll(readAt, { timeout: 120_000 }).toBeGreaterThan(1);
  const first = await readAt();
  const notes = page.getByRole('textbox', { name: 'Note text' });
  await expect(notes).toHaveCount(2);
  await expect(notes.first()).toHaveValue('Remember Mitosis');

  await notes.first().fill('My wording');
  await page.getByRole('button', { name: 'Dismiss suggestion' }).nth(1).click();
  await expect(notes).toHaveCount(1);
  await page.getByRole('tab', { name: 'Slide text' }).click();
  await page.getByRole('button', { name: 'Read the slide again' }).click();
  await expect.poll(readAt, { timeout: 120_000 }).toBeGreaterThan(first);
  await page.getByRole('tab', { name: /Suggestions/ }).click();
  await expect(notes).toHaveCount(1);
  await expect(notes.first()).toHaveValue('My wording');
  expect(outside).toEqual([]);
});
