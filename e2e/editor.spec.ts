import { expect, test } from '@playwright/test';
import { seedSlide } from './seed';

test('exported note text matches the canvas', async ({ page }) => {
  await seedSlide(page);
  await page.evaluate(`import('/src/db.ts').then(({ db }) => db.slides.update('s1', {
    reading: { blocks: [], dismissedBlockIds: [], readAt: 1 },
    annotations: [{
      id: 'n1', type: 'text', x: 400, y: 200, size: 74, boxWidth: 512, color: '#2447c6', styleId: 'neat',
      text: 'A long well-known note about cell division that wraps over several lines',
    }],
  }))`);
  await page.reload();
  await expect(page.locator('.stage-wrap canvas')).toBeVisible();
  await page.evaluate('document.fonts.ready');
  await page.waitForTimeout(1000);

  const [screen, exported] = (await page.evaluate(`(async () => {
    function ink(ctx, width, height, toSlide) {
      const data = ctx.getImageData(0, 0, width, height).data;
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 200 || data[i + 2] - data[i] < 90) continue;
        const [x, y] = toSlide((i / 4) % width, Math.floor(i / 4 / width));
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
      return box;
    }
    const canvas = document.querySelector('.stage-wrap canvas');
    const ratio = canvas.width / canvas.clientWidth;
    const scale = Math.min(canvas.clientWidth / 1600, canvas.clientHeight / 900) * 0.94;
    const left = (canvas.clientWidth - 1600 * scale) / 2;
    const top = (canvas.clientHeight - 900 * scale) / 2;
    const screen = ink(canvas.getContext('2d'), canvas.width, canvas.height, (x, y) => [
      (x / ratio - left) / scale, (y / ratio - top) / scale,
    ]);
    const { db } = await import('/src/db.ts');
    const { renderSlidePng } = await import('/src/export/exportSlide.ts');
    const bitmap = await createImageBitmap(await renderSlidePng(await db.slides.get('s1')));
    const copy = document.createElement('canvas');
    copy.width = bitmap.width; copy.height = bitmap.height;
    const ctx = copy.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return [screen, ink(ctx, copy.width, copy.height, (x, y) => [x, y])];
  })()`)) as number[][];

  // The canvas is shown at about 40%, so one screen pixel is about 2.5 slide pixels.
  screen.forEach((edge, index) => expect(Math.abs(edge - exported[index])).toBeLessThan(6));
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('editor buttons are at least 44px', async ({ page }) => {
    await seedSlide(page);
    await expect(page.locator('.note-card')).toHaveCount(2);
    await expect(page.locator('.zoom-pill')).toBeVisible();
    const small = await page.evaluate(`[...document.querySelectorAll(
      '.tool-btn, .size-btn, .zoom-pill button, .note-actions .icon-btn, .chip, .send-btn'
    )].filter((el) => el.offsetWidth < 44 || el.offsetHeight < 44).map((el) => el.className + ' ' + el.offsetWidth + 'x' + el.offsetHeight)`);
    expect(small).toEqual([]);

    await page.getByRole('button', { name: 'Expand notes' }).press('Enter');
    await expect(page.locator('.zoom-pill')).toBeHidden();
    const check = page.locator('.note-check').first();
    const hit = await check.evaluate((label) => {
      const box = label.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => label.contains(document.elementFromPoint(x + dx, y + dy)));
    });
    expect(hit).toBe(true);
  });
});
