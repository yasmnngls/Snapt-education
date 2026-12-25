import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import type { ClassRecord } from '../types';
import { loadSearchEntries, search } from './search';

const MAX_RESULTS = 50;

function unreadNote({ count, lectures }: { count: number; lectures: string[] }) {
  if (count === 0) return '';
  const others = lectures.length - 2;
  const where = lectures.slice(0, 2).join(', ') + (others > 0 ? ` and ${others} more` : '');
  return count === 1
    ? `1 slide in ${where} has not been read yet. Open the lecture to include it.`
    : `${count} slides in ${where} have not been read yet. Open the lecture to include them.`;
}

/** Searches everything on the device. `classes` changes when the saved data does. */
export default function SearchPanel({ classes }: { classes: ClassRecord[] }) {
  const navigate = useNavigate();
  const saved: unknown = useLocation().state?.search;
  const [query, setQuery] = useState(typeof saved === 'string' ? saved : '');
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadSearchEntries>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = query.trim() !== '';

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    loadSearchEntries()
      .then((next) => {
        if (cancelled) return;
        setLoaded(next);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('Could not search on this device. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [active, classes]);

  const searched = useDeferredValue(query);
  const results = useMemo(() => (loaded ? search(loaded.entries, searched) : []), [loaded, searched]);

  /** Lets Back return to these results. Not kept in the address, which a reload would send to the server. */
  function rememberSearch() {
    navigate('.', { replace: true, state: { search: query } });
  }

  let summary = '';
  if (active && loaded) {
    if (results.length === 0) summary = 'No matches. Try fewer or shorter words.';
    else if (results.length > MAX_RESULTS) summary = `Showing the first ${MAX_RESULTS} of ${results.length} matches.`;
    else summary = `${results.length} ${results.length === 1 ? 'match' : 'matches'}`;
  }

  return (
    <search className="create-form">
      <label className="sr-only" htmlFor="search">Search your slides and notes</label>
      <div className="create-row search-field">
        <Icon name="search" />
        <input
          id="search"
          type="search"
          value={query}
          autoComplete="off"
          placeholder="Search your slides and notes"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {error && active && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <p className="search-summary" role="status">
        {summary && <span>{summary}</span>}
        {active && loaded && loaded.unread.count > 0 && <span>{unreadNote(loaded.unread)}</span>}
      </p>
      {active && results.length > 0 && (
        <ul className="card-list search-results" aria-label="Search results">
          {results.slice(0, MAX_RESULTS).map((result) => (
            <li key={result.id}>
              <Link className="card" to={result.to} onClick={rememberSearch}>
                <span className="card-title">{result.text}</span>
                <span className="card-meta">{result.place}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </search>
  );
}
