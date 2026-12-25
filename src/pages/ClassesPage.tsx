import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BackupPanel from '../backup/BackupPanel';
import HeroSlide from '../components/HeroSlide';
import Icon from '../components/Icon';
import TopBar from '../components/TopBar';
import { db, deleteClass } from '../db';
import SearchPanel from '../search/SearchPanel';
import type { ClassRecord } from '../types';

function formatWhen(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(timestamp);
}

export default function ClassesPage() {
  const navigate = useNavigate();
  // Null until loaded, so returning students never see the welcome first.
  const [classes, setClasses] = useState<ClassRecord[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hasHandwriting, setHasHandwriting] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const rows = await db.classes.orderBy('createdAt').reverse().toArray();
    const lectures = await Promise.all(rows.map((row) => db.lectures.where('classId').equals(row.id).count()));
    setCounts(Object.fromEntries(rows.map((row, index) => [row.id, lectures[index]])));
    setClasses(rows);
    setHasHandwriting((await db.profile.count()) > 0);
  }

  useEffect(() => {
    refresh().catch(() => {
      setClasses((current) => current ?? []);
      setError('Could not open saved slides on this device.');
    });
  }, []);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name the class first.');
      return;
    }
    const created: ClassRecord = { id: crypto.randomUUID(), name: trimmed.slice(0, 80), createdAt: Date.now() };
    await db.classes.add(created);
    navigate(`/classes/${created.id}`);
  }

  async function onDelete(course: ClassRecord) {
    if (!window.confirm(`Delete ${course.name}? Its lectures and slides will be removed from this device.`)) return;
    await deleteClass(course.id);
    await refresh();
  }

  const some = classes !== null && classes.length > 0;

  return (
    <div className="shell">
      <TopBar
        crumbs={[]}
        actions={
          <Link className="btn-secondary" to="/handwriting">
            <Icon name="pen" />
            Handwriting
          </Link>
        }
      />
      {classes && (
        <main className="page">
          {some ? (
            <h1 className="lead">Your classes</h1>
          ) : (
            <div className="hero">
              <div>
                <h1 className="lead">Turn lecture slides into handwritten study notes.</h1>
                <p className="sub">Add your slides. Snapt suggests notes, and you decide what stays.</p>
              </div>
              <HeroSlide />
            </div>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          {some && <SearchPanel classes={classes} />}
          {some && (
            <ul className="card-list">
              {classes.map((course) => (
                <li key={course.id}>
                  <Link className="card" to={`/classes/${course.id}`}>
                    <span className="card-title">{course.name}</span>
                    <span className="card-meta">
                      {counts[course.id] ?? 0} {counts[course.id] === 1 ? 'lecture' : 'lectures'} · Added {formatWhen(course.createdAt)}
                    </span>
                  </Link>
                  <button
                    type="button"
                    className="icon-btn is-danger"
                    aria-label={`Delete ${course.name}`}
                    onClick={() => void onDelete(course)}
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="create-form" onSubmit={(event) => void onCreate(event)}>
            <label htmlFor="class-name">{some ? 'Add a class' : 'Start with a class'}</label>
            <div className="create-row">
              <input
                id="class-name"
                value={name}
                maxLength={80}
                placeholder="Biology 101"
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
              <button type="submit" className="btn-primary">
                Create class
              </button>
            </div>
          </form>
          <BackupPanel canBackUp={some || hasHandwriting} onRestored={refresh} />
        </main>
      )}
    </div>
  );
}
