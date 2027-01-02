/**
 * Die Web-Version mit Bootstrap (src/bs) als installierbare App: Manifest, Symbole und Service Worker für
 * bootstrap.html. Der Service Worker steht in sw.js daneben.
 *
 * - Startet ohne Netz: die Seite, was sie zuerst lädt, und die Skripte und Stile aller Teile, die erst bei Bedarf
 *   laden, liegen nach dem ersten Besuch im Speicher des Workers. Schriften und Bilder holt er danach
 *   im Hintergrund, wenn die Seite es sagt (main.tsx).
 * - Teile, die erst bei Bedarf laden, kommen zuerst aus dem Speicher: auch wenn auf dem Server schon
 *   eine neue Version liegt.
 * - Lötplan: the three lists and the base plans of every board (about 3 MB, loetplanBasis) he fetches in the
 *   background with the extras and keeps for good; full plans and Fritzing files (bs-loetplan/gesamt/,
 *   about 140 MB) only what was shown.
 * - Neue Version: das Banner „Neu laden“ (regalextras.tsx) über newVersionWaiting aus src/app/pwa.ts.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export const PWA_ICONS = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'] as const;

/** The files bootstrap.html loads itself (script, style sheets, preloads), relative like the build writes them. */
export function shellFiles(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\s(?:src|href)="\.?\/?(assets\/[^"?#]+)"/g)) out.add(m[1]);
  return [...out].sort();
}

/** The version of a build: changes with any file below assets/ and with the page. */
export function buildVersion(assetNames: readonly string[], html: string): string {
  const h = createHash('sha256');
  for (const n of [...assetNames].sort()) h.update(`${n}\n`);
  h.update(html);
  return h.digest('hex').slice(0, 16);
}

/** Die Icons der Web-Version (Dudelino-Logo). */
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

/** Was der Worker im Hintergrund holt: Schriften und Bilder unter assets/. */
export function extras(assets: readonly string[]): string[] {
  return assets.filter((f) => /\.(woff2?|ttf|otf|png|jpe?g|webp|svg|gif)$/i.test(f));
}

/** The Lötplan files kept for good (relative to the page): the lists and the base plan of every board, PNG and vector. */
export function loetplanBasis(ordner = new URL('../../public-bs/bs-loetplan/', import.meta.url).pathname): string[] {
  if (!existsSync(ordner)) return [];
  const grund = readdirSync(ordner).filter((f) => /^TonUINO-.*\.(png|svgz)$/.test(f)).sort();
  return ['bs-loetplan/extras/zuordnung.json', 'bs-loetplan/quellen.json', 'bs-loetplan/gesamt/gesamtplaene.json', ...grund.map((f) => `bs-loetplan/${f}`)];
}

/**
 * Was die Seite laden darf (Content-Security-Policy), gleich hinter dem Zeichensatz: Skripte nur aus dem eigenen Ordner
 * und die zwei kleinen der Seite selbst (über ihre Prüfsumme). Eingeschleuster Text wird so nie zum Programm, das an die
 * offene SD-Karte kommt. wasm-unsafe-eval erlaubt nur WebAssembly (Chromaprint, core/audio/fingerprint.ts). Als meta in der Seite, damit es auf jedem Server gilt, auch mit karte.py.
 * Bilder, Töne und Anfragen dürfen überallhin: Cover, Entdecken, eine Box im Heimnetz (http://192.168…).
 */
export function mitRegeln(html: string): string {
  const kleine = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const regeln = [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${kleine.join(' ')}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' data: blob: https: http:",
    "connect-src 'self' data: blob: https: http:",
    // 'self': Cover-Dienst; ARD Sounds: der Player zum Reinhören in „Entdecken“ (nur nach Klick).
    "frame-src 'self' https://www.ardsounds.de",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  const neu = html.replace(/(<meta charset="UTF-8" ?\/?>)/i, `$1\n    <meta http-equiv="Content-Security-Policy" content="${regeln}" />`);
  if (neu === html) throw new Error('bootstrap.html: keine Stelle für die Content-Security-Policy');
  return neu;
}

/** Der Service Worker der Web-Version (web/scripts/bs/sw.js) mit Version und Dateien dieses Builds. */
export function workerQuelle(template: string, version: string, shell: readonly string[], first: readonly string[], extra: readonly string[], assets: readonly string[], loetplan: readonly string[] = []): string {
  const sw = template
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('__SHELL__', JSON.stringify(shell))
    .replace('__FIRST__', JSON.stringify(first))
    .replace('__EXTRAS__', JSON.stringify(extra))
    .replace('__ASSETS__', JSON.stringify(assets))
    .replace('__LOETPLAN__', JSON.stringify(loetplan));
  if (/__(VERSION|SHELL|FIRST|EXTRAS|ASSETS|LOETPLAN)__/.test(sw)) throw new Error('web/scripts/bs/sw.js: Platzhalter nicht ersetzt');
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
        const html = mitRegeln(typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source));
        const assets = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map')).sort();
        const version = buildVersion(assets, html);
        page.source = html.replace(/\n?[ \t]*<\/head>/, `\n${kopfZeilen(version)}  </head>`);
        // Skripte und Stile aller Teile gleich beim Einrichten; Schriften, Bilder und Worker erst, wenn sie gebraucht werden.
        const teile = assets.filter((f) => /\.(js|css)$/.test(f));
        const first = shellFiles(html);
        const shell = [...new Set([SEITE, 'favicon.svg', 'dudelo-icon.svg', 'manifest.webmanifest', ...first, ...teile, ...assets.filter((f) => f.endsWith('.svg'))])];
        const extra = extras(assets);
        const template = readFileSync(SW, 'utf8');
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: workerQuelle(template, version, shell, first, extra, assets, loetplanBasis()) });
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest() });
        for (const icon of PWA_ICONS) this.emitFile({ type: 'asset', fileName: `icons/${icon}`, source: readFileSync(new URL(icon, ICON_DIR)) });
      },
    },
  };
}
