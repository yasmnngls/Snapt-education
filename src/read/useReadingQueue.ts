import { useEffect, useRef, useState } from 'react';
import type { SlideRecord } from '../types';
import { readSlide } from './readSlide';

/** Reads the lecture's unread slides one at a time while the page is open. */
export function useReadingQueue(slides: SlideRecord[]) {
  // Kept outside the effect, so moving or removing a slide does not repeat work or retry failures.
  const outcomes = useRef(new Map<string, 'read' | 'failed'>());
  const [current, setCurrent] = useState<number | null>(null);
  const [failed, setFailed] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const isDone = (slide: SlideRecord) => Boolean(slide.reading) || outcomes.current.has(slide.id);
    void (async () => {
      for (const slide of slides.filter((row) => !isDone(row))) {
        setCurrent(slides.filter(isDone).length + 1);
        const outcome = await readSlide(slide.id).then(
          () => 'read' as const,
          () => 'failed' as const,
        );
        outcomes.current.set(slide.id, outcome);
        if (cancelled) return;
      }
      setCurrent(null);
      setFailed(slides.filter((slide) => outcomes.current.get(slide.id) === 'failed').length);
    })();
    return () => {
      cancelled = true;
    };
  }, [slides, attempt]);

  function retry() {
    for (const [id, outcome] of outcomes.current) if (outcome === 'failed') outcomes.current.delete(id);
    setFailed(0);
    setAttempt((value) => value + 1);
  }

  return { current, failed, retry };
}
