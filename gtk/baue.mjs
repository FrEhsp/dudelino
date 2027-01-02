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
const vorabPlugin = { name: 'vorab', setup(b) { b.onResolve({ filter: /^\.\/shim$/ }, () => ({ path: './vorab.js', external: true })); } };
const app = fileURLToPath(new URL('../', import.meta.url));
const env = { DEV: false, PROD: true, MODE: 'production', BASE_URL: './', VITE_SOURCES_CONTACT: process.env.VITE_SOURCES_CONTACT ?? '', VITE_WEB_ORIGIN: '', VITE_SOURCES_INDEX_URL: '', VITE_RELEASES_URL: process.env.VITE_RELEASES_URL ?? 'https://api.github.com/repos/FrEhsp/dudelino/releases/latest', VITE_DESKTOP_DOWNLOAD_URL: '', VITE_BENCH_HANDY: '', VITE_ANDROID_DOWNLOAD_URL: '' };
// PROBEN=1: mit den Schaltern für Tests und Bildschirmfotos (src/proben.ts, TONUINO_…). Die Pakete entstehen ohne.
const define = { __PROBEN__: process.env.PROBEN === '1' ? 'true' : 'false', __DESK__: "'linux'", __LOETPLAN__: "''", __DESKTOP_BUILD__: 'true', __LOCAL_SOURCES__: 'true', __SOURCES_ENABLED__: 'true', __SOURCES_BUNDLED__: 'false', 'import.meta.env': JSON.stringify(env) };
for (const [k, v] of Object.entries(env)) define[`import.meta.env.${k}`] = JSON.stringify(v);
// `teile`: Was erst später gebraucht wird (PDF, MP3-Kodierer, Verzeichnis der Quellen …), liegt in eigenen Dateien daneben
// (teil-….js). GJS liest und übersetzt beim Start die ganze Datei; so fällt fast die Hälfte davon weg.
// vorab.js holt nach, was GJS fehlt (shim.ts), und muss vor allen Teilen dran sein.
const bauen = (entry, outfile, teile = false) => build({
  entryPoints: [entry], bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
  ...(teile ? { outdir: path.dirname(outfile), splitting: true, entryNames: path.basename(outfile, '.js'), chunkNames: 'teil-[hash]', banner: { js: 'import "./vorab.js";' } } : { outfile }), external: ['./vorab.js', 'gi://*', 'system', 'cairo'], ...(process.env.WEB ? { format: 'iife' } : {}), define,
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'text', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.css': 'empty', '.hex': 'text', '.txt': 'text', '.md': 'text', '.wasm': 'binary' },
  nodePaths: [app + 'node_modules'], logLevel: 'warning', legalComments: 'none', plugins: [...(teile ? [vorabPlugin] : []), urlPlugin, kvPlugin, ohnePlugin], minifyWhitespace: true, minifySyntax: true, sourcemap: false,
});
// Titel und Beschreibungen maskiert src/klartext.ts; wer es selbst noch einmal tut, zeigt „&amp;“ auf dem Bildschirm.
{ const { readdirSync, readFileSync } = await import('node:fs');
  const src = new URL('src/', import.meta.url);
  const doppelt = readdirSync(src).filter((d) => d.endsWith('.ts') && d !== 'klartext.ts').flatMap((d) => readFileSync(new URL(d, src), 'utf8').split('\n').flatMap((z, i) =>
    (/(?:PreferencesGroup|PreferencesPage|StatusPage|Banner|\w*Row|gruppe|neuerTeil)\(\{.*\b(?:title|subtitle|description): *(?:GLib\.markup_escape_text|esc)\(/.test(z) && !/use_markup: true|Adw\.Toast\(/.test(z)) || /\.(?:title|subtitle|description) = (?:GLib\.markup_escape_text|esc)\(/.test(z) ? [`${d}:${i + 1}`] : []));
  if (doppelt.length) { console.error(`Text ist doppelt maskiert (klartext.ts tut es schon): ${doppelt.join(', ')}`); process.exit(1); } }
const programm = !process.env.WEB && (!process.argv[2] || /main\.ts$/.test(process.argv[2]));
const ziel = path.dirname(process.argv[3] ?? 'out/tonuino-studio.js');
if (programm) {
  // Teile vom letzten Bau: Ihre Namen ändern sich mit dem Inhalt.
  const { existsSync, readdirSync, rmSync } = await import('node:fs');
  if (existsSync(ziel)) for (const d of readdirSync(ziel)) if (/^teil-\w+\.js$/.test(d)) rmSync(path.join(ziel, d));
  await bauen('src/shim.ts', path.join(ziel, 'vorab.js'));
}
await bauen(process.argv[2] ?? 'src/main.ts', process.argv[3] ?? 'out/tonuino-studio.js', programm);
// Der MP3-Kodierer und der Sticker-Zeichner als eigene Prozesse (encoderprozess.ts) liegen neben dem Programm.
if (programm) for (const h of ['encoder-arbeiter', 'sticker-arbeiter']) await bauen(`src/${h}.ts`, path.join(ziel, `${h}.js`));
// Der Firmware-Baukasten liegt als Dateien neben der App.
const { cpSync } = await import('node:fs');
cpSync(app + 'public/firmware', new URL('out/firmware', import.meta.url).pathname.replace(/%20/g,' '), { recursive: true });
console.log('gebaut');
// Der Zeichen-Helfer für die Lötpläne liegt neben dem Programm (eigener Prozess, siehe loetplan.ts).
{ const { dirname, join } = await import('node:path'); cpSync(new URL('src/lp-zeichnen.js', import.meta.url).pathname, join(dirname(process.argv[3] ?? 'out/tonuino-studio.js'), 'lp-zeichnen.js')); }
