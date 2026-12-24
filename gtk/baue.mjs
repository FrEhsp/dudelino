// Baut out/tonuino-studio.js für GJS aus src/ und dem Kern im Hauptordner (../src).
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// "datei?url" (Vite): Schriften braucht GJS nicht als Daten, die kommen über fontconfig; Bilder als data:-URL.
const urlPlugin = { name: 'url', setup(b) {
  b.onResolve({ filter: /\?url$/ }, async (a) => {
    const r = await b.resolve(a.path.slice(0, -4), { kind: a.kind, resolveDir: a.resolveDir });
    // Nur der Dateiname: esbuild schreibt den Pfad ins Programm, sonst stünde dort der Ordner dessen, der baut.
    return !process.env.WEB && /\.(ttf|woff2?)$/.test(r.path) ? { path: path.basename(r.path), namespace: 'schrift' } : { path: r.path, namespace: 'file' };
  });
  b.onLoad({ filter: /.*/, namespace: 'schrift' }, (a) => ({ contents: 'export default ' + JSON.stringify(path.basename(a.path)), loader: 'js' }));
} };
// Kein IndexedDB in GJS: der Schlüsselspeicher der App liegt in Dateien (src/kv.ts).
const kvPlugin = { name: 'kv', setup(b) {
  b.onResolve({ filter: /(^|\/)idb$/ }, (a) => (process.env.WEB || !/platform[\/\\]web|platform\/web/.test(path.join(a.resolveDir, a.path)) ? undefined : { path: fileURLToPath(new URL('src/kv.ts', import.meta.url)) }));
} };
// jsPDF lädt diese drei nur für doc.html() und SVG-Bilder; das Programm nutzt beides nicht. In GJS wird alles beim Start mitgelesen.
const ohnePlugin = { name: 'ohne', setup(b) {
  b.onResolve({ filter: /^(html2canvas|canvg|dompurify)$/ }, (a) => (process.env.WEB ? undefined : { path: a.path, namespace: 'ohne' }));
  b.onLoad({ filter: /.*/, namespace: 'ohne' }, (a) => ({ contents: `throw new Error(${JSON.stringify(`${a.path} ist nicht eingebaut`)});`, loader: 'js' }));
} };
const app = fileURLToPath(new URL('../', import.meta.url));
const env = { DEV: false, PROD: true, MODE: 'production', BASE_URL: './', VITE_SOURCES_CONTACT: process.env.VITE_SOURCES_CONTACT ?? '', VITE_WEB_ORIGIN: '', VITE_SOURCES_INDEX_URL: '', VITE_RELEASES_URL: process.env.VITE_RELEASES_URL ?? 'https://api.github.com/repos/FrEhsp/dudelino/releases/latest', VITE_DESKTOP_DOWNLOAD_URL: '', VITE_BENCH_HANDY: '', VITE_ANDROID_DOWNLOAD_URL: '' };
const define = { __DESKTOP_BUILD__: 'true', __LOCAL_SOURCES__: 'true', __SOURCES_ENABLED__: 'true', __SOURCES_BUNDLED__: 'false', __SELF_UPDATE__: 'false', 'import.meta.env': JSON.stringify(env) };
for (const [k, v] of Object.entries(env)) define[`import.meta.env.${k}`] = JSON.stringify(v);
const bauen = (entry, outfile) => build({
  entryPoints: [entry], bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
  outfile, external: ['gi://*', 'system', 'cairo'], ...(process.env.WEB ? { format: 'iife' } : {}), define,
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'text', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.css': 'empty', '.hex': 'text', '.txt': 'text', '.md': 'text', '.wasm': 'binary' },
  nodePaths: [app + 'node_modules'], logLevel: 'warning', legalComments: 'none', plugins: [urlPlugin, kvPlugin, ohnePlugin], minify: false, sourcemap: false,
});
// Titel und Beschreibungen maskiert src/klartext.ts; wer es selbst noch einmal tut, zeigt „&amp;“ auf dem Bildschirm.
{ const { readdirSync, readFileSync } = await import('node:fs');
  const src = new URL('src/', import.meta.url);
  const doppelt = readdirSync(src).filter((d) => d.endsWith('.ts') && d !== 'klartext.ts').flatMap((d) => readFileSync(new URL(d, src), 'utf8').split('\n').flatMap((z, i) =>
    (/(?:PreferencesGroup|PreferencesPage|StatusPage|Banner|\w*Row|gruppe|neuerTeil)\(\{.*\b(?:title|subtitle|description): *(?:GLib\.markup_escape_text|esc)\(/.test(z) && !/use_markup: true|Adw\.Toast\(/.test(z)) || /\.(?:title|subtitle|description) = (?:GLib\.markup_escape_text|esc)\(/.test(z) ? [`${d}:${i + 1}`] : []));
  if (doppelt.length) { console.error(`Text ist doppelt maskiert (klartext.ts tut es schon): ${doppelt.join(', ')}`); process.exit(1); } }
await bauen(process.argv[2] ?? 'src/main.ts', process.argv[3] ?? 'out/tonuino-studio.js');
// Der MP3-Kodierer als eigener Prozess (encoderprozess.ts) liegt neben dem Programm.
if (!process.argv[2] || /main\.ts$/.test(process.argv[2])) await bauen('src/encoder-arbeiter.ts', path.join(path.dirname(process.argv[3] ?? 'out/tonuino-studio.js'), 'encoder-arbeiter.js'));
// Der Firmware-Baukasten liegt als Dateien neben der App (wie public/ in 0.7.4).
const { cpSync } = await import('node:fs');
cpSync(app + 'public/firmware', new URL('out/firmware', import.meta.url).pathname.replace(/%20/g,' '), { recursive: true });
console.log('gebaut');
// Der Zeichen-Helfer für die Lötpläne liegt neben dem Programm (eigener Prozess, siehe loetplan.ts).
{ const { dirname, join } = await import('node:path'); cpSync(new URL('src/lp-zeichnen.js', import.meta.url).pathname, join(dirname(process.argv[3] ?? 'out/tonuino-studio.js'), 'lp-zeichnen.js')); }
