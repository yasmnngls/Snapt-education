import { expect, test } from '@playwright/test';
import { BLOCKS, dragNote, notePoint, savedNotes, seedSlide, stubReading } from './seed';

test('a moved note returns to where the student left it', async ({ page }) => {
  await seedSlide(page);
  const card = page.getByRole('listitem').filter({ hasText: 'Mitosis: division' }).filter({ has: page.getByRole('checkbox') });
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  await dragNote(page, -60, 90);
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

test('wording and position of an unticked suggestion survive a reload', async ({ page }) => {
  await seedSlide(page);
  const toggle = page.locator('.note-card').first().getByRole('checkbox');
  await toggle.press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  await dragNote(page, -60, 90);
  const [moved] = await savedNotes(page);
  await page.locator('.note-card', { hasText: 'On the slide' }).getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(0);
  const card = page.locator('.note-card', { hasText: 'Mitosis: division' });
  await card.getByRole('textbox').fill('Splits into two');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await page.reload();
  await expect(card.getByRole('textbox')).toHaveValue('Splits into two');
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toEqual([{ ...moved, text: 'Splits into two' }]);
});

test('an erased note goes back to being a suggestion at its latest position', async ({ page }) => {
  await seedSlide(page);
  const card = page.locator('.note-card', { hasText: 'Mitosis: division' });
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  await dragNote(page, -60, 90);
  const [moved] = await savedNotes(page);

  await page.getByRole('button', { name: 'Erase' }).click();
  const at = await notePoint(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => savedNotes(page)).toHaveLength(0);
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toEqual([moved]);
});

test('dismissed suggestions can be brought back after a reload', async ({ page }) => {
  await seedSlide(page);
  const notes = page.getByRole('textbox', { name: 'Note text' });
  await page.getByRole('button', { name: 'Dismiss suggestion' }).first().click();
  await expect(notes).toHaveCount(1);
  await page.getByRole('button', { name: 'Dismiss suggestion' }).first().click();
  await expect(notes).toHaveCount(0);

  await page.reload();
  const restore = page.getByRole('button', { name: 'Bring back dismissed suggestions' });
  await restore.click();
  await expect(notes).toHaveCount(2);
  await expect(restore).toHaveCount(0);
  await page.reload();
  await expect(notes).toHaveCount(2);
});

test('clearing a placed note on the slide keeps its latest wording and position', async ({ page }) => {
  await seedSlide(page);
  const card = page.locator('.note-card', { hasText: 'Mitosis: division' });
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toHaveLength(1);
  await card.getByRole('textbox').fill('Latest wording');
  await card.getByRole('textbox').blur();
  await dragNote(page, -60, 90);
  const [latest] = await savedNotes(page);
  expect(latest.text).toBe('Latest wording');

  const at = await notePoint(page);
  await page.mouse.click(at.x, at.y);
  const editor = page.locator('.text-editor');
  await editor.fill('Latest');
  await editor.fill('');
  await editor.blur();
  await expect.poll(() => savedNotes(page)).toHaveLength(0);
  await expect(card.getByRole('textbox')).toHaveValue('Latest wording');
  await card.getByRole('checkbox').press('Space');
  await expect.poll(() => savedNotes(page)).toEqual([latest]);
});

test('a removed note that is put back with undo is not offered again', async ({ page }) => {
  await seedSlide(page);
  const card = page.locator('.note-card', { hasText: 'Mitosis: division' });
  const restore = page.getByRole('button', { name: 'Bring back dismissed suggestions' });
  await card.getByRole('checkbox').press('Space');
  await card.getByRole('button', { name: 'Remove from slide' }).click();
  await expect(restore).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(card.getByRole('checkbox', { name: 'Take off the slide' })).toBeChecked();
  await expect(restore).toHaveCount(0);
});
