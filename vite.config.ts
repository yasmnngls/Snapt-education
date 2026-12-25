import { createReadStream, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Files tesseract.js would otherwise download from a public CDN. A browser loads one engine file. */
const READER_FILES = new Map(
  [
    'tesseract.js/dist/worker.min.js',
    'tesseract.js/dist/worker.min.js.LICENSE.txt',
    'tesseract.js-core/LICENSE',
    'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  ].map((path) => [basename(path), new URL(`./node_modules/${path}`, import.meta.url)]),
);

/** Serves the text reader from /ocr, in development and in the build. */
function textReader(): Plugin {
  return {
    name: 'snapt-text-reader',
    configureServer(server) {
      server.middlewares.use('/ocr', (request, response, next) => {
        const name = (request.url ?? '').slice(1).split('?')[0];
        const file = READER_FILES.get(name);
        if (!file) return next();
        response.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        createReadStream(file).on('error', next).pipe(response);
      });
    },
    generateBundle() {
      for (const [name, file] of READER_FILES) {
        this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), textReader()],
  server: { port: 5173 },
});
