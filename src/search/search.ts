import { db } from '../db';
import { writtenNotes } from '../editor/geometry';

export type SearchEntry = {
  id: string;
  to: string;
  place: string;
  texts: string[];
  /** Names a search may also match, once a word matches the entry's own text. */
  context: string;
};
export type SearchResult = { id: string; to: string; text: string; place: string };

/** Lower case, without accents, so "resume" finds "Résumé". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Collects the words on this device. Slides are visited one at a time, so their images are not kept in memory. */
export async function loadSearchEntries(): Promise<{ entries: SearchEntry[]; unread: number }> {
  const [classes, lectures] = await Promise.all([
    db.classes.orderBy('createdAt').reverse().toArray(),
    db.lectures.orderBy('createdAt').reverse().toArray(),
  ]);
  const slides = new Map<string, { id: string; texts: string[] }[]>();
  let unread = 0;
  await db.slides.orderBy('order').each((slide) => {
    if (!slide.reading) unread += 1;
    const texts = [
      ...writtenNotes(slide.annotations).map((note) => note.text),
      ...(slide.reading?.blocks ?? []).map((block) => block.text),
    ];
    const rows = slides.get(slide.lectureId);
    if (rows) rows.push({ id: slide.id, texts });
    else slides.set(slide.lectureId, [{ id: slide.id, texts }]);
  });

  const names = new Map(classes.map((course) => [course.id, course.name]));
  const entries: SearchEntry[] = [
    ...classes.map(({ id, name }) => ({ id, to: `/classes/${id}`, place: 'Class', texts: [name], context: '' })),
    ...lectures.map(({ id, classId, title }) => {
      const course = names.get(classId) ?? '';
      return { id, to: `/lectures/${id}`, place: course, texts: [title], context: course };
    }),
    ...lectures.flatMap(({ id: lectureId, classId, title }) =>
      (slides.get(lectureId) ?? []).map(({ id, texts }, index) => {
        const course = names.get(classId) ?? '';
        return {
          id,
          to: `/lectures/${lectureId}/slides/${id}`,
          place: `${course} · ${title} · Slide ${index + 1}`,
          texts,
          context: `${course} ${title}`,
        };
      }),
    ),
  ];
  return { entries, unread };
}

/** Finds entries that have every word of the query. */
export function search(entries: SearchEntry[], query: string): SearchResult[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.flatMap(({ id, to, place, texts, context }) => {
    const found = texts.map((text) => words.filter((word) => plain(text).includes(word)));
    const most = Math.max(0, ...found.map((matches) => matches.length));
    if (most === 0) return [];
    const matched = new Set([...found.flat(), ...words.filter((word) => plain(context).includes(word))]);
    if (words.some((word) => !matched.has(word))) return [];
    return [{ id, to, place, text: texts[found.findIndex((matches) => matches.length === most)] }];
  });
}
