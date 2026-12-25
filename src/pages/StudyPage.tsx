import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import TopBar from '../components/TopBar';
import { db } from '../db';
import { noteBox, writtenNotes } from '../editor/geometry';
import { renderSlidePng } from '../export/exportSlide';
import type { LectureRecord, Rect, SlideRecord } from '../types';

type Card = { slideId: string; url: string; boxes: Rect[] };

export default function StudyPage() {
  const { lectureId = '' } = useParams();
  const navigate = useNavigate();
  const [lecture, setLecture] = useState<LectureRecord | null | undefined>(undefined);
  const [slides, setSlides] = useState<SlideRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [card, setCard] = useState<Card | null>(null);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [spoken, setSpoken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nextButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([db.lectures.get(lectureId), db.slides.where('lectureId').equals(lectureId).sortBy('order')])
      .then(([found, rows]) => {
        if (cancelled) return;
        setSlides(rows.filter((slide) => writtenNotes(slide.annotations).length > 0));
        setLecture(found ?? null);
      })
      .catch(() => {
        if (!cancelled) setError('Could not open saved slides on this device. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [lectureId]);

  const slide = slides[index];
  // Numbered from the top of the slide, not in the order they were written.
  const notes = useMemo(
    () => (slide ? writtenNotes(slide.annotations).sort((a, b) => a.y - b.y || a.x - b.x) : []),
    [slide],
  );

  useEffect(() => {
    if (!slide) return;
    let cancelled = false;
    let url: string | null = null;
    // Loads the handwriting fonts too, so the notes can be measured afterwards.
    renderSlidePng(slide)
      .then((png) => {
        if (cancelled) return;
        url = URL.createObjectURL(png);
        // Set together, so a note is never visible before its cover.
        setCard({ slideId: slide.id, url, boxes: notes.map(noteBox) });
      })
      .catch(() => {
        if (!cancelled) setError('Could not open this slide. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [slide, notes]);

  function go(next: number) {
    setError(null);
    setCard(null);
    show([]);
    setIndex(next);
    // Previous turns off on the first slide, which would drop keyboard focus.
    if (next === 0) nextButton.current?.focus();
  }

  /** Shows exactly these notes. Screen readers hear the ones that were covered. */
  function show(ids: string[]) {
    const next = new Set(ids);
    setSpoken(
      notes
        // Numbered, so two notes with the same words are both announced.
        .map((note, position) => (next.has(note.id) && !shown.has(note.id) ? `Note ${position + 1}: ${note.text}` : ''))
        .filter(Boolean)
        .join('. '),
    );
    setShown(next);
  }

  function toggle(noteId: string) {
    show(shown.has(noteId) ? [...shown].filter((id) => id !== noteId) : [...shown, noteId]);
  }

  const alert = error && (
    <p className="alert" role="alert">
      {error}
    </p>
  );

  if (lecture === undefined) return alert ? <main className="page">{alert}</main> : <p className="loading">Loading lecture…</p>;
  if (!lecture) {
    return (
      <main className="page">
        <p className="lead">This lecture is not on this device.</p>
        <Link to="/">Back to classes</Link>
      </main>
    );
  }

  const last = index === slides.length - 1;
  const ready = card !== null && card.slideId === slide?.id;

  return (
    <div className="shell">
      <TopBar crumbs={[{ label: lecture.title, to: `/lectures/${lecture.id}` }, { label: 'Study' }]} />
      <main className="page page-wide study">
        {!slide ? (
          <>
            <h1 className="lead">Nothing to study yet.</h1>
            <p className="sub">Add notes to a slide first. Snapt covers them here, so you can test yourself.</p>
            <Link className="btn-primary after-text" to={`/lectures/${lecture.id}`}>
              Back to the lecture
            </Link>
          </>
        ) : (
          <>
            <div className="study-head">
              <p role="status">
                <strong>
                  Slide {index + 1} of {slides.length}
                </strong>
                <span>{shown.size === 0 ? 'Tap a cover to show its note.' : `${shown.size} of ${notes.length} notes shown`}</span>
              </p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => show(shown.size === notes.length ? [] : notes.map((note) => note.id))}
              >
                {shown.size === notes.length ? 'Hide all' : 'Show all'}
              </button>
            </div>
            {alert}
            <p className="sr-only" role="status">
              {spoken}
            </p>
            <div
              className="study-slide"
              style={{ aspectRatio: `${slide.width} / ${slide.height}`, ['--slide-ratio' as string]: slide.width / slide.height }}
            >
              {ready && (
                <>
                  <img src={card.url} alt={`Slide ${index + 1}, with its notes covered`} />
                  {notes.map((note, position) => {
                    const box = card.boxes[position];
                    const open = shown.has(note.id);
                    return (
                      <button
                        key={note.id}
                        type="button"
                        className={open ? 'study-cover is-open' : 'study-cover'}
                        aria-label={open ? `Hide note: ${note.text}` : `Show note ${position + 1} of ${notes.length}`}
                        onClick={() => toggle(note.id)}
                        style={{
                          left: `${(box.x / slide.width) * 100}%`,
                          top: `${(box.y / slide.height) * 100}%`,
                          width: `${(box.w / slide.width) * 100}%`,
                          height: `${(box.h / slide.height) * 100}%`,
                        }}
                      />
                    );
                  })}
                </>
              )}
            </div>
            <div className="study-nav">
              <button type="button" className="btn-secondary" disabled={index === 0} onClick={() => go(index - 1)}>
                Previous
              </button>
              <button
                ref={nextButton}
                type="button"
                className="btn-primary"
                onClick={() => (last ? navigate(`/lectures/${lecture.id}`) : go(index + 1))}
              >
                {last ? 'Finish' : 'Next'}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
