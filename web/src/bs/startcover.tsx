// Die Logo-Karte mit einem echten Cover (Frank 14.11.2026): im Kopf vor dem Schriftzug und groß auf der Startseite ohne SD-Karte.
// Beim Laden wird EINMAL zufällig gewählt; Kopf und Startseite zeigen dasselbe.
// Reihenfolge: Cover aus der eigenen Sammlung (gemerkte Boxen), sonst ein klar erkennbares Sendungs-Cover aus Entdecken (startkarte-erlaubt.json;
// fehlt es im Cover-Speicher, holt der Speicher es), sonst das bisherige Logo. Gemeinfreie Bilder gestrichen (Frank 14.11. 17:59: „bleib bei denen aus den Empfehlungen“). Form und Farben wie in logo-cover-test/einbau/AUFTRAG.md.
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import { parseBoxMemory, memoryCatalog } from '../core/tonuino/remember';
import { kv } from '../platform/web/idb';
import { SCHRIFT_D } from './dudeloSchrift';
import { fotoModus } from './foto';
import startkarteErlaubt from './startkarte-erlaubt.json';

export interface StartCover {
  src: string;
  titel: string;
  ruecken: string;
  klappe: string;
  /** Entdecken-Eintrag, den ein Klick auf die große Karte öffnet, und die Folge darin. */
  quelle?: string;
  folge?: string;
}

/** undefined: wird noch gewählt; null: keins. In beiden Fällen steht das Dudelino-Zeichen da. */
export const startCover = signal<StartCover | null | undefined>(undefined);

const zufall = <T,>(xs: readonly T[]): T | undefined => (xs.length ? xs[Math.floor(Math.random() * xs.length)] : undefined);
const mitFrist = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

/* ------------------------------------------------------------ Farben vom Cover */

function rgbZuHls(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, l, 0];
  const d = max - min;
  const s = l <= 0.5 ? d / (max + min) : d / (2 - max - min);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h / 6) + 1) % 1, l, s];
}

function hlsZuHex(h: number, l: number, s: number): string {
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s, m1 = 2 * l - m2;
  const v = (hue: number) => {
    hue = ((hue % 1) + 1) % 1;
    if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6;
    if (hue < 0.5) return m2;
    if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6;
    return m1;
  };
  const c = s === 0 ? [l, l, l] : [v(h + 1 / 3), v(h), v(h - 1 / 3)];
  return '#' + c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

/**
 * Rücken- und Klappenfarbe aus den Pixeln (RGBA): acht Farben per Median-Schnitt, davon die häufigste kräftige
 * (Gelbtöne abgewertet), Rücken dunkel genug für die weiße Pille, Klappe hell. Wie farben.py im Logo-Thread.
 */
export function coverFarben(px: Uint8ClampedArray): { ruecken: string; klappe: string } {
  type Box = number[][];
  const alle: Box = [];
  for (let i = 0; i < px.length; i += 4) alle.push([px[i], px[i + 1], px[i + 2]]);
  const boxen: Box[] = [alle];
  while (boxen.length < 8) {
    let wahl = -1, groesste = 0;
    boxen.forEach((b, i) => {
      if (b.length < 2) return;
      const spanne = Math.max(...[0, 1, 2].map((k) => Math.max(...b.map((p) => p[k])) - Math.min(...b.map((p) => p[k]))));
      if (spanne > 0 && b.length > groesste) { groesste = b.length; wahl = i; }
    });
    if (wahl < 0) break;
    const b = boxen[wahl];
    const k = [0, 1, 2].reduce((best, kk) => {
      const sp = (x: number) => Math.max(...b.map((p) => p[x])) - Math.min(...b.map((p) => p[x]));
      return sp(kk) > sp(best) ? kk : best;
    }, 0);
    b.sort((p, q) => p[k] - q[k]);
    const mitte = b.length >> 1;
    boxen.splice(wahl, 1, b.slice(0, mitte), b.slice(mitte));
  }
  let best: [number, number, number] = [0.75, 0.5, 0.4], bestScore = -1;
  for (const b of boxen) {
    if (!b.length) continue;
    const m = [0, 1, 2].map((k) => b.reduce((n, p) => n + p[k], 0) / b.length / 255);
    const [h, l, s] = rgbZuHls(m[0], m[1], m[2]);
    const score = b.length * s ** 1.2 * (l > 0.15 && l < 0.85 ? 1 : 0.2) * (h > 0.11 && h < 0.22 ? 0.25 : 1);
    if (score > bestScore) { bestScore = score; best = [h, l, s]; }
  }
  const [h, , s0] = best;
  const s = Math.max(Math.min(s0, 0.75), 0.35);
  return { ruecken: hlsZuHex(h, 0.38, s), klappe: hlsZuHex(h, 0.92, Math.min(s, 0.55)) };
}

/** Lädt das Bild ganz (damit die Karte gleich mit Bild erscheint) und liest seine Farben. */
async function geladen(src: string, farben: boolean): Promise<{ ruecken: string; klappe: string } | null> {
  const img = new Image();
  img.src = src;
  await img.decode();
  if (img.naturalWidth < 100 || img.naturalHeight < 100) throw new Error('Bild zu klein');
  if (!farben) return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('kein Canvas');
  g.drawImage(img, 0, 0, 64, 64);
  return coverFarben(g.getImageData(0, 0, 64, 64).data);
}

/* ------------------------------------------------------------ Wahl beim Laden */

const MEMORY_PREFIX = 'box-memory:';
const THUMBS_PREFIX = 'box-memory-thumbs:';

/** Ein zufälliges Cover aus den gemerkten Boxen, oder undefined, wenn es keine gibt. */
async function eigenesCover(): Promise<StartCover | undefined> {
  // Eine Box zufällig, dann eins ihrer Cover: nur deren Vorschaubilder werden gelesen.
  const boxen = (await kv.keys(THUMBS_PREFIX)).map((k) => k.slice(THUMBS_PREFIX.length));
  let w: { id: string; ordner: string; th: { data?: Uint8Array; type?: string } } | undefined;
  for (const id of [...boxen].sort(() => Math.random() - 0.5)) {
    const t = (await kv.get<Record<string, { data?: Uint8Array; type?: string }>>(THUMBS_PREFIX + id)) ?? {};
    const ordner = zufall(Object.keys(t).filter((o) => t[o]?.data?.length));
    if (ordner) { w = { id, ordner, th: t[ordner] }; break; }
  }
  if (!w) return undefined;
  const th = w.th;
  const memory = parseBoxMemory(await kv.get(MEMORY_PREFIX + w.id));
  const titel = (memory && memoryCatalog(memory)?.folders[w.ordner]?.title) || '';
  const src = URL.createObjectURL(new Blob([th.data as BlobPart], { type: th.type || 'image/jpeg' }));
  const f = await geladen(src, true);
  return { src, titel, ...f! };
}

type Kandidat = { id: string; titel: string; cover: string; folge?: string };

/**
 * Die Cover für die Startkarte: nur Sendungs-Cover, die man klar erkennt (Frank 14.11. 19:42: „Alles, was man nicht klar erkennt,
 * das kann raus“), aus der festen Liste startkarte-erlaubt.json. Keine Folgen-Cover. Die Liste von Entdecken (200 kB) lädt dafür
 * nicht mehr (messung-web.md, M5); dass sie jede dieser Sendungen hat, prüft tests/bs/startcover.test.ts.
 */
export function startcoverAuswahl(): Kandidat[] {
  return (startkarteErlaubt.erlaubt as { id: string; titel: string; cover: string }[])
    .map((x) => ({ id: x.id, titel: x.titel.split(' – ')[0].trim() || x.titel, cover: x.cover }));
}

/** So lange sucht die Startkarte höchstens nach einem Cover; danach bleibt das Dudelino-Zeichen (Messung 22.12.2026, Fund 2). */
const HOECHSTENS_MS = 4000;
/** „Daten sparen“ im Browser: kein fremdes Cover. */
const datenSparen = () => typeof navigator !== 'undefined' && !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/**
 * Lässt sich das Bild laden? Als gewöhnliches <img>, ohne es zu lesen: schlägt das fehl (kein Netz, gesperrt), bleibt es
 * still. Ein fetch() meldet Firefox dagegen als Fehler der Seite (Schlussprüfung 23.12.2026, Nr. 7).
 */
const erreichbar = (url: string) => new Promise<boolean>((r) => {
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.onload = () => r(true);
  img.onerror = () => r(false);
  img.src = url;
});

/** Ein Entdecken-Cover, zufällig; gelingt eins nicht (offline, ohne CORS), noch ein zweites. Kleine Bilder (unter 100 px) zählen nicht. */
async function entdeckenCover(): Promise<StartCover | undefined> {
  const eintraege = startcoverAuswahl().sort(() => Math.random() - 0.5).slice(0, 2);
  if (!eintraege.length) return undefined;
  const { coverSrc, ensureCover, storedCover } = await import('../features/sources/coverCache');
  for (const e of eintraege) {
    if (!(await storedCover(e.cover)) && !(await mitFrist(erreichbar(e.cover), 3000))) continue;
    await mitFrist(ensureCover(e.cover), 3000);
    const src = coverSrc(e.cover);
    // Nur ein Bild aus dem Cover-Speicher (Blob): fremde Seiten ohne CORS geben keine Farben her.
    if (!src?.startsWith('blob:')) continue;
    const f = await geladen(src, true).catch(() => null);
    if (f) return { src, titel: e.titel, quelle: e.id, folge: e.folge, ...f };
  }
  return undefined;
}

async function waehle(nurEntdecken = false): Promise<StartCover | null> {
  const eigen = nurEntdecken ? undefined : await mitFrist(eigenesCover().catch(() => undefined), 3000);
  if (eigen) return eigen;
  return datenSparen() ? null : (await entdeckenCover()) ?? null;
}

let gestartet = false;
/** Einmal pro Laden der Seite. */
export function startCoverWaehlen(): void {
  if (gestartet) return;
  gestartet = true;
  void mitFrist(waehle(), HOECHSTENS_MS).then((c) => c ?? null).then((c) => { startCover.value = c; if (c) void tabBild(c); }, () => (startCover.value = null));
}

/**
 * Das Bild im Browser-Tab zeigt dasselbe Cover wie die Startkarte (Frank 14.11.): quadratisch mit dem Rücken links.
 * Ohne Cover bleibt das Dudelino-Zeichen; die Symbole im Manifest (Startbildschirm) bleiben immer Dudelino.
 */
async function tabBild(c: StartCover) {
  try {
    const bild = new Image();
    bild.src = c.src;
    await bild.decode();
    const n = 64, ruecken = 11, r = 9;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const g = cv.getContext('2d');
    if (!g) return;
    g.beginPath();
    g.roundRect(0, 0, n, n, r);
    g.clip();
    const w = n - ruecken, k = Math.min(bild.naturalWidth / w, bild.naturalHeight / n);
    const sw = w * k, sh = n * k;
    g.drawImage(bild, (bild.naturalWidth - sw) / 2, (bild.naturalHeight - sh) / 2, sw, sh, ruecken, 0, w, n);
    g.fillStyle = c.ruecken;
    g.fillRect(0, 0, ruecken, n);
    g.fillStyle = '#fffef9';
    g.beginPath();
    g.roundRect(2, 6, ruecken - 4, 6, 3);
    g.fill();
    const url = cv.toDataURL('image/png');
    for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')) l.remove();
    const l = document.createElement('link');
    l.rel = 'icon';
    l.type = 'image/png';
    l.href = url;
    document.head.appendChild(l);
  } catch {
    // Bild nicht lesbar (fremde Quelle ohne Freigabe): das Dudelino-Zeichen bleibt.
  }
}

// Fotos: „startcover:entdecken“ = ein Entdecken-Cover, „startcover:logo“ = bisheriges Logo.
fotoModus('startcover', async (arg) => {
  startCover.value = arg === 'logo' ? null : await waehle(true);
});

/* ------------------------------------------------------------ Zeichnen */

let naechsteId = 0;

/** Das Dudelino-Zeichen in denselben Maßen (bilder/dudelo-icon.svg). */
// Als Funktion: ein fest gemerktes Bild hielte über seine Eltern jede frühere Fassung der Seite im Speicher.
const zeichen = () => (
  <>
    <path d="M3.2 0H13V54H3.2Q0 54 0 50.8V3.2Q0 0 3.2 0Z" fill="#9c5d98" />
    <rect x="1.82" y="4.16" width="9.36" height="6.24" rx="3.12" fill="#fffef9" />
    <path d="M6.5 47.5V22.68" stroke="#fffef9" stroke-width="2.21" stroke-linecap="round" opacity=".9" />
    <rect x="14.4" y="0" width="40" height="54" fill="#f8c228" />
    <ellipse cx="31" cy="37" rx="6.51" ry="4.83" transform="rotate(-20 31 37)" fill="#23262c" />
    <rect x="35.41" y="13.9" width="2.94" height="23.1" fill="#23262c" />
    <path d="M36.88 13.9 Q39.4 22.3 46.75 24.4 Q42.55 26.5 38.35 23.35Z" fill="#23262c" />
    <path d="M55.8 0H82.8Q86 0 86 3.2V50.8Q86 54 82.8 54H55.8Z" fill="#f1e2ef" />
    <path d="M59.8 9H78.67M59.8 16H72.01" stroke="#9c5d98" stroke-width="3.6" stroke-linecap="round" />
  </>
);

/**
 * Rücken, Cover und Klappe im Kartenmaß 86 × 54 (Teile eines SVG mit diesen Koordinaten). Ohne Cover steht das
 * Dudelino-Zeichen da, die Karte ist nie leer; kommt das Cover, blendet es darüber ein und das Zeichen aus.
 */
function KartenTeile({ c }: { c: StartCover | null | undefined }) {
  const id = useMemo(() => `startcover-${++naechsteId}`, []);
  const gleich = useRef(!!c).current;
  if (gleich && c) return <CoverTeile c={c} id={id} />;
  return (
    <>
      <g class={`startcover-zeichen${c ? ' weg' : ''}`}>{zeichen()}</g>
      {c ? <g class="startcover-ein"><CoverTeile c={c} id={id} /></g> : null}
    </>
  );
}

function CoverTeile({ c, id }: { c: StartCover; id: string }) {
  return (
    <>
      <defs><clipPath id={id}><rect x="14.4" y="0" width="54" height="54" /></clipPath></defs>
      <path d="M3.2 0H13V54H3.2Q0 54 0 50.8V3.2Q0 0 3.2 0Z" fill={c.ruecken} />
      <rect x="1.82" y="4.16" width="9.36" height="6.24" rx="3.12" fill="#fffef9" />
      <path d="M6.5 47.5V22.68" stroke="#fffef9" stroke-width="2.21" stroke-linecap="round" opacity=".9" />
      <image href={c.src} x="14.4" y="0" width="54" height="54" preserveAspectRatio="xMidYMid slice" clip-path={`url(#${id})`} />
      <path d="M69.8 0H82.8Q86 0 86 3.2V50.8Q86 54 82.8 54H69.8Z" fill={c.klappe} />
      <path d="M72.6 9H83.2M72.6 16H79.6" stroke={c.ruecken} stroke-width="3.2" stroke-linecap="round" />
    </>
  );
}

/** Kopf: Karte mit Cover und Schriftzug „dudelino“ in einem Bild (Seitenverhältnis wie das Logo). Null: das bisherige Logo. */
export function CoverLogo({ hoehe, alt }: { hoehe: number; alt: ComponentChildren }) {
  const c = startCover.value;
  if (c === null) return <>{alt}</>;
  const breite = Math.round((hoehe * 291.71) / 57);
  return (
    <svg class="dudelo-coverlogo" viewBox="-1 -1 290.71 56" width={breite} height={hoehe} role="img" aria-label="Dudelino">
      <KartenTeile c={c} />
      <path class="schrift" transform="translate(98 43.74)" d={SCHRIFT_D} />
      <circle cx="111.44" cy="33.22" r="3.84" fill="#e8473b" />
      <circle cx="167.48" cy="33.22" r="3.82" fill="#f8c228" />
      <circle cx="274.17" cy="33.22" r="3.45" fill="#2f86d6" />
    </svg>
  );
}

/** Startseite: die große Karte (250 px). Der Name des Covers nur als Tooltip: darunter las er sich wie ein Teil der Meldung. Ohne Cover: das Dudelino-Zeichen. */
export function StartKarte({ oeffne }: { oeffne?: (quelle: string, folge?: string) => void }) {
  const c = startCover.value;
  const karte = (
    <svg class="startkarte-bild" viewBox="0 0 86 54" width="250" height={Math.round((250 * 54) / 86)} aria-hidden="true">
      <KartenTeile c={c} />
    </svg>
  );
  return (
    <div class="startkarte">
      {karte}
      {/* Der Knopf liegt über der Karte: kommt das Cover, bleibt das Bild darunter dasselbe und blendet nur um. */}
      {c?.quelle && oeffne ? <button type="button" class="btn btn-flat startkarte-knopf" title={c.titel} aria-label={`${c.titel} in Entdecken`} onClick={() => oeffne(c.quelle!, c.folge)} /> : null}
    </div>
  );
}
