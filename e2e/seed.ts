import { expect, type Page } from '@playwright/test';

export const SLIDE = { width: 1600, height: 900 };

export const BLOCKS = [
  { id: 'a', text: 'Mitosis: division of the cell nucleus', x: 100, y: 100, w: 680, h: 50, confidence: 95 },
  { id: 'b', text: 'Meiosis: division that makes gametes', x: 100, y: 500, w: 680, h: 50, confidence: 95 },
];

/** Opens a generated slide that has already been read, so no OCR runs. */
export async function seedSlide(page: Page) {
  await page.goto('/');
  // A string, so Playwright does not rewrite the import of the app's own module.
  await page.evaluate(`(async () => {
    const { db } = await import('/src/db.ts');
    const blocks = ${JSON.stringify(BLOCKS)};
    const canvas = document.createElement('canvas');
    canvas.width = ${SLIDE.width};
    canvas.height = ${SLIDE.height};
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1b2233';
    ctx.font = '40px sans-serif';
    for (const block of blocks) ctx.fillText(block.text, block.x, block.y + 40);
    const imageBlob = await new Promise((resolve) => canvas.toBlob(resolve));
    await db.classes.put({ id: 'c1', name: 'Biology 101', createdAt: 1 });
    await db.lectures.put({ id: 'l1', classId: 'c1', title: 'Cell division', createdAt: 1 });
    await db.slides.put({
      id: 's1', lectureId: 'l1', order: 1, imageBlob,
      width: ${SLIDE.width}, height: ${SLIDE.height}, annotations: [],
      reading: { blocks, dismissedBlockIds: [], readAt: 1 },
      createdAt: 1, updatedAt: 1,
    });
  })()`);
  await page.goto('/lectures/l1/slides/s1');
}

/** Replaces OCR: the same lines, shifted slightly and with new ids, as a second reading can return. */
export async function stubReading(page: Page) {
  const blocks = BLOCKS.map((block, index) => ({ ...block, id: `new-${index}`, x: block.x + 2, y: block.y + 1 }));
  await page.route('**/src/read/ocr.ts*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function recognizeSlide() { return ${JSON.stringify(blocks)}; }`,
    }),
  );
}

export async function savedNotes(page: Page): Promise<{ text: string; x: number; y: number }[]> {
  return page.evaluate(`(async () => {
    const { db } = await import('/src/db.ts');
    return (await db.slides.get('s1')).annotations.map(({ text, x, y }) => ({ text, x, y }));
  })()`);
}

/** Screen position inside the first saved note, with the slide at its default zoom. */
export async function notePoint(page: Page) {
  const [note] = await savedNotes(page);
  const box = (await page.locator('.stage-wrap').boundingBox())!;
  const scale = Math.min(box.width / SLIDE.width, box.height / SLIDE.height) * 0.94;
  return {
    x: box.x + (box.width - SLIDE.width * scale) / 2 + (note.x + 40) * scale,
    y: box.y + (box.height - SLIDE.height * scale) / 2 + (note.y + 30) * scale,
  };
}

/** Drags the first saved note by screen pixels and waits until the move is saved. */
export async function dragNote(page: Page, dx: number, dy: number) {
  const [before] = await savedNotes(page);
  const { x, y } = await notePoint(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await savedNotes(page))[0]?.y).not.toBe(before.y);
}
