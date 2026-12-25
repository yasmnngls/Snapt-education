import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '../db';
import type { SlideRecord } from '../types';
import { createBackup, restoreBackup } from './backup';

const slide = (id: string, image: string): SlideRecord => ({
  id,
  lectureId: 'l1',
  order: 1,
  imageBlob: new Blob([image], { type: 'image/png' }),
  width: 1600,
  height: 900,
  annotations: [{ id: `n-${id}`, type: 'text', x: 1, y: 2, text: 'Café ✓', color: '#2447c6', size: 74 }],
  draftEdits: { 'suggest-a': { text: 'Mine' } },
  createdAt: 1,
  updatedAt: 1,
});

const clear = () => Promise.all(db.tables.map((table) => table.clear()));

beforeEach(async () => {
  await clear();
  await db.classes.add({ id: 'c1', name: 'Biology', createdAt: 1 });
  await db.lectures.add({ id: 'l1', classId: 'c1', title: 'Cells', createdAt: 1 });
  await db.slides.bulkAdd([slide('s1', 'first image'), slide('s2', 'second')]);
  await db.profile.add({
    id: 'local',
    styleId: 'quick',
    inkColor: '#123456',
    inkFromSample: true,
    sampleBlob: new Blob(['ink'], { type: 'image/jpeg' }),
    updatedAt: 1,
  });
});

afterEach(() => vi.restoreAllMocks());

it('restores everything after the browser data is cleared', async () => {
  const backup = await createBackup();
  await clear();
  expect(await restoreBackup(backup)).toEqual({ added: 2, kept: 0, handwriting: true });

  expect(await db.classes.count()).toBe(1);
  expect((await db.lectures.get('l1'))?.classId).toBe('c1');
  const { imageBlob, ...rest } = (await db.slides.get('s2'))!;
  const { imageBlob: _, ...expected } = slide('s2', '');
  expect(rest).toEqual(expected);
  expect([await imageBlob.text(), imageBlob.type]).toEqual(['second', 'image/png']);
  const profile = await db.profile.get('local');
  expect([profile?.styleId, await profile?.sampleBlob?.text()]).toEqual(['quick', 'ink']);
});

it('adds what is missing and leaves newer work alone', async () => {
  const backup = await createBackup();
  await db.slides.delete('s1');
  await db.slides.update('s2', { annotations: [] });
  expect(await restoreBackup(backup)).toEqual({ added: 1, kept: 1, handwriting: false });
  expect(await (await db.slides.get('s1'))?.imageBlob.text()).toBe('first image');
  expect((await db.slides.get('s2'))?.annotations).toEqual([]);
});

it('rejects other files and cut-off backups without changing anything', async () => {
  const backup = await createBackup();
  await clear();
  await expect(restoreBackup(new Blob(['hello']))).rejects.toThrow('not a Snapt backup');
  await expect(restoreBackup(backup.slice(0, backup.size - 1))).rejects.toThrow('damaged');
  await expect(restoreBackup(backup.slice(0, 40))).rejects.toThrow('damaged');
  expect(await db.classes.count()).toBe(0);
});

it('restores a handwriting sample whose file type is unknown', async () => {
  await db.profile.update('local', { sampleBlob: new Blob(['ink']) });
  const backup = await createBackup();
  await clear();
  expect(await restoreBackup(backup)).toEqual({ added: 2, kept: 0, handwriting: true });
  expect(await (await db.profile.get('local'))?.sampleBlob?.text()).toBe('ink');
});

it('restores a kept slide, an older slide and a read slide from one file', async () => {
  const { draftEdits: _, ...older } = slide('s3', 'third image');
  const block = { id: 'a', text: 'Mitosis', x: 1, y: 2, w: 3, h: 4, confidence: 90 };
  const reading = { blocks: [block], dismissedBlockIds: ['a'], readAt: 1 };
  await db.slides.bulkAdd([older, { ...slide('s4', '4'), reading }]);
  const backup = await createBackup();
  await db.slides.bulkDelete(['s3', 's4']);
  expect(await restoreBackup(backup)).toEqual({ added: 2, kept: 2, handwriting: false });
  expect(await (await db.slides.get('s3'))?.imageBlob.text()).toBe('third image');
  expect((await db.slides.get('s4'))?.reading).toEqual(reading);
});

it.each([
  ['annotations', [null]],
  ['annotations', [{ id: 'x', type: 'stroke' }]],
  ['reading', {}],
  ['draftEdits', { a: { text: 5 } }],
])('rejects a slide with broken %s: %j', async (field, value) => {
  await db.slides.update('s1', { [field]: value } as object);
  const backup = await createBackup();
  await clear();
  await expect(restoreBackup(backup)).rejects.toThrow('damaged');
  expect(await db.slides.count()).toBe(0);
});

it('backs up a handwriting style without any classes', async () => {
  await Promise.all([db.classes.clear(), db.lectures.clear(), db.slides.clear()]);
  const backup = await createBackup();
  await clear();
  expect(await restoreBackup(backup)).toEqual({ added: 0, kept: 0, handwriting: true });
  expect((await db.profile.get('local'))?.styleId).toBe('quick');
});

it('does not blame storage when the file cannot be read', async () => {
  const backup = await createBackup();
  await clear();
  vi.spyOn(db.slides, 'add').mockRejectedValue(new DOMException('gone', 'NotReadableError'));
  await expect(restoreBackup(backup)).rejects.toThrow('Choose the same file again');
});

it('leaves out slides whose lecture is deleted during the restore', async () => {
  const backup = await createBackup();
  await clear();
  const add = db.slides.add.bind(db.slides);
  vi.spyOn(db.slides, 'add').mockImplementationOnce(((row: SlideRecord) =>
    add(row).then(async (id) => {
      await db.lectures.delete('l1');
      return id;
    })) as typeof db.slides.add);
  expect(await restoreBackup(backup)).toMatchObject({ added: 1 });
  expect(await db.slides.count()).toBe(1);
});

it('can finish a restore that stopped partway', async () => {
  const backup = await createBackup();
  await clear();
  const add = db.slides.add.bind(db.slides);
  let calls = 0;
  vi.spyOn(db.slides, 'add').mockImplementation(((slide: SlideRecord) => {
    calls += 1;
    if (calls === 2) throw new DOMException('full', 'QuotaExceededError');
    return add(slide);
  }) as typeof db.slides.add);
  await expect(restoreBackup(backup)).rejects.toThrow('restore the same file again');
  expect(await db.slides.count()).toBe(1);

  vi.restoreAllMocks();
  expect(await restoreBackup(backup)).toMatchObject({ added: 1, kept: 1 });
  expect(await (await db.slides.get('s2'))?.imageBlob.text()).toBe('second');
});
