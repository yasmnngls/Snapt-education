import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import RenameTitle from '../components/RenameTitle';
import SlideThumb from '../components/SlideThumb';
import TopBar from '../components/TopBar';
import { db, deleteLecture, moveSlide } from '../db';
import { slideTitle } from '../editor/EditorSidebar';
import { writtenNotes } from '../editor/geometry';
import { downloadBlob, lectureToPdf, safeName } from '../export/exportSlide';
import { useReadingQueue } from '../read/useReadingQueue';
import type { ClassRecord, LectureRecord, SlideRecord } from '../types';

function noteCount(slide: SlideRecord) {
  const count = writtenNotes(slide.annotations).length;
  return count === 0 ? '' : `${count} ${count === 1 ? 'note' : 'notes'}`;
}

export default function LecturePage() {
  const { lectureId = '' } = useParams();
  const navigate = useNavigate();
  const [lecture, setLecture] = useState<LectureRecord | null | undefined>(undefined);
  const [course, setCourse] = useState<ClassRecord | null>(null);
  const [slides, setSlides] = useState<SlideRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [movedId, setMovedId] = useState<string | null>(null);
  const queue = useReadingQueue(slides);
  const queueStatus = useRef<HTMLParagraphElement>(null);
  const stripRef = useRef<HTMLUListElement>(null);
  const refocus = useRef<{ id: string; step: -1 | 1 } | null>(null);

  async function refresh(id: string) {
    const found = await db.lectures.get(id);
    setLecture(found ?? null);
    if (!found) return;
    setCourse((await db.classes.get(found.classId)) ?? null);
    const rows = await db.slides.where('lectureId').equals(id).sortBy('order');
    setSlides(rows);
  }

  useEffect(() => {
    refresh(lectureId).catch(() => setError('Could not open saved slides on this device.'));
  }, [lectureId]);

  // Moving a slide moves its buttons, which can drop keyboard focus.
  useEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target) return;
    const [earlier, later] = stripRef.current?.querySelectorAll<HTMLButtonElement>(`[data-move="${target.id}"]`) ?? [];
    const [pressed, other] = target.step < 0 ? [earlier, later] : [later, earlier];
    (pressed?.disabled ? other : pressed)?.focus();
  }, [slides]);

  function onRetry() {
    queue.retry();
    // The button disappears, so move keyboard focus to the progress.
    queueStatus.current?.focus();
  }

  async function onMove(slide: SlideRecord, step: -1 | 1) {
    // Cleared first, so moving two slides to the same position is announced twice.
    setMovedId(null);
    try {
      await moveSlide(slide.id, step);
    } catch {
      setError('Could not move the slide on this device. Try again.');
      return;
    }
    // Keeps the same slide objects, so their thumbnails do not reload.
    setSlides((current) => {
      const from = current.findIndex((row) => row.id === slide.id);
      const to = from + step;
      if (from < 0 || to < 0 || to >= current.length) return current;
      const rows = [...current];
      [rows[from], rows[to]] = [rows[to], rows[from]];
      return rows;
    });
    refocus.current = { id: slide.id, step };
    setMovedId(slide.id);
  }

  async function onDeleteSlide(slide: SlideRecord) {
    if (!window.confirm('Remove this slide from the lecture?')) return;
    await db.slides.delete(slide.id);
    setMovedId(null);
    await refresh(lectureId);
  }

  async function onRename(title: string) {
    if (!(await db.lectures.update(lectureId, { title }))) throw new Error('This lecture is no longer on this device.');
    setLecture((current) => current && { ...current, title });
  }

  async function onDeleteLecture() {
    if (!lecture) return;
    if (!window.confirm(`Delete ${lecture.title}? Its slides will be removed from this device.`)) return;
    await deleteLecture(lecture.id);
    navigate(course ? `/classes/${course.id}` : '/');
  }

  async function onPdf() {
    if (!lecture || slides.length === 0) return;
    setExporting(true);
    setError(null);
    try {
      const pdf = await lectureToPdf(slides);
      downloadBlob(pdf, `${safeName(lecture.title)}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the PDF.');
    } finally {
      setExporting(false);
    }
  }

  if (lecture === undefined) return <p className="loading">Loading lecture…</p>;
  if (!lecture) {
    return (
      <main className="page">
        <p className="lead">This lecture is not on this device.</p>
        <Link to="/">Back to classes</Link>
      </main>
    );
  }

  return (
    <div className="shell">
      <TopBar
        crumbs={[
          ...(course ? [{ label: course.name, to: `/classes/${course.id}` }] : []),
          { label: lecture.title },
        ]}
      />
      <main className="page page-wide">
        <RenameTitle kind="lecture" name={lecture.title} onRename={onRename} />
        {slides.length > 0 && (
          <div className="lecture-actions">
            <Link className="btn-primary" to={`/lectures/${lecture.id}/capture`}>
              <Icon name="plus" />
              Add slides
            </Link>
            {slides.some((slide) => writtenNotes(slide.annotations).length > 0) && (
              <Link className="btn-secondary" to={`/lectures/${lecture.id}/study`}>
                <Icon name="cards" />
                Study
              </Link>
            )}
            <button type="button" className="btn-secondary" onClick={() => void onPdf()} disabled={exporting}>
              <Icon name="download" />
              {exporting ? 'Exporting…' : 'Download PDF'}
            </button>
          </div>
        )}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <p className="queue-status" role="status" tabIndex={-1} ref={queueStatus}>
          {queue.current !== null && `Reading slide ${queue.current} of ${slides.length}. You can open any slide now.`}
        </p>
        {queue.failed > 0 && (
          <div className="alert" role="alert">
            Snapt could not read {queue.failed} {queue.failed === 1 ? 'slide' : 'slides'}. Check your connection.{' '}
            <button type="button" className="text-button" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
        <p className="sr-only" role="status">
          {movedId && `Slide moved to position ${slides.findIndex((row) => row.id === movedId) + 1} of ${slides.length}.`}
        </p>
        {slides.length === 0 ? (
          <div className="empty-panel">
            <p>Add slides from photos, screenshots or a PDF. Snapt reads them and suggests notes for you to approve.</p>
            <Link className="btn-primary" to={`/lectures/${lecture.id}/capture`}>
              <Icon name="plus" />
              Add slides
            </Link>
          </div>
        ) : (
          <ul className="slide-strip" ref={stripRef}>
            {slides.map((slide, index) => (
              <li key={slide.id}>
                <Link className="slide-card" to={`/lectures/${lecture.id}/slides/${slide.id}`}>
                  <SlideThumb slide={slide} />
                  <span className="slide-name">
                    <span className="sr-only">Slide </span>
                    <span className="slide-num">{index + 1}</span>
                    {slide.reading?.blocks.length ? <span className="slide-title">{slideTitle(slide, index)}</span> : null}
                  </span>
                </Link>
                <div className="slide-actions">
                  <span className="slide-notes">{noteCount(slide)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    data-move={slide.id}
                    aria-label={`Move slide ${index + 1} earlier`}
                    disabled={index === 0}
                    onClick={() => void onMove(slide, -1)}
                  >
                    <Icon name="back" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    data-move={slide.id}
                    aria-label={`Move slide ${index + 1} later`}
                    disabled={index === slides.length - 1}
                    onClick={() => void onMove(slide, 1)}
                  >
                    <Icon name="forward" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn is-danger"
                    aria-label={`Remove slide ${index + 1}`}
                    onClick={() => void onDeleteSlide(slide)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="text-button delete-lecture" onClick={() => void onDeleteLecture()}>
          Delete lecture
        </button>
      </main>
    </div>
  );
}
