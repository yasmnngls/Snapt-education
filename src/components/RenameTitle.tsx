import { useRef, useState, type FormEvent } from 'react';
import Icon from './Icon';

/** A page title with a button to change it. `onRename` saves the new name. */
export default function RenameTitle({
  kind,
  name,
  onRename,
}: {
  kind: 'class' | 'lecture';
  name: string;
  onRename: (name: string) => Promise<void>;
}) {
  // Null while the title is showing.
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);

  function close() {
    returnFocus.current = true;
    setDraft(null);
    setError(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = (draft ?? '').trim().slice(0, 80);
    if (!trimmed) {
      setError(`Enter a ${kind} name first.`);
      inputRef.current?.focus();
      return;
    }
    try {
      if (trimmed !== name) await onRename(trimmed);
      close();
    } catch {
      setError('Could not save the name on this device. Reload the page, then try again.');
    }
  }

  if (draft === null) {
    return (
      <div className="title-row">
        <h1 className="lead">{name}</h1>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Rename ${kind}`}
          autoFocus={returnFocus.current}
          onClick={() => setDraft(name)}
        >
          <Icon name="pencil" />
        </button>
      </div>
    );
  }

  return (
    <form
      className="create-form rename-form"
      onSubmit={(event) => void onSubmit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <label htmlFor="rename">New {kind} name</label>
      <div className="create-row">
        <input
          id="rename"
          ref={inputRef}
          value={draft}
          maxLength={80}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
        />
        <button type="submit" className="btn-primary">Save</button>
        <button type="button" className="btn-ghost" onClick={close}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
