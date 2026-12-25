import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { canvasToBlob, OUTPUT_MAX, releaseCanvas, type SlideImage } from './prepareSlide';

// Only loaded when a student imports a PDF. The legacy build supports older phones and tablets.
GlobalWorkerOptions.workerSrc = workerUrl;

// Served by the readerFiles plugin in vite.config.ts.
const FILES_URL = `${import.meta.env.BASE_URL}pdf`;

export type PdfPages = {
  count: number;
  page: (number: number) => Promise<SlideImage>;
  close: () => Promise<void>;
};

export async function openPdf(file: File): Promise<PdfPages> {
  const task = getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: `${FILES_URL}/cmaps/`,
    iccUrl: `${FILES_URL}/iccs/`,
    standardFontDataUrl: `${FILES_URL}/standard_fonts/`,
    wasmUrl: `${FILES_URL}/wasm/`,
  });
  try {
    const doc = await task.promise;
    return {
      count: doc.numPages,
      async page(number) {
        const page = await doc.getPage(number);
        const canvas = document.createElement('canvas');
        try {
          const natural = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: OUTPUT_MAX / Math.max(natural.width, natural.height) });
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          // The default intent pauses while the tab is in the background.
          await page.render({ canvas, viewport, intent: 'print' }).promise;
          return { blob: await canvasToBlob(canvas), width: canvas.width, height: canvas.height };
        } finally {
          page.cleanup();
          releaseCanvas(canvas);
        }
      },
      close: () => task.destroy(),
    };
  } catch (error) {
    await task.destroy();
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new Error('This PDF has a password. Save a copy without one, then try again.');
    }
    if (error instanceof Error && error.name === 'InvalidPDFException') {
      throw new Error('This PDF is damaged or empty. Try another copy.');
    }
    throw new Error('Snapt could not open this PDF. Check your connection, then try again.');
  }
}
