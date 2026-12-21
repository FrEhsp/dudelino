// Start der Web-Version mit Bootstrap. Die App darunter (Zustand, Karte, Logik) ist dieselbe wie in 0.7.4
// und in der GTK-App: src/app/state.ts, src/core, src/features. Nur die Oberfläche ist neu (src/bs).
import { render } from 'preact';
// Preact 11 schreibt Zahlen in style ohne px: das holt es nach (wie die alte App).
import '../ui/style-units';
import { effect } from '@preact/signals';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import './adwaita.css';
import { boot, settings } from '../app/state';
import { startServiceWorker } from '../app/pwa';
import { App } from './app';

// Hell oder dunkel: wie die Einstellung sagt, sonst wie das System. Die Browserleiste (installiert, am Handy) folgt
// der Einstellung mit (Audit 2, Nr. 57): beide theme-color-Zeilen aus scripts/bs/pwa.ts bekommen dieselbe Farbe.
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

async function plattform() {
  const [{ createWebPlatform }, { createBrowserAudioBackend }] = await Promise.all([import('../platform/web'), import('../core/audio/browserBackend')]);
  return createWebPlatform(createBrowserAudioBackend({ keepWorkersMs: 10_000 }));
}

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

void plattform().then((p) => {
  boot(p);
  const app = document.getElementById('app')!;
  // Das Startbild aus bootstrap.html weicht der App.
  app.textContent = '';
  render(<App />, app);
  // Installierbar und ohne Netz zu starten; meldet eine neue Version (Banner in regalextras.tsx).
  startServiceWorker();
  // Danach holt der Worker Schriften, Logos und Lizenztexte im Hintergrund, für den Betrieb ohne Netz (scripts/bs/sw.js).
  try { void navigator.serviceWorker?.ready.then((r) => setTimeout(() => r.active?.postMessage({ type: 'extras' }), 4000)).catch(() => undefined); } catch { /* ohne Service Worker */ }
  // Fehlende Cover von selbst im Hintergrund, und welches bekannte Werk jeder Ordner ist (wie 0.7.4).
  setTimeout(() => {
    void import('../features/covers/autoCovers').then((a) => a.installAutoCovers()).catch(() => undefined);
    void import('../features/stickers/warmup').then((w) => w.installWarmup()).catch(() => undefined);
  }, 1500);
}).catch(startFehler);
