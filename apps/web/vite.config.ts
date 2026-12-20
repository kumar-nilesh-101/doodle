import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Where Excalidraw's fonts are served from, so drawings work without the internet. */
const EXCALIDRAW_ASSETS = '/excalidraw-assets/';
const here = fileURLToPath(new URL('.', import.meta.url));
// npm workspaces hoist packages to the repo root, so look there too.
const excalidrawFonts = [here, resolve(here, '../..')]
  .map((d) => join(d, 'node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod', 'fonts'))
  .find((d) => existsSync(d))!;

/** Serves Excalidraw's fonts in development and copies them into the build (from Tackboard). */
function excalidrawAssets(): Plugin {
  let outDir = 'dist';
  return {
    name: 'excalidraw-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(`${EXCALIDRAW_ASSETS}fonts/`, (req, res, next) => {
        const file = normalize(join(excalidrawFonts, decodeURIComponent((req.url ?? '').split('?')[0])));
        if (!file.startsWith(excalidrawFonts) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', file.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      cpSync(excalidrawFonts, join(outDir, EXCALIDRAW_ASSETS, 'fonts'), { recursive: true });
    },
  };
}

/** Moves Excalidraw's base64 WebAssembly into real .wasm files (from Tackboard). */
function excalidrawWasm(): Plugin {
  return {
    name: 'excalidraw-wasm',
    apply: 'build',
    transform: {
      filter: { id: /@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/]chunk-\w+\.js$/, code: '"AGFzbQ' },
      handler(code) {
        let count = 0;
        const out = code.replace(/\w+\("(AGFzbQ[A-Za-z0-9+/=]+)"\)/g, (_, base64: string) => {
          const ref = this.emitFile({ type: 'asset', name: `excalidraw-subset-${++count}.wasm`, source: Buffer.from(base64, 'base64') });
          return `new Uint8Array(await (await fetch(import.meta.ROLLUP_FILE_URL_${ref})).arrayBuffer())`;
        });
        return count ? { code: out, map: null } : null;
      },
    },
  };
}

const api = process.env.API_TARGET ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [react(), tailwindcss(), excalidrawAssets(), excalidrawWasm()],
  define: { 'process.env.IS_PREACT': JSON.stringify('false') },
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    port: 5173,
    proxy: { '/api': { target: api, ws: true } },
  },
  build: { chunkSizeWarningLimit: 1500 },
});
