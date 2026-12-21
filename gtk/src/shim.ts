// @ts-nocheck
import './schriften';
import './polyfill';
const g = globalThis as any;
// kein window: die Web-Pfade der App bleiben aus

// localStorage bleibt erhalten: eine JSON-Datei im Konfigurationsordner (Einstellungen, Drucker, gedruckte Sticker).
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
const speicherOrdner = GLib.build_filenamev([GLib.get_user_config_dir(), 'tonuino-studio-gtk']);
const speicherDatei = GLib.build_filenamev([speicherOrdner, 'speicher.json']);
const mem = new Map<string, string>();
try { const [ok, b] = GLib.file_get_contents(speicherDatei); if (ok) for (const [k, v] of Object.entries(JSON.parse(new TextDecoder().decode(b)))) mem.set(k, String(v)); } catch { /* noch nichts gespeichert */ }
let schreiben = 0;
const merken = () => {
  if (schreiben) return;
  schreiben = GLib.timeout_add(GLib.PRIORITY_LOW, 300, () => {
    schreiben = 0;
    try { GLib.mkdir_with_parents(speicherOrdner, 0o700); GLib.file_set_contents(speicherDatei, JSON.stringify(Object.fromEntries(mem))); } catch (e) { printerr('speicher: ' + e); }
    return false;
  });
};
g.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, String(v)); merken(); }, removeItem: (k) => { mem.delete(k); merken(); }, clear: () => { mem.clear(); merken(); }, key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
g.navigator ??= { userAgent: 'GJS', language: 'de-DE', languages: ['de-DE'], hardwareConcurrency: Math.max(2, GLib.get_num_processors()), get onLine() { try { return Gio.NetworkMonitor.get_default().network_available; } catch { return true; } } };
g.location ??= { href: 'app://tonuino/', search: '', hash: '', origin: 'app://tonuino', protocol: 'app:' };
g.addEventListener ??= () => {};
g.removeEventListener ??= () => {};
g.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
// Minimales DOM, nur damit Module der App beim Laden nicht stolpern. Sichtbar ist nur GTK.
function el(tag = 'div'): any {
  const e: any = { tagName: tag.toUpperCase(), dataset: {}, style: { setProperty() {}, removeProperty() {} }, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null, removeAttribute() {}, appendChild(c) { this.children.push(c); return c; }, append() {}, remove() {},
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, left: 0 }) };
  if (tag === 'canvas' && g.__neueLeinwand) return g.__neueLeinwand();
  return e;
}
g.document ??= { documentElement: el('html'), head: el('head'), body: el('body'), createElement: el, createElementNS: (_n, t) => el(t),
  addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
  fonts: { ready: Promise.resolve(), load: async () => [], check: () => true, add() {}, addEventListener() {} }, visibilityState: 'visible', hidden: false };
g.requestAnimationFrame ??= (f) => setTimeout(() => f(Date.now()), 16);
g.cancelAnimationFrame ??= (i) => clearTimeout(i);
