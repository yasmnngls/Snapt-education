import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import TopBar from '../components/TopBar';
import { clampCrop, fileToImage, prepareSlideImage, renderRotatedPreview } from '../capture/prepareSlide';
import { importSlides, isPdf, type ImportResult } from '../capture/importSlides';
import { addSlide, db } from '../db';
import type { LectureRecord, NormCrop, Rotation } from '../types';

const HANDLES = ['nw', 'ne', 'sw', 'se'] as const;

export default function CapturePage() {
  const { lectureId = '' } = useParams();
  const navigate = useNavigate();
  const [lecture, setLecture] = useState<LectureRecord | null | undefined>(undefined);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState<Rotation>(0);
  const [crop, setCrop] = useState<NormCrop>({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const importJob = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const slidesLink = useRef<HTMLAnchorElement>(null);
  const previewRef = useRef<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    db.lectures
      .get(lectureId)
      .then((found) => setLecture(found ?? null))
      .catch(() => setError('Could not open this lecture.'));
  }, [lectureId]);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      importJob.current?.abort();
    };
  }, []);

  // The Stop button is gone once an import ends, so keyboard focus needs somewhere to go.
  useEffect(() => {
    if (result) (slidesLink.current ?? fileInput.current)?.focus();
  }, [result]);

  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    renderRotatedPreview(image, rotation)
      .then((blob) => {
        if (cancelled) return;
        if (previewRef.current) URL.revokeObjectURL(previewRef.current);
        const url = URL.createObjectURL(blob);
        previewRef.current = url;
        setPreviewUrl(url);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not preview that image.');
      });
    return () => {
      cancelled = true;
    };
  }, [image, rotation]);

  async function takeFiles(files: File[]) {
    if (files.length === 0 || importJob.current) return;
    setError(null);
    setResult(null);
    const [file] = files;
    if (files.length > 1 || isPdf(file)) return importAll(files);
    if (!file.type.startsWith('image/')) {
      setError('Use a PNG, JPEG or PDF.');
      return;
    }
    try {
      const next = await fileToImage(file);
      setImage(next);
      setRotation(0);
      setCrop({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that image. Use a PNG or JPEG.');
    }
  }

  async function importAll(files: File[]) {
    const job = new AbortController();
    importJob.current = job;
    setImporting('');
    try {
      const outcome = await importSlides(files, lectureId, { signal: job.signal, onProgress: setImporting });
      if (outcome.added > 0 && !outcome.stopped && !outcome.error && outcome.failed.length === 0) {
        navigate(`/lectures/${lectureId}`);
        return;
      }
      setResult(outcome);
    } catch {
      setError('Could not add these files. Try again.');
    } finally {
      importJob.current = null;
      setImporting(null);
    }
  }

  function startDrag(event: ReactPointerEvent, mode: 'move' | (typeof HANDLES)[number]) {
    event.preventDefault();
    event.stopPropagation();
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const start = { ...crop, px: event.clientX, py: event.clientY };
    setDragging(true);
    function move(next: PointerEvent) {
      const dx = (next.clientX - start.px) / rect.width;
      const dy = (next.clientY - start.py) / rect.height;
      setCrop(clampCrop(dragCrop(start, mode, dx, dy)));
    }
    function up() {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  async function onConfirm() {
    if (!image || saving) return;
    setSaving(true);
    setError(null);
    try {
      const prepared = await prepareSlideImage(image, rotation, crop);
      const slideId = await addSlide(lectureId, prepared);
      navigate(`/lectures/${lectureId}/slides/${slideId}`);
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Could not save the slide image.');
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

  const rotated =
    image && rotation % 180 !== 0
      ? { w: image.naturalHeight, h: image.naturalWidth }
      : { w: image?.naturalWidth ?? 1, h: image?.naturalHeight ?? 1 };

  return (
    <div className={image ? 'capture capture-dark' : 'shell'}>
      <TopBar
        dark={Boolean(image)}
        crumbs={[{ label: lecture.title, to: `/lectures/${lecture.id}` }, { label: 'Add slides' }]}
      />
      {!image ? (
        <main className="page">
          <h1 className="lead">Add slides</h1>
          <p className="sub">
            Each photo or PDF page becomes a slide. Snapt reads them and suggests notes for you to approve.
          </p>
          <p className="import-status" role="status">
            {importing !== null && (
              <>
                <strong>Adding slides</strong>
                <span>{importing || 'Opening your files'}</span>
              </>
            )}
            {result && (result.added > 0 || result.stopped) && (
              <strong>
                {`${result.stopped ? 'Stopped. ' : ''}Added ${result.added} ${result.added === 1 ? 'slide' : 'slides'}.`}
              </strong>
            )}
          </p>
          {result && result.added > 0 && (
            <Link className="btn-primary" ref={slidesLink} to={`/lectures/${lecture.id}`}>
              See the slides
            </Link>
          )}
          {importing !== null ? (
            <div className="import-controls">
              <button type="button" className="btn-secondary" autoFocus onClick={() => importJob.current?.abort()}>
                Stop
              </button>
              <p className="sub">Keep this page open until it finishes.</p>
            </div>
          ) : (
            <label
              className={dropping ? 'dropzone is-over' : 'dropzone'}
              onDragOver={(event) => {
                event.preventDefault();
                setDropping(true);
              }}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropping(false);
                void takeFiles([...event.dataTransfer.files]);
              }}
            >
              <input
                ref={fileInput}
                type="file"
                multiple
                accept="image/*,application/pdf,.pdf"
                onChange={(event) => {
                  void takeFiles([...(event.target.files ?? [])]);
                  event.target.value = '';
                }}
              />
              <span className="dropzone-icon">
                <Icon name="upload" size={22} />
              </span>
              <strong>Choose photos, screenshots or a PDF</strong>
              <span className="drop-hint">or drop them here</span>
            </label>
          )}
          {result?.error && (
            <p className="alert" role="alert">
              {result.error}
            </p>
          )}
          {result && result.failed.length > 0 && (
            <div className="alert" role="alert">
              <strong>Could not add:</strong>
              <ul>
                {result.failed.map(({ name, reason }, index) => (
                  <li key={index}>
                    {name}: {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
        </main>
      ) : (
        <>
          <div className="crop-frame">
            <div
              ref={frameRef}
              className="crop-image-wrap"
              style={{ aspectRatio: `${rotated.w} / ${rotated.h}`, ['--slide-ratio' as string]: String(rotated.w / rotated.h) }}
            >
              {previewUrl && <img src={previewUrl} alt="Slide to crop" draggable={false} />}
              <div
                className="crop-rect"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.w * 100}%`,
                  height: `${crop.h * 100}%`,
                }}
                onPointerDown={(event) => startDrag(event, 'move')}
              >
                {HANDLES.map((handle) => (
                  <button
                    key={handle}
                    type="button"
                    className={`crop-handle handle-${handle}`}
                    aria-label={`Crop ${handle}`}
                    onPointerDown={(event) => startDrag(event, handle)}
                  />
                ))}
              </div>
            </div>
          </div>
          <footer className="capture-bar">
            {error && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setRotation((current) => ((current + 90) % 360) as Rotation)}
              disabled={saving || dragging}
            >
              <Icon name="rotate" />
              Rotate
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setCrop({ x: 0, y: 0, w: 1, h: 1 })}
              disabled={saving}
            >
              Use the whole slide
            </button>
            <button type="button" className="btn-primary" onClick={() => void onConfirm()} disabled={saving || !previewUrl}>
              {saving ? 'Saving slide…' : 'Read this slide'}
            </button>
          </footer>
        </>
      )}
    </div>
  );
}

function dragCrop(
  start: NormCrop & { px: number; py: number },
  mode: 'move' | (typeof HANDLES)[number],
  dx: number,
  dy: number,
): NormCrop {
  let { x, y, w, h } = start;
  if (mode === 'move') return { x: x + dx, y: y + dy, w, h };
  if (mode.includes('w')) {
    x += dx;
    w -= dx;
  }
  if (mode.includes('e')) w += dx;
  if (mode.includes('n')) {
    y += dy;
    h -= dy;
  }
  if (mode.includes('s')) h += dy;
  return { x, y, w, h };
}
