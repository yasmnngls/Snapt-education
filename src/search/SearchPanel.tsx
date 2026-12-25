import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ClassRecord } from '../types';
import { loadSearchEntries, search } from './search';

const MAX_RESULTS = 50;

/** Searches everything on the device. `classes` changes when the saved data does. */
export default function SearchPanel({ classes }: { classes: ClassRecord[] }) {
  // Kept in the address, so going back from a result returns to the results.
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');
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

  function onChange(value: string) {
    setQuery(value);
    setParams(value.trim() ? { q: value } : {}, { replace: true });
  }

  let summary = '';
  if (active && loaded) {
    if (results.length === 0) summary = 'No matches. Try fewer or shorter words.';
    else if (results.length > MAX_RESULTS) summary = `Showing the first ${MAX_RESULTS} of ${results.length} matches.`;
    else summary = `${results.length} ${results.length === 1 ? 'match' : 'matches'}`;
  }

  return (
    <search className="create-form">
      <label htmlFor="search">Search your slides and notes</label>
      <div className="create-row">
        <input
          id="search"
          type="search"
          value={query}
          autoComplete="off"
          placeholder="Mitosis"
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {error && active && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <p className="search-summary" role="status">
        {summary}
      </p>
      {active && loaded && loaded.unread > 0 && (
        <p className="search-summary">
          {loaded.unread === 1 ? '1 slide has' : `${loaded.unread} slides have`} not been read yet, so{' '}
          {loaded.unread === 1 ? 'its' : 'their'} text is not included. Open the lecture to read{' '}
          {loaded.unread === 1 ? 'it' : 'them'}.
        </p>
      )}
      {active && results.length > 0 && (
        <ul className="card-list search-results" aria-label="Search results">
          {results.slice(0, MAX_RESULTS).map((result) => (
            <li key={result.id}>
              <Link className="card" to={result.to}>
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
