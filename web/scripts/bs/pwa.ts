/**
 * Die Web-Version mit Bootstrap (src/bs) als installierbare App: Manifest, Symbole und Service Worker für
 * bootstrap.html, wie scripts/pwa.ts es für index.html der alten App macht (die bleibt unverändert; von dort
 * kommen Version und Liste der Startdateien). Der Service Worker ist ein eigener: scripts/bs/sw.js.
 *
 * - Startet ohne Netz: die Seite, was sie zuerst lädt, und die Skripte und Stile aller Teile, die erst bei Bedarf
 *   laden, liegen nach dem ersten Besuch im Speicher des Workers. Schriften, Bilder und lizenzen.json holt er danach
 *   im Hintergrund (Audit 2, Nr. 5), wenn die Seite es sagt (main.tsx).
 * - Teile, die erst bei Bedarf laden, kommen zuerst aus dem Speicher (Audit 2, Nr. 4): auch wenn auf dem Server schon
 *   eine neue Version liegt.
 * - Lötplan: the three lists and the base plans of every board (about 3 MB, loetplanBasis) he fetches in the
 *   background with the extras and keeps for good (Audit P5); full plans and Fritzing files (bs-loetplan/gesamt/,
 *   about 140 MB) only what was shown.
 * - Neue Version: das Banner „Neu laden“ (regalextras.tsx) über newVersionWaiting aus src/app/pwa.ts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { buildVersion, PWA_ICONS, shellFiles } from '../pwa.ts';

/** Die Icons der Web-Version (Dudelino-Logo, Frank 14.11.). */
const ICON_DIR = new URL('../../src/bs/pwa-icons/', import.meta.url);
const SW = new URL('./sw.js', import.meta.url);
const SEITE = 'bootstrap.html';
/** Hell und dunkel der Kopfleiste: die Farbe der Browserleiste (main.tsx setzt sie nach der Einstellung). */
export const KOPF_FARBE = { light: '#ebebeb', dark: '#303030' } as const;

/** Das Manifest der Web-Version: Farben wie die Kopfleiste (Adwaita), Start auf bootstrap.html. */
export function manifest(): string {
  return JSON.stringify({
    id: `./${SEITE}`,
    name: 'Dudelino für TonUINO',
    short_name: 'Dudelino',
    description: 'Titel auf die SD-Karte bringen, Karten einrichten, Sticker drucken.',
    lang: 'de',
    dir: 'ltr',
    start_url: `./${SEITE}`,
    scope: './',
    display: 'standalone',
    background_color: '#fafafa',
    theme_color: '#ebebeb',
    categories: ['utilities', 'education'],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  }, null, 2);
}

/** Was bootstrap.html in den Kopf bekommt. */
export function kopfZeilen(version: string): string {
  return [
    `<link rel="manifest" href="./manifest.webmanifest" />`,
    `<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />`,
    `<meta name="theme-color" content="${KOPF_FARBE.light}" media="(prefers-color-scheme: light)" />`,
    `<meta name="theme-color" content="${KOPF_FARBE.dark}" media="(prefers-color-scheme: dark)" />`,
    `<meta name="tonuino-build" content="${version}" />`,
  ].map((t) => `    ${t}\n`).join('');
}

/** Was der Worker im Hintergrund holt: Schriften und Bilder unter assets/, dazu lizenzen.json. */
export function extras(assets: readonly string[], weitere: readonly string[] = []): string[] {
  return [...assets.filter((f) => /\.(woff2?|ttf|otf|png|jpe?g|webp|svg|gif)$/i.test(f)), ...weitere];
}

/** The Lötplan files kept for good (relative to the page): the lists and the base plan of every board, PNG and vector. */
export function loetplanBasis(ordner = new URL('../../public-bs/bs-loetplan/', import.meta.url).pathname): string[] {
  if (!existsSync(ordner)) return [];
  const grund = readdirSync(ordner).filter((f) => /^TonUINO-.*\.(png|svgz)$/.test(f)).sort();
  return ['bs-loetplan/extras/zuordnung.json', 'bs-loetplan/quellen.json', 'bs-loetplan/gesamt/gesamtplaene.json', ...grund.map((f) => `bs-loetplan/${f}`)];
}

/** Der Service Worker der Web-Version (scripts/bs/sw.js) mit Version und Dateien dieses Builds. */
export function workerQuelle(template: string, version: string, shell: readonly string[], first: readonly string[], extra: readonly string[], assets: readonly string[], loetplan: readonly string[] = []): string {
  const sw = template
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('__SHELL__', JSON.stringify(shell))
    .replace('__FIRST__', JSON.stringify(first))
    .replace('__EXTRAS__', JSON.stringify(extra))
    .replace('__ASSETS__', JSON.stringify(assets))
    .replace('__LOETPLAN__', JSON.stringify(loetplan));
  if (/__(VERSION|SHELL|FIRST|EXTRAS|ASSETS|LOETPLAN)__/.test(sw)) throw new Error('scripts/bs/sw.js: Platzhalter nicht ersetzt');
  return sw;
}

/** Nur im Build der Web-Version (`an`), nie im Entwicklungsserver. */
export function bsPwaPlugin(an = true): Plugin {
  return {
    name: 'tonuino-bs-pwa',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(options, bundle) {
        if (!an || options.format !== 'es') return;
        const page = bundle[SEITE];
        if (!page || page.type !== 'asset') return;
        const html = typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source);
        const assets = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map')).sort();
        const version = buildVersion(assets, html);
        page.source = html.replace(/\n?[ \t]*<\/head>/, `\n${kopfZeilen(version)}  </head>`);
        // Skripte und Stile aller Teile gleich beim Einrichten; Schriften, Bilder und Worker erst, wenn sie gebraucht werden.
        const teile = assets.filter((f) => /\.(js|css)$/.test(f));
        const first = shellFiles(html);
        const shell = [...new Set([SEITE, 'favicon.svg', 'dudelo-icon.svg', 'manifest.webmanifest', ...first, ...teile])];
        const extra = extras(assets, bundle['lizenzen.json'] ? ['lizenzen.json'] : []);
        const template = readFileSync(SW, 'utf8');
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: workerQuelle(template, version, shell, first, extra, assets, loetplanBasis()) });
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest() });
        for (const icon of PWA_ICONS) this.emitFile({ type: 'asset', fileName: `icons/${icon}`, source: readFileSync(new URL(icon, ICON_DIR)) });
      },
    },
  };
}
