// Start der Windows- und der Mac-App (vite.desk.config.ts tauscht src/bs/main.tsx dagegen aus). Dieselbe App wie im Web
// (src/bs), mit der Tauri-Platform: SD-Karten, NFC-Leser, USB und Drucken laufen über src-tauri. Im Browser geöffnet
// (Vorschau, Klick-Tests) läuft sie mit der Web-Platform.
import { render } from 'preact';
import '../../../src/ui/style-units';
import { effect } from '@preact/signals';
import './stile';
import { boot, card, catalog, settings } from '../../../src/app/state';
import { setUpdateCheck, updateCheckKnown, updateCheckOffered } from '../../../src/app/updatecheck';
import type { Platform } from '../../../src/platform/types';
import { isTauri } from '../../../src/platform/tauri/detect';
import { App } from '../bs/app';
import { starteDesktop } from '../bs/desktop';
import { Huelle, starteRahmen } from './system';

const media = window.matchMedia('(prefers-color-scheme: dark)');
let fensterFarbe: ((t: 'light' | 'dark' | null) => void) | null = null;
effect(() => {
  const t = settings.value.theme;
  const setze = () => document.documentElement.setAttribute('data-bs-theme', t === 'auto' ? (media.matches ? 'dark' : 'light') : t);
  setze();
  // Titelleiste und Menüs des Systems folgen der Einstellung mit.
  fensterFarbe?.(t === 'auto' ? null : t);
  media.addEventListener('change', setze);
  return () => media.removeEventListener('change', setze);
});

async function plattform(): Promise<Platform> {
  if (isTauri()) return (await import('../../../src/platform/tauri')).createTauriPlatform();
  const [{ createWebPlatform }, { createBrowserAudioBackend }] = await Promise.all([import('../../../src/platform/web'), import('../../../src/core/audio/browserBackend')]);
  return { ...createWebPlatform(createBrowserAudioBackend({ keepWorkersMs: 10_000 })), coverJsonp: async (url, signal) => (await import('../bs/coverdienst')).frageCoverdienst(url, signal) };
}

function startFehler(e: unknown) {
  console.error(e);
  const app = document.getElementById('app')!;
  app.innerHTML = '';
  const h = document.createElement('p');
  h.style.cssText = 'padding:48px;text-align:center';
  h.textContent = 'Dudelino ließ sich nicht starten.';
  app.append(h);
}

void plattform().then((p) => {
  boot(p);
  fensterFarbe = (t) => void p.setWindowTheme?.(t)?.catch(() => undefined);
  const t = settings.peek().theme;
  fensterFarbe(t === 'auto' ? null : t);
  // Ab Werk an, wie in der Linux-App; aus in den Einstellungen.
  if (updateCheckOffered(p.kind) && !updateCheckKnown()) setUpdateCheck(true);
  if (p.kind === 'desktop') starteDesktop(p);
  void import('../bs/papierkorb').then((m) => m.papierkorbStarten(p));
  starteRahmen(p);
  const app = document.getElementById('app')!;
  app.textContent = '';
  render(<Huelle><App /></Huelle>, app);
  // Fehlende Cover von selbst im Hintergrund, und welches bekannte Werk jeder Ordner ist: beides erst mit einer SD-Karte.
  const einmal = (da: () => boolean, lade: () => Promise<unknown>) => {
    let los = false;
    effect(() => { if (!los && da()) { los = true; setTimeout(() => void lade().catch(() => undefined), 1500); } });
  };
  einmal(() => card.value?.status === 'ready', () => import('../../../src/features/covers/autoCovers').then((a) => a.installAutoCovers()));
  einmal(() => !!catalog.value, () => import('../../../src/features/stickers/warmup').then((w) => w.installWarmup()));
}).catch(startFehler);
