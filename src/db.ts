import Dexie, { type EntityTable } from 'dexie';
import type { SlideImage } from './capture/prepareSlide';
import type { ClassRecord, HandProfile, LectureRecord, SlideRecord } from './types';

export const db = new Dexie('snapt') as Dexie & {
  classes: EntityTable<ClassRecord, 'id'>;
  lectures: EntityTable<LectureRecord, 'id'>;
  slides: EntityTable<SlideRecord, 'id'>;
  profile: EntityTable<HandProfile, 'id'>;
};

db.version(1).stores({
  classes: 'id, createdAt',
  lectures: 'id, classId, createdAt',
  slides: 'id, lectureId, order, updatedAt',
});

db.version(2).stores({
  classes: 'id, createdAt',
  lectures: 'id, classId, createdAt',
  slides: 'id, lectureId, order, updatedAt',
  profile: 'id',
});

export async function deleteClass(classId: string) {
  const lectures = await db.lectures.where('classId').equals(classId).toArray();
  const lectureIds = lectures.map((lecture) => lecture.id);
  await db.transaction('rw', [db.classes, db.lectures, db.slides], async () => {
    if (lectureIds.length > 0) {
      await db.slides.where('lectureId').anyOf(lectureIds).delete();
    }
    await db.lectures.where('classId').equals(classId).delete();
    await db.classes.delete(classId);
  });
}

export async function deleteLecture(lectureId: string) {
  await db.transaction('rw', [db.lectures, db.slides], async () => {
    await db.slides.where('lectureId').equals(lectureId).delete();
    await db.lectures.delete(lectureId);
  });
}

/** Adds a slide at the end of a lecture and returns its id. */
export async function addSlide(lectureId: string, { blob, width, height }: SlideImage) {
  return db.transaction('rw', [db.lectures, db.slides], async () => {
    if (!(await db.lectures.get(lectureId))) throw new Error('This lecture is no longer on this device.');
    const now = Date.now();
    return db.slides.add({
      id: crypto.randomUUID(),
      lectureId,
      order: await nextSlideOrder(lectureId),
      imageBlob: blob,
      width,
      height,
      annotations: [],
      createdAt: now,
      updatedAt: now,
    });
  });
}

/** Moves a slide one place earlier (-1) or later (1) in its lecture. */
export async function moveSlide(slideId: string, step: -1 | 1) {
  await db.transaction('rw', db.slides, async () => {
    const slide = await db.slides.get(slideId);
    if (!slide) return;
    const rows = await db.slides.where('lectureId').equals(slide.lectureId).sortBy('order');
    const from = rows.findIndex((row) => row.id === slideId);
    const to = from + step;
    if (to < 0 || to >= rows.length) return;
    [rows[from], rows[to]] = [rows[to], rows[from]];
    // Renumber the lecture, because slides can share an order number.
    for (const [index, row] of rows.entries()) {
      if (row.order !== index + 1) await db.slides.update(row.id, { order: index + 1 });
    }
  });
}

async function nextSlideOrder(lectureId: string) {
  const slides = await db.slides.where('lectureId').equals(lectureId).toArray();
  return slides.reduce((max, slide) => Math.max(max, slide.order), 0) + 1;
}
