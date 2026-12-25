import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../db';
import type { Annotation, SlideRecord } from '../types';
import { loadSearchEntries, search } from './search';

const note = (text: string): Annotation => ({ id: text, type: 'text', x: 0, y: 0, text, color: '#000', size: 40 });

const slide = (id: string, order: number, lines: string[] | null, notes: string[] = []): SlideRecord => ({
  id,
  lectureId: 'l1',
  order,
  imageBlob: new Blob(['x']),
  width: 1600,
  height: 900,
  annotations: notes.map(note),
  ...(lines && {
    reading: {
      blocks: lines.map((text, i) => ({ id: `${id}-${i}`, text, x: 0, y: 0, w: 1, h: 1, confidence: 90 })),
      dismissedBlockIds: [],
      readAt: 1,
    },
  }),
  createdAt: 1,
  updatedAt: 1,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
  await db.classes.add({ id: 'c1', name: 'Biology 101', createdAt: 1 });
  await db.lectures.add({ id: 'l1', classId: 'c1', title: 'Cell division', createdAt: 1 });
  await db.slides.bulkAdd([
    slide('s9', 9, null, ['Résumé of the chapter']),
    slide('s5', 5, ['Mitosis: division of the nucleus', 'Occurs in body cells'], ['My own words']),
    { ...slide('s7', 7, ['Meiosis makes gametes']), draftEdits: { 'suggest-a': { text: 'Unaccepted wording' } } },
  ]);
});

const find = async (query: string) => search((await loadSearchEntries()).entries, query);

it('finds slide text and notes, with where they are', async () => {
  expect(await find('mitosis')).toEqual([
    {
      id: 's5',
      to: '/lectures/l1/slides/s5',
      text: 'Mitosis: division of the nucleus',
      place: 'Biology 101 · Cell division · Slide 1',
    },
  ]);
  expect((await find('own words')).map((result) => result.text)).toEqual(['My own words']);
  expect((await find('gametes'))[0].place).toContain('Slide 2');
});

it('finds classes and lectures by name', async () => {
  expect((await find('biology')).map((result) => result.to)).toEqual(['/classes/c1']);
  expect((await find('cell division')).map((result) => result.to)).toContain('/lectures/l1');
});

it('needs every word, but not in one place', async () => {
  expect((await find('nucleus occurs')).map((result) => result.id)).toEqual(['s5']);
  expect((await find('biology mitosis')).map((result) => result.id)).toEqual(['s5']);
  expect(await find('mitosis gametes')).toEqual([]);
});

it('ignores capitals, accents and extra spaces', async () => {
  expect((await find('  RESUME  ')).map((result) => result.id)).toEqual(['s9']);
  expect((await find('résumé')).map((result) => result.id)).toEqual(['s9']);
  expect(await find('   ')).toEqual([]);
});

it('matches text however it was typed', async () => {
  await db.slides.add(slide('s11', 11, ['Newton’s law, CO₂ and eﬃcient heat', 'がくせい']));
  for (const query of ["newton's", 'newton’s', 'co2', 'efficient']) {
    expect((await find(query)).map((result) => result.id)).toEqual(['s11']);
  }
  // Voicing marks make a different word, unlike accents.
  expect(await find('かくせい')).toEqual([]);
});

it('leaves out suggestions the student has not accepted', async () => {
  expect(await find('unaccepted')).toEqual([]);
});

it('counts slides that have not been read, and names their lectures', async () => {
  expect((await loadSearchEntries()).unread).toEqual({ count: 1, lectures: ['Cell division'] });
});
