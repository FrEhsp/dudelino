// Baut out/tonuino-studio.js für GJS aus src/ und dem Kern im Hauptordner (../src).
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// "datei?url" (Vite): Schriften braucht GJS nicht als Daten, die kommen über fontconfig; Bilder als data:-URL.
const urlPlugin = { name: 'url', setup(b) {
  b.onResolve({ filter: /\?url$/ }, async (a) => {
    const r = await b.resolve(a.path.slice(0, -4), { kind: a.kind, resolveDir: a.resolveDir });
    return { path: r.path, namespace: !process.env.WEB && /\.(ttf|woff2?)$/.test(r.path) ? 'schrift' : 'file' };
  });
  b.onLoad({ filter: /.*/, namespace: 'schrift' }, (a) => ({ contents: 'export default ' + JSON.stringify(path.basename(a.path)), loader: 'js' }));
} };
// Kein IndexedDB in GJS: der Schlüsselspeicher der App liegt in Dateien (src/kv.ts).
const kvPlugin = { name: 'kv', setup(b) {
  b.onResolve({ filter: /(^|\/)idb$/ }, (a) => (process.env.WEB || !/platform[\/\\]web|platform\/web/.test(path.join(a.resolveDir, a.path)) ? undefined : { path: fileURLToPath(new URL('src/kv.ts', import.meta.url)) }));
} };
const app = fileURLToPath(new URL('../', import.meta.url));
const env = { DEV: false, PROD: true, MODE: 'production', BASE_URL: './', VITE_SOURCES_CONTACT: process.env.VITE_SOURCES_CONTACT ?? '', VITE_WEB_ORIGIN: '', VITE_SOURCES_INDEX_URL: '', VITE_RELEASES_URL: process.env.VITE_RELEASES_URL ?? '', VITE_DESKTOP_DOWNLOAD_URL: '', VITE_BENCH_HANDY: '', VITE_ANDROID_DOWNLOAD_URL: '' };
const define = { __DESKTOP_BUILD__: 'true', __LOCAL_SOURCES__: 'true', __SOURCES_ENABLED__: 'true', __SOURCES_BUNDLED__: 'false', __SELF_UPDATE__: 'false', 'import.meta.env': JSON.stringify(env) };
for (const [k, v] of Object.entries(env)) define[`import.meta.env.${k}`] = JSON.stringify(v);
const bauen = (entry, outfile) => build({
  entryPoints: [entry], bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
  outfile, external: ['gi://*', 'system', 'cairo'], ...(process.env.WEB ? { format: 'iife' } : {}), define,
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'text', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.css': 'empty', '.hex': 'text', '.txt': 'text', '.md': 'text', '.wasm': 'binary' },
  nodePaths: [app + 'node_modules'], logLevel: 'warning', legalComments: 'none', plugins: [urlPlugin, kvPlugin], minify: false, sourcemap: false,
});
await bauen(process.argv[2] ?? 'src/main.ts', process.argv[3] ?? 'out/tonuino-studio.js');
// Der MP3-Kodierer als eigener Prozess (encoderprozess.ts) liegt neben dem Programm.
if (!process.argv[2] || /main\.ts$/.test(process.argv[2])) await bauen('src/encoder-arbeiter.ts', path.join(path.dirname(process.argv[3] ?? 'out/tonuino-studio.js'), 'encoder-arbeiter.js'));
// Der Firmware-Baukasten liegt als Dateien neben der App (wie public/ in 0.7.4).
const { cpSync } = await import('node:fs');
cpSync(app + 'public/firmware', new URL('out/firmware', import.meta.url).pathname.replace(/%20/g,' '), { recursive: true });
console.log('gebaut');
// Der Zeichen-Helfer für die Lötpläne liegt neben dem Programm (eigener Prozess, siehe loetplan.ts).
{ const { dirname, join } = await import('node:path'); cpSync(new URL('src/lp-zeichnen.js', import.meta.url).pathname, join(dirname(process.argv[3] ?? 'out/tonuino-studio.js'), 'lp-zeichnen.js')); }
