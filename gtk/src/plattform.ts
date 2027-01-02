// Die Plattform der Desktop-App (src/platform/tauri), nur mit dem Dienst statt der Tauri-WebView.
import { createTauriPlatform } from '../../src/platform/tauri';
import { starteDienst } from './dienst';
import { holen } from './netz';
import GLib from 'gi://GLib';
import { testboxEinbauen } from './testbox';

export function erstellePlattform() {
  const ipc = starteDienst();
  const p = createTauriPlatform({ ipc, os: 'linux', nativeFetch: holen as any });
  (globalThis as any).__ipc = ipc;
  testboxEinbauen(p);
  // Test im Container: Entdecken über libsoup (mit Proxy) statt über den Dienst, der direkt ins Netz geht.
  if ((__PROBEN__ ? GLib.getenv('TONUINO_NETZ_SOUP') : null) && p.sourcesList) (p.sourcesList as any).fetch = async (url, init: any = {}) => { printerr('soup ' + url); try { const r = await holen(url, init); printerr('soup ok ' + r.status + ' ' + url); return r; } catch (e) { printerr('soup fehler ' + e); throw e; } };
  // Neue Listen-Quellen, die der mitgelieferte Dienst noch nicht kennt (www.srf.ch, Web d15e7f42): über libsoup,
  // nur https und nur diese Hosts, wie sources_net.rs.
  const NEU = new Set(['www.srf.ch']);
  if (!(__PROBEN__ ? GLib.getenv('TONUINO_NETZ_SOUP') : null) && p.sourcesList) {
    const dienstHolen = p.sourcesList.fetch;
    (p.sourcesList as any).fetch = async (url, init: any = {}) => {
      let u: URL | null = null;
      try { u = new URL(String(url)); } catch { /* geht an den Dienst, der lehnt ab */ }
      if (!u || u.protocol !== 'https:' || u.port || u.username || !NEU.has(u.hostname.toLowerCase())) return dienstHolen(url, init);
      return holen(u.href, { ...init, headers: { ...(init.headers ?? {}), 'User-Agent': 'TonUINO-Studio-Quellen/1.0 (Desktop-App)' } });
    };
  }
  return { p, ipc };
}
