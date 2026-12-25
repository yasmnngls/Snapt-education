import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { db } from '../db';
import type { DetectedBlock } from '../types';
import { recognizeSlide } from './ocr';
import { readSlide } from './readSlide';

vi.mock('./ocr', () => ({ recognizeSlide: vi.fn() }));
const recognize = vi.mocked(recognizeSlide);

const block = (id: string): DetectedBlock => ({ id, text: 'Mitosis', x: 10, y: 10, w: 300, h: 40, confidence: 90 });

/** Starts a reading that ends when the returned function is called. */
function holdReading() {
  let finish = (_: DetectedBlock[]) => {};
  recognize.mockImplementationOnce((_blob, _w, _h, onProgress) => {
    onProgress(0.5);
    return new Promise((resolve) => (finish = resolve));
  });
  return (id: string) => finish([block(id)]);
}

beforeEach(async () => {
  recognize.mockReset();
  await db.slides.clear();
  await db.slides.add({
    id: 's1',
    lectureId: 'l1',
    order: 1,
    imageBlob: new Blob(['x']),
    width: 1600,
    height: 900,
    annotations: [],
    createdAt: 1,
    updatedAt: 1,
  });
});

it('shares one reading between callers', async () => {
  const finish = holdReading();
  const progress = vi.fn();
  const first = readSlide('s1');
  const second = readSlide('s1', { onProgress: progress });
  await vi.waitFor(() => expect(progress).toHaveBeenCalledWith(0.5));
  finish('a');
  expect(await first).toBe(await second);
  expect(recognize).toHaveBeenCalledTimes(1);
});

it('returns the saved reading, unless asked to read again', async () => {
  recognize.mockResolvedValue([block('a')]);
  await readSlide('s1');
  await readSlide('s1');
  expect(recognize).toHaveBeenCalledTimes(1);
  await readSlide('s1', { again: true });
  expect(recognize).toHaveBeenCalledTimes(2);
});

it('keeps a dismissal saved while the slide is read again', async () => {
  recognize.mockResolvedValueOnce([block('a')]);
  const reading = await readSlide('s1');
  const finish = holdReading();
  const again = readSlide('s1', { again: true });
  await vi.waitFor(() => expect(recognize).toHaveBeenCalledTimes(2));
  await db.slides.update('s1', { reading: { ...reading, dismissedBlockIds: ['a'] } });
  finish('b');
  expect(await again).toMatchObject({ blocks: [{ id: 'a' }], dismissedBlockIds: ['a'] });
});

it('does not bring back a slide deleted while it is read', async () => {
  const finish = holdReading();
  const reading = readSlide('s1');
  await vi.waitFor(() => expect(recognize).toHaveBeenCalled());
  await db.slides.delete('s1');
  finish('a');
  await reading;
  expect(await db.slides.count()).toBe(0);
});

it('can read again after a failure', async () => {
  recognize.mockRejectedValueOnce(new Error('offline'));
  await expect(readSlide('s1')).rejects.toThrow('offline');
  recognize.mockResolvedValueOnce([block('a')]);
  expect((await readSlide('s1')).blocks).toHaveLength(1);
});
