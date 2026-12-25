import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { stubReading } from './seed';

// Recording copies every slide image and slows these tests.
test.use({ trace: 'off', video: 'off' });

const LINES = ['Mitosis: division of the cell nucleus', 'Meiosis: division that makes gametes', 'Osmosis: water crossing a membrane'];

/** Pages of different widths, so their order can be checked from the saved size. */
async function lecturePdf(pages = 3) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    doc.addPage([800 + i * 10, 450]).drawText(LINES[i % 3], { x: 60, y: 330, size: 26, font });
  }
  return Buffer.from(await doc.save());
}

/** A PDF whose password check always fails. */
function lockedPdf() {
  const hex = '00'.repeat(32);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
    `<< /Filter /Standard /V 1 /R 2 /O <${hex}> /U <${hex}> /P -4 >>`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 5\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size 5 /Root 1 0 R /Encrypt 4 0 R /ID [<${'11'.repeat(16)}> <${'11'.repeat(16)}>] >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, 'latin1');
}

async function openCapture(page: Page) {
  await page.goto('/');
  await page.evaluate(`import('/src/db.ts').then(async ({ db }) => {
    await db.classes.put({ id: 'c1', name: 'Biology 101', createdAt: 1 });
    await db.lectures.put({ id: 'l1', classId: 'c1', title: 'Cell division', createdAt: 1 });
  })`);
  await page.goto('/lectures/l1/capture');
}

const pdf = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });

async function png(page: Page, name: string, width: number) {
  const url = (await page.evaluate(`(() => {
    const canvas = document.createElement('canvas');
    canvas.width = ${width};
    canvas.height = 450;
    canvas.getContext('2d').fillRect(0, 0, 20, 20);
    return canvas.toDataURL('image/png');
  })()`)) as string;
  return { name, mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

const slides = (page: Page) =>
  page.evaluate(`import('/src/db.ts').then(async ({ db }) =>
    (await db.slides.where('lectureId').equals('l1').sortBy('order')).map(({ width, height, reading }) => ({
      width, height, read: Boolean(reading),
    })))`) as Promise<{ width: number; height: number; read: boolean }[]>;

test('a PDF becomes one slide per page, in order, and is read without other servers', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== 'localhost') outside.push(request.url());
  });
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles(pdf('week 1.pdf', await lecturePdf()));
  await expect(page).toHaveURL(/\/lectures\/l1$/, { timeout: 60_000 });
  await expect(page.locator('.slide-card')).toHaveCount(3);
  const saved = await slides(page);
  expect(saved.map((slide) => slide.width)).toEqual([2400, 2400, 2400]);
  expect(saved.map((slide) => slide.height)).toEqual([1350, 1333, 1317]);

  await expect(page.getByText(/Reading slide \d of 3/)).toBeVisible();
  await expect.poll(async () => (await slides(page)).every((slide) => slide.read), { timeout: 90_000 }).toBe(true);
  await expect(page.getByText(/Reading slide/)).toHaveCount(0);
  await page.locator('.slide-card').first().click();
  await expect(page.getByRole('textbox', { name: 'Note text' }).first()).toHaveValue('Remember Mitosis');
  expect(outside).toEqual([]);
});

test('several images are added in name order, and a bad file does not stop the rest', async ({ page }) => {
  await stubReading(page);
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles([
    await png(page, 'slide10.png', 810),
    await png(page, 'slide2.png', 802),
    { name: 'slide3.png', mimeType: 'image/png', buffer: Buffer.from('not an image') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  ]);
  await expect(page.getByText('Added 2 slides.')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('slide3.png');
  await expect(page.getByRole('alert')).toContainText('notes.txt');
  expect((await slides(page)).map((slide) => slide.width)).toEqual([802, 810]);
  await page.getByRole('link', { name: 'See the slides' }).click();
  await expect(page.locator('.slide-card')).toHaveCount(2);
});

test('one image still opens the crop step', async ({ page }) => {
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles(await png(page, 'slide.png', 800));
  await expect(page.getByRole('button', { name: 'Read this slide' })).toBeVisible();
  expect(await slides(page)).toHaveLength(0);
});

test('stopping an import keeps the slides already added', async ({ page }) => {
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles(pdf('long.pdf', await lecturePdf(40)));
  await expect.poll(async () => (await slides(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText(/^Stopped\. Added \d+ slides?\.$/)).toBeVisible();
  const kept = (await slides(page)).length;
  expect(kept).toBeLessThan(40);
  await expect(page.getByRole('link', { name: 'See the slides' })).toBeFocused();
  await expect(page.getByText(`Added ${kept} slide`)).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await slides(page)).toHaveLength(kept);
});

test('a locked or damaged PDF explains what to do', async ({ page }) => {
  await openCapture(page);
  const input = page.locator('input[type=file]');
  await input.setInputFiles(pdf('locked.pdf', lockedPdf()));
  await expect(page.getByRole('alert')).toContainText('has a password', { timeout: 60_000 }); // Loads the PDF reader first.
  await input.setInputFiles(pdf('broken.pdf', Buffer.from('not a pdf')));
  await expect(page.getByRole('alert')).toContainText('damaged');
  await expect(page.getByRole('alert')).not.toContainText('password');
  expect(await slides(page)).toHaveLength(0);
});

test('slides can be reordered with the keyboard, and the order is kept', async ({ page }) => {
  await stubReading(page);
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles([
    await png(page, '1.png', 801),
    await png(page, '2.png', 802),
    await png(page, '3.png', 803),
  ]);
  await expect(page.locator('.slide-card')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Move slide 1 earlier' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Move slide 3 later' })).toBeDisabled();

  await page.getByRole('button', { name: 'Move slide 1 later' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Move slide 2 later' })).toBeFocused();
  await expect(page.getByText('Slide moved to position 2 of 3.')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await slides(page)).map((slide) => slide.width)).toEqual([802, 803, 801]);
  await expect(page.getByRole('button', { name: 'Move slide 3 earlier' })).toBeFocused();
  await page.reload();
  await expect(page.locator('.slide-card')).toHaveCount(3);
  expect((await slides(page)).map((slide) => slide.width)).toEqual([802, 803, 801]);
});

test('a failed reading is retried only when asked', async ({ page }) => {
  let calls = 0;
  await page.exposeFunction('countReading', () => (calls += 1));
  await page.route('**/src/read/ocr.ts*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function recognizeSlide() { await window.countReading(); throw new Error('offline'); }`,
    }),
  );
  await openCapture(page);
  await page.locator('input[type=file]').setInputFiles([await png(page, '1.png', 801), await png(page, '2.png', 802)]);
  await expect(page.getByRole('alert')).toContainText('could not read 2 slides');
  await page.getByRole('button', { name: 'Move slide 1 later' }).click();
  await expect(page.getByText('Slide moved to position 2 of 2.')).toBeAttached();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(calls).toBe(2);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => calls).toBe(4);
});
