import { useEffect, useRef, useState } from 'react';
import type { SlideRecord } from '../types';
import { readSlide } from './readSlide';

/** Reads the lecture's unread slides one at a time while the page is open. */
export function useReadingQueue(slides: SlideRecord[]) {
  const read = useRef(new Set<string>());
  const [current, setCurrent] = useState<number | null>(null);
  const [failed, setFailed] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const isRead = (slide: SlideRecord) => Boolean(slide.reading) || read.current.has(slide.id);
    void (async () => {
      let failures = 0;
      setFailed(0);
      for (const slide of slides.filter((row) => !isRead(row))) {
        if (cancelled) return;
        setCurrent(slides.filter(isRead).length + failures + 1);
        try {
          await readSlide(slide.id);
          read.current.add(slide.id);
        } catch {
          failures += 1;
        }
      }
      if (cancelled) return;
      setCurrent(null);
      setFailed(failures);
    })();
    return () => {
      cancelled = true;
    };
  }, [slides, attempt]);

  return { current, failed, retry: () => setAttempt((value) => value + 1) };
}
