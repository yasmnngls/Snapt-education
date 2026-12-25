import { createReadStream, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const packageFile = (path: string) => new URL(`./node_modules/${path}`, import.meta.url);

/** Files tesseract.js would otherwise download from a public CDN. A browser loads one engine file. */
const READER_FILES = [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js/dist/worker.min.js.LICENSE.txt',
  'tesseract.js-core/LICENSE',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
].map((path) => [`ocr/${basename(path)}`, packageFile(path)] as const);

/** Fonts, character maps and image decoders pdf.js loads for the PDFs that need them. */
const PDF_FILES = [
  ['pdf/LICENSE', packageFile('pdfjs-dist/LICENSE')] as const,
  ...['cmaps', 'iccs', 'standard_fonts', 'wasm'].flatMap((folder) =>
    readdirSync(packageFile(`pdfjs-dist/${folder}`))
      // QuickJS runs scripts inside PDFs, which Snapt never does.
      .filter((name) => !/quickjs/i.test(name))
      .map((name) => [`pdf/${folder}/${name}`, packageFile(`pdfjs-dist/${folder}/${name}`)] as const),
  ),
];

const SERVED_FILES = new Map([...READER_FILES, ...PDF_FILES]);

function contentType(name: string) {
  if (name.endsWith('.js')) return 'text/javascript';
  return name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
}

/** Serves the text reader from /ocr and the PDF reader's files from /pdf, in development and in the build. */
function readerFiles(): Plugin {
  return {
    name: 'snapt-reader-files',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = (request.url ?? '').slice(1).split('?')[0];
        const file = SERVED_FILES.get(name);
        if (!file) return next();
        response.setHeader('Content-Type', contentType(name));
        createReadStream(file).on('error', next).pipe(response);
      });
    },
    generateBundle() {
      for (const [fileName, file] of SERVED_FILES) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), readerFiles()],
  server: { port: 5173 },
});
