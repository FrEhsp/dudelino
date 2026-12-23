/*
 * Der Service Worker der Web-Version mit Bootstrap (bootstrap.html). scripts/bs/pwa.ts füllt die Platzhalter beim
 * Bauen. Gebaut nach src/pwa/sw.template.js der alten App (die bleibt, wie sie ist), mit diesen Unterschieden
 * (Audit 2, Nr. 4, 5, 24, 36):
 *
 * - Die Seite (bootstrap.html) kommt zuerst vom Server, wie ohne Service Worker: Neu laden bringt immer die neueste
 *   Version. Nur ohne Verbindung antwortet die Kopie dieser Version.
 * - Was die Seite selbst zuerst lädt (FIRST), holt der Browser mit Verbindung wie ohne Service Worker (aus seinem
 *   Zwischenspeicher; über den Worker zeichnete WebKit das erste Bild doppelt so spät). Ohne Verbindung die Kopie.
 * - Alle anderen Dateien unter assets/ (Teile, die erst bei Bedarf laden, Schriften, Bilder) kommen zuerst aus der
 *   Kopie: ihr Inhalt steht im Namen, die Kopie ist also nie veraltet. So geht ein Teil auch dann auf, wenn auf dem
 *   Server schon eine neue Version liegt (die alte Datei gibt es dort nicht mehr) oder der Server kurz nicht antwortet.
 * - Was viel wiegt, holt er im Hintergrund erst, wenn sein Bereich einmal offen war oder die App installiert ist; die
 *   Seite sagt es (Nachricht „extras“ mit den Teilen, main.tsx): Schriften und Logos für „Sticker drucken“, Listen und
 *   Grundpläne für den Lötplan. Vorher holte jeder erste Besuch 5 MB davon (fable-web-2312b, T3).
 * - Mit „Daten sparen“, an einer langsamen Leitung und am Handy holt er beim Einrichten nur die Startdateien; was sonst
 *   gebraucht wird, behält er beim ersten Mal (messung-web.md, M5).
 * - favicon.svg und manifest.webmanifest kommen vom Server, ohne Verbindung aus der Kopie (Audit P4).
 * - Antwortet der Server auf die Seite mit einem Fehler (5xx), kommt die Kopie wie ohne Verbindung (Audit P3).
 * - Lötplan (bs-loetplan/): vom Server; was einmal gezeigt wurde, bleibt als Kopie für ohne Netz (höchstens PLAENE
 *   Dateien, die ältesten gehen zuerst). The three lists and the base plans of every board (LOETPLAN) live in a store
 *   of their own that never drops anything, fetched in the background once the Lötplan was open or the app is installed
 *   (Audit P2, P5, T3).
 * - lizenzen.json (1 MB): vom Server, eine Kopie erst, wenn sie gezeigt wurde.
 * - Alles andere (die Liste von „Entdecken“, Hilfe-Bilder, Firmware, karte.py und was sonst daneben liegt, andere Server) geht unberührt durch.
 * - Eine neue Version wartet, bis „Neu laden“ gedrückt wird oder alle Fenster der alten zu sind. Sie lädt nie von
 *   selbst neu. Die Kopien einer alten Version gehen erst, wenn die neue übernimmt; die Teile der vorigen bleiben eine
 *   Version länger, denn ein zweiter Tab zeigt sie vielleicht noch und lädt daraus nach (Prüfung 22.12.2026, X6).
 */
/* eslint-disable no-restricted-globals */
const VERSION = '__VERSION__';
/** Beim Einrichten gespeichert: die Seite, was sie zuerst lädt, Skripte und Stile aller Teile, das Logo. Relativ zum Scope. */
const SHELL = __SHELL__;
/** Was die Seite selbst lädt (Skript, Stile, Vorabladen). */
const FIRST = __FIRST__;
/** Im Hintergrund gespeichert: Schriften und Bilder. */
const EXTRAS = __EXTRAS__;
/** Jede Datei unter assets/ dieser Version. */
const ASSETS = __ASSETS__;
/** Lötplan files kept for good: the lists and the base plans (PNG and vector). */
const LOETPLAN = __LOETPLAN__;
const SEITE = 'bootstrap.html';
/** Diese Adressen zeigen die Seite: der Ordner selbst und index.html (so legt der Server sie ab). */
const SEITEN = ['', SEITE, 'index.html'];
const LIZENZEN = 'lizenzen.json';

// Eigene Namen: die alte App räumt alles weg, was mit „tonuino-studio-“ beginnt und nicht ihr gehört.
const SHELL_CACHE = `tonuino-bs-${VERSION}`;
const ASSET_CACHE = 'tonuino-bs-assets';
const PLAN_CACHE = 'tonuino-bs-loetplan';
const PLAN_BASIS = 'tonuino-bs-loetplan-basis';
/** Die Teile (assets/) der vorigen Version, für Tabs, die sie noch zeigen. */
const VORIGE = 'tonuino-bs-vorige';
/** Copies of shown plans (pictures, layer files, Fritzing files); the lists and base plans do not count. */
const PLAENE = 80;
const basis = new Set(LOETPLAN);

/** Eine Kopie einer Datei, die die Seite eben geladen hat, so lange danach (dann hat der Browser sie schon selbst). */
const KEEP_AFTER_MS = 1500;

/** Die Seite kam aus der Kopie (keine Verbindung): ihre Dateien kommen auch aus den Kopien. */
let offline = false;

const scope = () => new URL(self.registration.scope);
const leitung = () => (self.navigator && self.navigator.connection) || {};
/** „Daten sparen“ im Browser oder eine langsame Leitung: nichts im Voraus laden. */
const sparen = () => !!leitung().saveData || /^(slow-2g|2g|3g)$/.test(leitung().effectiveType || '');
const handy = () => !!(self.navigator && self.navigator.userAgentData && self.navigator.userAgentData.mobile);
const inScope = (path) => new URL(path, scope()).href;
const first = new Set(FIRST);
const shell = new Set(SHELL);
/** Neben der Seite: Dateien außerhalb von assets/, die vom Server kommen und ohne Verbindung aus der Kopie. */
const daneben = new Set([...SHELL, ...EXTRAS].filter((path) => path !== SEITE && !path.startsWith('assets/')));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Die Seite fragt den Server neu (no-cache); der Rest wurde eben geladen und kommt aus dem Speicher des Browsers.
      Promise.all((sparen() || handy() ? SHELL.filter((path) => !path.startsWith('assets/') || first.has(path)) : SHELL).map((path) => cache.add(new Request(inScope(path), path === SEITE ? { cache: 'no-cache' } : {})))),
    ),
  );
});

/** Ein Speicher der Web-Version von früher (Name „tonuino-studio-…“, mit bootstrap.html darin)? */
async function alterEigener(name) {
  if (!/^tonuino-studio-/.test(name)) return false;
  const c = await caches.open(name);
  if (name === 'tonuino-studio-assets') {
    const reqs = await c.keys();
    return reqs.length > 0 && reqs.every((r) => r.url.startsWith(inScope('assets/')) && !ASSETS.includes(r.url.slice(inScope('').length)));
  }
  return !!(await c.match(inScope(SEITE)));
}

/** Vor dem Aufräumen: was es unter assets/ von der eben abgelösten Version gibt, in den Speicher VORIGE; was dort von noch früher liegt, geht. */
async function behalteVorige() {
  const alte = (await caches.keys()).filter((n) => n.startsWith('tonuino-bs-') && ![SHELL_CACHE, ASSET_CACHE, PLAN_CACHE, PLAN_BASIS, VORIGE].includes(n));
  // Derselbe Bau noch einmal aktiv geworden: nichts abgelöst.
  if (!alte.length) return;
  await caches.delete(VORIGE);
  const ziel = await caches.open(VORIGE);
  for (const name of [...alte, ASSET_CACHE]) {
    const c = await caches.open(name);
    for (const req of await c.keys()) {
      const path = req.url.slice(inScope('').length);
      if (path.startsWith('assets/') && !ASSETS.includes(path)) await ziel.put(req, await c.match(req));
    }
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Die Anfrage der Seite beginnt, während der Worker aufwacht: der Start wird nicht langsamer.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => undefined);
      await behalteVorige().catch(() => undefined);
      for (const name of await caches.keys()) {
        if (name.startsWith('tonuino-bs-') && name !== VORIGE && name !== SHELL_CACHE && name !== ASSET_CACHE && name !== PLAN_CACHE && name !== PLAN_BASIS) await caches.delete(name);
        else if (await alterEigener(name).catch(() => false)) await caches.delete(name);
      }
      const known = new Set(ASSETS.map(inScope));
      const assets = await caches.open(ASSET_CACHE);
      for (const req of await assets.keys()) if (!known.has(req.url)) await assets.delete(req);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'skip-waiting') self.skipWaiting();
  else if (data.type === 'version' && event.ports && event.ports[0]) event.ports[0].postMessage(VERSION);
  else if (data.type === 'extras') event.waitUntil((nachher = nachher.then(() => extras(data.teile || [], data.geladen || []))));
});

/** Zwei Nachrichten kurz nacheinander: eine nach der anderen, sonst lädt jede Datei doppelt. */
let nachher = Promise.resolve();
/** Was zu jedem Bereich gehört; „app“: alle Skripte und Stile, die sonst schon beim Einrichten kommen. */
const TEILE = { app: SHELL, sticker: EXTRAS, loetplan: LOETPLAN };

/** Für ohne Netz: was die Seite schon geladen hat, bevor der Worker da war (der Browser hat es noch), dann die genannten
 *  Teile, im Hintergrund, eins nach dem anderen, was noch fehlt. Fehler stören nicht. */
async function extras(teile, geladen) {
  const da = geladen.map((url) => url.slice(inScope('').length)).filter((path) => ASSETS.includes(path));
  for (const path of [...da, ...(sparen() ? [] : teile.flatMap((t) => TEILE[t] || []))]) {
    try {
      const req = new Request(inScope(path), path.endsWith('.json') ? { cache: 'no-cache' } : {});
      if (path.startsWith('assets/') && (await keptCopy(req))) continue;
      const cache = await caches.open(basis.has(path) ? PLAN_BASIS : path.startsWith('assets/') ? ASSET_CACHE : SHELL_CACHE);
      if (await cache.match(req)) continue;
      const res = await fetch(req);
      if (res.ok && res.status === 200 && !/text\/html/.test(res.headers.get('content-type') || '')) await cache.put(req, res);
    } catch {
      // Beim nächsten Mal wieder.
    }
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const base = scope().pathname;
  if (!url.pathname.startsWith(base)) return;
  const path = url.pathname.slice(base.length);
  if (req.mode === 'navigate') {
    if (SEITEN.includes(path)) event.respondWith(page(event));
    return;
  }
  if (path.startsWith('bs-loetplan/')) { event.respondWith(plan(req, path)); return; }
  if (path === LIZENZEN) { event.respondWith(vomServer(req, SHELL_CACHE, true)); return; }
  if (daneben.has(path)) { event.respondWith(vomServer(req, SHELL_CACHE)); return; }
  if (!path.startsWith('assets/')) return;
  // Ein zweiter Versuch mit Anhang (?n=…, fenster.tsx) ist dieselbe Datei.
  const datei = url.search ? new Request(inScope(path)) : req;
  if (first.has(path) && !url.search) {
    if (offline || (self.navigator && self.navigator.onLine === false)) event.respondWith(asset(datei));
    else event.waitUntil(keep(datei));
    return;
  }
  event.respondWith(asset(datei, url.search ? req : undefined));
});

async function page(event) {
  try {
    const early = await event.preloadResponse;
    const res = early || (await fetch(event.request));
    // Der Server antwortet mit einem Fehler (5xx): die Kopie wie ohne Verbindung (Audit P3).
    if (res.status >= 500) {
      const kept = await caches.match(inScope(SEITE), { cacheName: SHELL_CACHE });
      if (kept) {
        offline = true;
        return kept;
      }
    }
    offline = false;
    return res;
  } catch (err) {
    const kept = await caches.match(inScope(SEITE), { cacheName: SHELL_CACHE });
    if (kept) {
      offline = true;
      return kept;
    }
    throw err;
  }
}

const keptCopy = async (req) => (await caches.match(req, { cacheName: SHELL_CACHE })) || (await caches.match(req, { cacheName: ASSET_CACHE })) || (await caches.match(req, { cacheName: VORIGE }));

/** Datei unter assets/: die Kopie, sonst vom Server (und dann eine Kopie davon). */
async function asset(req, original) {
  const kept = await keptCopy(req);
  if (kept) return kept;
  const res = await fetch(original || req);
  if (res.ok && res.status === 200 && ASSETS.includes(new URL(req.url).pathname.slice(scope().pathname.length))) {
    const copy = res.clone();
    caches.open(ASSET_CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
  }
  return res;
}

/** Mit Verbindung: eine Kopie einer Datei, die die Seite lädt, für einen Start ohne Verbindung, falls noch keine da ist. */
async function keep(req) {
  try {
    if (await keptCopy(req)) return;
    // Etwas später: dann antwortet der Browser aus seinem Speicher, die Datei wird nicht doppelt geladen.
    await new Promise((resolve) => setTimeout(resolve, KEEP_AFTER_MS));
    const res = await fetch(req);
    if (res.ok && res.status === 200) await (await caches.open(ASSET_CACHE)).put(req, res);
  } catch {
    // Diesmal nicht gespeichert: beim nächsten Besuch wieder.
  }
}

/** Vom Server; geht das nicht (kein Netz, Fehler), die Kopie, falls eine da ist. `behalten`: eine Kopie davon anlegen. */
async function vomServer(req, cacheName, behalten) {
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) {
      if (behalten) { const copy = res.clone(); caches.open(cacheName).then((c) => c.put(req, copy)).catch(() => undefined); }
      return res;
    }
    return (await caches.match(req, { cacheName })) || res;
  } catch (err) {
    const kept = await caches.match(req, { cacheName });
    if (kept) return kept;
    throw err;
  }
}

const planKopie = async (req) => (await caches.match(req, { cacheName: PLAN_BASIS })) || (await caches.match(req, { cacheName: PLAN_CACHE }));

/** Lötplan: vom Server, eine Kopie für ohne Netz. Lists and base plans stay for good; of the other copies the oldest
 *  go when there are too many (Audit P2: before, the lists went first and the Lötplan was empty without network). */
async function plan(req, path) {
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && !/text\/html/.test(res.headers.get('content-type') || '')) {
      const copy = res.clone();
      (async () => {
        if (basis.has(path)) { await (await caches.open(PLAN_BASIS)).put(req, copy); return; }
        const c = await caches.open(PLAN_CACHE);
        await c.delete(req);
        await c.put(req, copy);
        const alle = await c.keys();
        for (const alt of alle.slice(0, Math.max(0, alle.length - PLAENE))) await c.delete(alt);
      })().catch(() => undefined);
      return res;
    }
    return (await planKopie(req)) || res;
  } catch (err) {
    const kept = await planKopie(req);
    if (kept) return kept;
    throw err;
  }
}
