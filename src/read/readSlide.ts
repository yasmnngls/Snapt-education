import { db } from '../db';
import type { SlideReading } from '../types';
import { recognizeSlide } from './ocr';
import { keepBlockIds } from './suggest';

type Job = { promise: Promise<SlideReading>; listeners: Set<(progress: number) => void> };

const jobs = new Map<string, Job>();

/**
 * Reads a slide and saves the result. A slide that is already being read is not read twice:
 * later callers share that reading. Without `again`, a saved reading is returned as it is.
 */
export function readSlide(
  slideId: string,
  { again = false, onProgress }: { again?: boolean; onProgress?: (progress: number) => void } = {},
): Promise<SlideReading> {
  let job = jobs.get(slideId);
  if (!job) {
    const listeners: Job['listeners'] = new Set();
    const promise = read(slideId, again, (progress) => listeners.forEach((listener) => listener(progress)));
    job = { promise, listeners };
    jobs.set(slideId, job);
    const done = () => jobs.delete(slideId);
    promise.then(done, done);
  }
  if (onProgress) job.listeners.add(onProgress);
  return job.promise;
}

async function read(slideId: string, again: boolean, onProgress: (progress: number) => void) {
  const slide = await db.slides.get(slideId);
  if (!slide) throw new Error('This slide is no longer on this device.');
  if (slide.reading && !again) return slide.reading;
  const found = await recognizeSlide(slide.imageBlob, slide.width, slide.height, onProgress);
  // Merge with the saved reading: the student may have reopened the slide and dismissed notes meanwhile.
  return db.transaction('rw', db.slides, async () => {
    const saved = (await db.slides.get(slideId))?.reading;
    const merged: SlideReading = {
      blocks: keepBlockIds(saved?.blocks ?? [], found),
      dismissedBlockIds: saved?.dismissedBlockIds ?? [],
      readAt: Date.now(),
    };
    await db.slides.update(slideId, { reading: merged, updatedAt: Date.now() });
    return merged;
  });
}
