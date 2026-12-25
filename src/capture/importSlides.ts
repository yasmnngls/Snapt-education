import { addSlide } from '../db';
import { fileToImage, prepareSlideImage, type SlideImage } from './prepareSlide';

export type ImportFailure = { name: string; reason: string };
export type ImportResult = {
  added: number;
  failed: ImportFailure[];
  stopped: boolean;
  /** Set when saving failed, which ends the import. */
  error?: string;
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/** Slide2 comes before Slide10. */
export function byName(files: File[]) {
  return [...files].sort((a, b) => collator.compare(a.name, b.name));
}

class SaveError extends Error {}

/** Adds one slide per image or PDF page, one at a time so a long lecture fits in memory. */
export async function importSlides(
  files: File[],
  lectureId: string,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (label: string) => void },
): Promise<ImportResult> {
  const result: ImportResult = { added: 0, failed: [], stopped: false };

  async function add(name: string, load: () => Promise<SlideImage>) {
    let image: SlideImage;
    try {
      image = await load();
    } catch (error) {
      result.failed.push({ name, reason: error instanceof Error ? error.message : 'Could not read this file.' });
      return;
    }
    if (signal.aborted) return;
    try {
      await addSlide(lectureId, image);
    } catch (error) {
      const full = error instanceof Error && /QuotaExceeded/.test(`${error.name} ${error.message}`);
      throw new SaveError(
        full
          ? 'This device is out of space. Free some up, then add the rest.'
          : 'Could not save the slides on this device. Go back to the lecture and try again.',
      );
    }
    result.added += 1;
  }

  async function addPages(file: File) {
    const { openPdf } = await import('./pdfPages').catch(() => {
      throw new Error('Snapt could not load its PDF reader. Check your connection, then try again.');
    });
    const pdf = await openPdf(file);
    try {
      for (let number = 1; number <= pdf.count && !signal.aborted; number++) {
        onProgress(`${file.name}, page ${number} of ${pdf.count}`);
        await add(`${file.name}, page ${number}`, () =>
          pdf.page(number).catch(() => {
            throw new Error('Could not read this page.');
          }),
        );
      }
    } finally {
      await pdf.close();
    }
  }

  const sorted = byName(files);
  try {
    for (const [index, file] of sorted.entries()) {
      if (signal.aborted) break;
      onProgress(sorted.length > 1 ? `${file.name}, file ${index + 1} of ${sorted.length}` : file.name);
      if (isPdf(file)) {
        try {
          await addPages(file);
        } catch (error) {
          if (error instanceof SaveError) throw error;
          const reason = error instanceof Error ? error.message : 'Could not read this PDF.';
          result.failed.push({ name: file.name, reason });
        }
      } else {
        await add(file.name, async () => {
          if (!file.type.startsWith('image/')) throw new Error('Use a PNG, JPEG or PDF.');
          return prepareSlideImage(await fileToImage(file), 0, WHOLE);
        });
      }
    }
  } catch (error) {
    if (!(error instanceof SaveError)) throw error;
    result.error = error.message;
  }
  result.stopped = signal.aborted;
  return result;
}
