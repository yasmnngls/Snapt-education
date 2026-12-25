import { db } from '../db';
import { writtenNotes } from '../editor/geometry';

export type SearchEntry = {
  id: string;
  to: string;
  place: string;
  texts: string[];
  /** The same texts, ready to compare. Prepared once, so typing stays quick. */
  folded: string[];
  /** Names a search may also match, once a word matches the entry's own text. */
  context: string;
};
export type SearchResult = { id: string; to: string; text: string; place: string };

/** So "resume" finds "Résumé", "co2" finds "CO₂" and either apostrophe finds the other. */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’]/g, "'")
    .toLowerCase();

const entry = (id: string, to: string, place: string, texts: string[], context = ''): SearchEntry => ({
  id,
  to,
  place,
  texts,
  folded: texts.map(plain),
  context: plain(context),
});

/** Collects the words on this device. Slides are visited one at a time, so their images are not kept in memory. */
export async function loadSearchEntries(): Promise<{
  entries: SearchEntry[];
  unread: { count: number; lectures: string[] };
}> {
  const [classes, lectures] = await Promise.all([
    db.classes.orderBy('createdAt').reverse().toArray(),
    db.lectures.orderBy('createdAt').reverse().toArray(),
  ]);
  const slides = new Map<string, { id: string; texts: string[] }[]>();
  let count = 0;
  const unreadIn = new Set<string>();
  await db.slides.orderBy('order').each((slide) => {
    if (!slide.reading) {
      count += 1;
      unreadIn.add(slide.lectureId);
    }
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
    ...classes.map(({ id, name }) => entry(id, `/classes/${id}`, 'Class', [name])),
    ...lectures.map(({ id, classId, title }) => {
      const course = names.get(classId) ?? '';
      return entry(id, `/lectures/${id}`, course, [title], course);
    }),
    ...lectures.flatMap(({ id: lectureId, classId, title }) =>
      (slides.get(lectureId) ?? []).map(({ id, texts }, index) => {
        const course = names.get(classId) ?? '';
        const place = `${course} · ${title} · Slide ${index + 1}`;
        return entry(id, `/lectures/${lectureId}/slides/${id}`, place, texts, `${course} ${title}`);
      }),
    ),
  ];
  const unreadLectures = lectures.filter(({ id }) => unreadIn.has(id)).map(({ title }) => title);
  return { entries, unread: { count, lectures: unreadLectures } };
}

/** Finds entries that have every word of the query. */
export function search(entries: SearchEntry[], query: string): SearchResult[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.flatMap(({ id, to, place, texts, folded, context }) => {
    const found = folded.map((text) => words.filter((word) => text.includes(word)));
    const most = Math.max(0, ...found.map((matches) => matches.length));
    if (most === 0) return [];
    const matched = new Set([...found.flat(), ...words.filter((word) => context.includes(word))]);
    if (words.some((word) => !matched.has(word))) return [];
    return [{ id, to, place, text: texts[found.findIndex((matches) => matches.length === most)] }];
  });
}
