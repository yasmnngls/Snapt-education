import { expect, test, type Page } from '@playwright/test';
import { seedSlide } from './seed';

const NOTES = [
  { id: 'n1', type: 'text', x: 820, y: 90, text: 'Copies the nucleus', color: '#2447c6', size: 74, styleId: 'neat' },
  { id: 'n2', type: 'text', x: 820, y: 460, text: 'Makes egg and sperm cells, fully joined', color: '#1f3a8f', size: 60, styleId: 'quick', boxWidth: 420 },
];

/** Slide 1 has two notes, slide 2 only a drawing, slide 3 one note. */
async function openStudy(page: Page) {
  await seedSlide(page);
  await page.evaluate(`import('/src/db.ts').then(async ({ db }) => {
    const slide = await db.slides.get('s1');
    const notes = ${JSON.stringify(NOTES)};
    const stroke = { id: 'd', type: 'stroke', tool: 'pen', points: [{ x: 1, y: 1 }, { x: 90, y: 90 }], color: '#000', width: 6 };
    await db.slides.bulkPut([
      { ...slide, annotations: [...notes, { ...notes[0], id: 'blank', text: '  ' }] },
      { ...slide, id: 's2', order: 2, annotations: [stroke] },
      { ...slide, id: 's3', order: 3, annotations: [{ ...notes[0], id: 'n3', text: 'Last one' }] },
    ]);
  })`);
  await page.goto('/lectures/l1');
  await page.getByRole('link', { name: 'Study' }).click();
  await expect(page.locator('.study-cover')).toHaveCount(2);
}

const saved = (page: Page) =>
  page.evaluate(`import('/src/db.ts').then(async ({ db }) =>
    JSON.stringify((await db.slides.toArray()).map(({ annotations, updatedAt }) => ({ annotations, updatedAt }))))`);

test('a cover hides every pixel of its note', async ({ page }) => {
  await openStudy(page);
  const leaks = await page.evaluate(`(async () => {
    const { drawAnnotation, noteBox } = await import('/src/editor/geometry.ts');
    const { loadHandFonts } = await import('/src/hand/styles.ts');
    const base = ${JSON.stringify(NOTES)};
    const notes = [
      ...base,
      { ...base[0], text: 'jgyÅ fjord Quiz', styleId: 'neat' },
      { ...base[0], text: 'jgyÅ fjord Quiz', styleId: 'quick' },
      { ...base[0], text: 'jgyÅÉ fjord (Quiz)', styleId: 'loose' },
      { ...base[0], text: 'jgyÅ\\nfjord Quiz', styleId: undefined, size: 40 },
      { ...base[0], text: 'Averyveryverylongunbrokenword', styleId: 'loose', boxWidth: 200 },
    ];
    await loadHandFonts(['neat', 'quick', 'loose']);
    return notes.map((note) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600; canvas.height = 1400;
      const ctx = canvas.getContext('2d');
      drawAnnotation(ctx, note);
      const box = noteBox(note);
      ctx.clearRect(box.x, box.y, box.w, box.h);
      const data = ctx.getImageData(0, 0, 1600, 1400).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 40) count++;
      return count;
    });
  })()`);
  expect(leaks).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

test('notes are revealed one at a time, and slides without notes are skipped', async ({ page }) => {
  await openStudy(page);
  const before = await saved(page);
  await expect(page.getByText('Slide 1 of 2')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Copies the nucleus');

  await page.getByRole('button', { name: 'Show note 1 of 2' }).click();
  await expect(page.getByRole('button', { name: 'Hide note: Copies the nucleus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show note 2 of 2' })).toBeVisible();
  await expect(page.getByText('1 of 2 notes shown')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Copies the nucleus' })).toBeAttached();

  await page.getByRole('button', { name: 'Show note 2 of 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Hide note: Makes egg/ })).toBeFocused();
  await page.getByRole('button', { name: 'Hide all' }).click();
  await expect(page.getByRole('button', { name: /^Show note/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByRole('button', { name: /^Hide note/ })).toHaveCount(2);

  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Slide 2 of 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show note 1 of 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
  await expect(page.getByRole('button', { name: /^Show note/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/\/lectures\/l1$/);
  expect(await saved(page)).toEqual(before);
});

test('a lecture without notes explains what to do', async ({ page }) => {
  await seedSlide(page);
  await page.goto('/lectures/l1');
  await expect(page.locator('.slide-card')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Study' })).toHaveCount(0);
  await page.goto('/lectures/l1/study');
  await expect(page.getByText('Add notes to a slide first')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('covers are easy to tap and fit the screen', async ({ page }) => {
    await openStudy(page);
    const cover = page.getByRole('button', { name: 'Show note 1 of 2' });
    const box = (await cover.boundingBox())!;
    expect(box.height).toBeLessThan(44);
    // Just above the visible cover, but inside its 44px touch area.
    await page.touchscreen.tap(box.x + box.width / 2, box.y - 5);
    await expect(page.getByRole('button', { name: 'Hide note: Copies the nucleus' })).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(375);
  });

  test('tapping a note shows that note, even when another is close', async ({ page }) => {
    await openStudy(page);
    await page.evaluate(`import('/src/db.ts').then(({ db }) => {
      const note = { type: 'text', x: 820, color: '#2447c6', size: 44.8, styleId: 'neat' };
      return db.slides.update('s1', { annotations: [
        { ...note, id: 'low', y: 170, text: 'Lower note' },
        { ...note, id: 'high', y: 100, text: 'Upper note' },
      ] });
    })`);
    await page.reload();
    for (const [number, text] of [[1, 'Upper note'], [2, 'Lower note']] as const) {
      const box = (await page.getByRole('button', { name: `Show note ${number} of 2` }).boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByRole('button', { name: `Hide note: ${text}` })).toBeVisible();
      await page.getByRole('button', { name: 'Show all' }).click();
      await page.getByRole('button', { name: 'Hide all' }).click();
    }
  });
});
