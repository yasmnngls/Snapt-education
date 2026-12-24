import { expect, test } from '@playwright/test';
import { BLOCKS, SLIDE, savedNotes, seedSlide, stubReading } from './seed';

test('a moved note returns to where the student left it', async ({ page }) => {
  await seedSlide(page);
  const card = page.getByRole('listitem').filter({ hasText: 'Mitosis: division' }).filter({ has: page.getByRole('checkbox') });
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  const [before] = await savedNotes(page);

  const box = (await page.locator('.stage-wrap').boundingBox())!;
  const scale = Math.min(box.width / SLIDE.width, box.height / SLIDE.height) * 0.94;
  const x = box.x + (box.width - SLIDE.width * scale) / 2 + (before.x + 40) * scale;
  const y = box.y + (box.height - SLIDE.height * scale) / 2 + (before.y + 30) * scale;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + 90, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await savedNotes(page))[0].y).toBeGreaterThan(before.y + 50);
  const [moved] = await savedNotes(page);

  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(0);
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  expect((await savedNotes(page))[0]).toEqual(moved);
});

test('reading the slide again keeps edits and dismissals', async ({ page }) => {
  await stubReading(page);
  await seedSlide(page);
  const notes = page.getByRole('textbox', { name: 'Note text' });
  await expect(notes).toHaveCount(2);
  await notes.first().fill('Mitosis = two identical cells');
  await page.getByRole('button', { name: 'Dismiss suggestion' }).nth(1).click();
  await expect(notes).toHaveCount(1);

  await page.getByRole('tab', { name: 'Slide text' }).click();
  await page.getByRole('button', { name: 'Read the slide again' }).click();
  await expect
    .poll(() => page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.get('s1')).then((slide) => slide.reading.readAt)`))
    .toBeGreaterThan(1);
  await page.getByRole('tab', { name: /Suggestions/ }).click();

  await expect(notes).toHaveCount(1);
  await expect(notes.first()).toHaveValue('Mitosis = two identical cells');
});

test('reading the slide again does not suggest a placed note twice', async ({ page }) => {
  await stubReading(page);
  await seedSlide(page);
  const placed = page.getByRole('checkbox', { name: 'Take off the slide' });
  const notes = page.getByRole('textbox', { name: 'Note text' });
  await notes.first().fill('My own wording');
  await page.getByRole('checkbox', { name: 'Write on the slide' }).first().press('Space');
  await expect(placed).toHaveCount(1);

  await page.getByRole('tab', { name: 'Slide text' }).click();
  await page.getByRole('button', { name: 'Read the slide again' }).click();
  await expect
    .poll(() => page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.get('s1')).then((slide) => slide.reading.readAt)`))
    .toBeGreaterThan(1);
  await page.getByRole('tab', { name: /Suggestions/ }).click();

  await expect(placed).toHaveCount(1);
  await expect(notes).toHaveCount(2);
});

test('a slow reading keeps a dismissal made after leaving and coming back', async ({ page }) => {
  await page.route('**/src/read/ocr.ts*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export function recognizeSlide() {
        return new Promise((resolve) => { window.finishReading = () => resolve(${JSON.stringify(BLOCKS)}); });
      }`,
    }),
  );
  await seedSlide(page);
  await page.getByRole('tab', { name: 'Slide text' }).click();
  await page.getByRole('button', { name: 'Read the slide again' }).click();
  await page.getByRole('link', { name: 'Classes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create class' })).toBeVisible();
  await page.goBack();

  const reading = () =>
    page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.get('s1')).then((slide) => slide.reading)`) as Promise<{
      dismissedBlockIds: string[];
      readAt: number;
    }>;
  await page.getByRole('button', { name: 'Dismiss suggestion' }).first().click();
  await expect.poll(async () => (await reading()).dismissedBlockIds).toEqual(['a']);

  await page.evaluate('window.finishReading()');
  await expect.poll(async () => (await reading()).readAt).toBeGreaterThan(1);
  expect((await reading()).dismissedBlockIds).toEqual(['a']);
});
