// Start der Web-Version mit Bootstrap. Die App darunter (Zustand, Karte, Logik) ist dieselbe
// und in der Linux-App: src/app/state.ts, src/core, src/features. Nur die Oberfläche ist neu (src/bs).
import { render } from 'preact';
// Preact 11 schreibt Zahlen in style ohne px: das holt es nach.
import '../../../src/ui/style-units';
import { effect } from '@preact/signals';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import './adwaita.css';
import './mobil.css';
import { boot, card, catalog, settings } from '../../../src/app/state';
import { runsInstalled, startServiceWorker } from '../../../src/app/pwa';
import { createWebPlatform } from '../../../src/platform/web';
import type { AudioBackend } from '../../../src/platform/types';
import { App } from './app';
import { seiten, tab } from './fenster';

// Hell oder dunkel: wie die Einstellung sagt, sonst wie das System. Die Browserleiste (installiert, am Handy) folgt
// der Einstellung mit: beide theme-color-Zeilen aus scripts/bs/pwa.ts bekommen dieselbe Farbe.
const media = window.matchMedia('(prefers-color-scheme: dark)');
const KOPF = { light: '#ebebeb', dark: '#303030' } as const;
const farbe = () => {
  const t = settings.value.theme;
  const jetzt = t === 'auto' ? (media.matches ? 'dark' : 'light') : t;
  document.documentElement.setAttribute('data-bs-theme', jetzt);
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    m.content = t === 'auto' ? (/dark/.test(m.media) ? KOPF.dark : KOPF.light) : KOPF[jetzt === 'dark' ? 'dark' : 'light'];
  }
};
media.addEventListener('change', farbe);
effect(farbe);

// Die Ton-Verarbeitung lädt beim ersten Titel (mit SD-Karte kommt sie mit kartenteil.tsx), nicht mit dem Start.
let ton: Promise<AudioBackend> | undefined;
const mitTon = () => (ton ??= import('../../../src/core/audio/browserBackend').then((m) => m.createBrowserAudioBackend({ keepWorkersMs: 10_000 }))
  .catch((e) => { ton = undefined; throw e; }));
const audio: AudioBackend = {
  analyze: async (...a) => (await mitTon()).analyze(...a),
  check: async (...a) => (await mitTon()).check!(...a),
  openPcm: async (...a) => (await mitTon()).openPcm(...a),
};

/** Start gescheitert (kein Netz für ein nachgeladenes Teil, Browser zu alt): ein Satz und „Neu laden“ statt einer weißen Seite. */
function startFehler(e: unknown) {
  console.error(e);
  const app = document.getElementById('app')!;
  const offline = navigator.onLine === false;
  app.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'status-page';
  const h = document.createElement('h1');
  h.className = 'title-2';
  h.textContent = offline ? 'Keine Verbindung zum Internet' : 'Dudelino ließ sich nicht starten';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-secondary rounded-pill';
  b.textContent = 'Neu laden';
  b.onclick = () => location.reload();
  box.append(h, b);
  app.append(box);
}

/**
 * Für ohne Netz holt der Worker im Hintergrund nach (scripts/bs/sw.js), was zu einem Bereich gehört, sobald er einmal
 * offen war: Schriften und Logos für „Sticker drucken“, die Grundpläne (4 MB) für den Lötplan. Installiert: alles. Die
 * Bereiche bleiben gemerkt, damit nach einer neuen Version deren Dateien nachkommen.
 */
function vorratOhneNetz() {
  if (!navigator.serviceWorker) return;
  const KEY = 'dudelino-ohne-netz';
  let teile = new Set<string>();
  try { teile = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]); } catch { /* ohne Speicher gilt es für diesen Besuch */ }
  const hole = (...neu: string[]) => {
    for (const t of neu) teile.add(t);
    try { if (neu.length) localStorage.setItem(KEY, JSON.stringify([...teile])); } catch { /* wie oben */ }
    void navigator.serviceWorker.ready.then((r) => setTimeout(() => r.active?.postMessage({ type: 'extras', teile: [...teile], geladen: performance.getEntriesByType('resource').map((e) => e.name) }), 4000)).catch(() => undefined);
  };
  if (runsInstalled()) hole('app', 'sticker', 'loetplan');
  else hole();
  window.addEventListener('appinstalled', () => hole('app', 'sticker', 'loetplan'));
  effect(() => { if (tab.value === 'sticker' && !teile.has('sticker')) hole('sticker'); });
  effect(() => { if (seiten.value.some((s) => s.tag === 'loetplan') && !teile.has('loetplan')) hole('loetplan'); });
}

function starte() {
  boot({ ...createWebPlatform(audio), coverJsonp: async (url, signal) => (await import('./coverdienst')).frageCoverdienst(url, signal) });
  const app = document.getElementById('app')!;
  // Das Startbild aus bootstrap.html weicht der App.
  app.textContent = '';
  render(<App />, app);
  // Die Symbole der übrigen Seiten (vite.bs.config.ts, symboleAlsBilder).
  void import('virtual:bs-symbole-rest.css').catch(() => undefined);
  // Installierbar und ohne Netz zu starten; meldet eine neue Version (Banner in regalextras.tsx).
  startServiceWorker();
  vorratOhneNetz();
  // Fehlende Cover von selbst im Hintergrund, und welches bekannte Werk jeder Ordner ist. Beides braucht
  // eine SD-Karte (das zweite auch eine gemerkte Box): vorher laden sie nicht.
  const einmal = (da: () => boolean, lade: () => Promise<unknown>) => {
    let los = false;
    effect(() => { if (!los && da()) { los = true; setTimeout(() => void lade().catch(() => undefined), 1500); } });
  };
  // Wieder online: Dienste, die ohne Netz als „antwortet nicht“ galten, sofort wieder fragen (sonst 10 Minuten Pause).
  // Lädt das Stück nicht, war die Suche in dieser Sitzung auch noch nicht dran: Dann gibt es nichts zu vergessen.
  window.addEventListener('online', () => void import('../../../src/core/covers/net').then((n) => n.resetServiceHealth()).catch(() => undefined));
  einmal(() => card.value?.status === 'ready', () => import('../../../src/features/covers/autoCovers').then((a) => a.installAutoCovers()));
  einmal(() => !!catalog.value, () => import('../../../src/features/stickers/warmup').then((w) => w.installWarmup()));
}

try { starte(); } catch (e) { startFehler(e); }
