import { useState } from 'react';
import { downloadBlob } from '../export/exportSlide';
import { createBackup, restoreBackup } from './backup';

const slideCount = (count: number) => `${count} ${count === 1 ? 'slide' : 'slides'}`;

export default function BackupPanel({ canBackUp, onRestored }: { canBackUp: boolean; onRestored: () => Promise<void> }) {
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: 'backup' | 'restore', task: () => Promise<string>, fallback: string) {
    setBusy(kind);
    setMessage(null);
    setError(null);
    try {
      setMessage(await task());
    } catch (err) {
      // Database errors have their own names and are not written for students.
      setError(err instanceof Error && err.name === 'Error' ? err.message : fallback);
    } finally {
      setBusy(null);
    }
  }

  function onBackup() {
    return run(
      'backup',
      async () => {
        const date = new Date();
        const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0'));
        downloadBlob(await createBackup(), `snapt-backup-${day.join('-')}.snapt`);
        return 'Backup downloaded. Keep it somewhere safe, like a cloud drive.';
      },
      'Could not make the backup. Try again.',
    );
  }

  function onRestore(file: File) {
    return run(
      'restore',
      async () => {
        // Refresh even if it stops early, so the page shows what was added.
        const { added, kept, handwriting } = await restoreBackup(file).finally(onRestored);
        const already = kept > 0 ? ` ${slideCount(kept)} already on this device ${kept === 1 ? 'was' : 'were'} left as is.` : '';
        const parts = [added > 0 || !handwriting ? slideCount(added) : '', handwriting ? 'your handwriting style' : ''];
        return `Restored ${parts.filter(Boolean).join(' and ')}.${already}`;
      },
      'Could not restore the backup. Try again.',
    );
  }

  return (
    <section className="backup" aria-labelledby="backup-title">
      <h2 id="backup-title">Backup</h2>
      <p className="sub">
        Your slides are only in this browser. A backup file holds all your classes, slides, notes and handwriting.
      </p>
      <div className="backup-actions">
        <button type="button" className="btn-secondary" onClick={() => void onBackup()} disabled={!canBackUp || busy !== null}>
          {busy === 'backup' ? 'Making backup…' : 'Download backup'}
        </button>
        <label className="btn-secondary backup-file" aria-disabled={busy !== null}>
          {busy === 'restore' ? 'Restoring…' : 'Restore from backup'}
          <input
            type="file"
            className="sr-only"
            disabled={busy !== null}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void onRestore(file);
            }}
          />
        </label>
      </div>
      <p className="sub" role="status">
        {message}
      </p>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
