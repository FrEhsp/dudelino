// Was die Mac-App vom System holt: Aufrufe an src-tauri und echte Menüs (NSMenu) an einer Stelle im Fenster.
// Im Browser (Vorschau, Klick-Tests) ist NATIV false; ui.tsx zeigt dann seine HTML-Menüs.
import { invoke } from '@tauri-apps/api/core';
import type { MenuItem } from '../../bs/ui';

/** Von src-tauri/src/mac_fenster.rs vor dem ersten Skript gesetzt: die Hauptversion von macOS. */
const mac = typeof window !== 'undefined' ? (window as unknown as { __DUDELINO_MAC__?: { version: number } }).__DUDELINO_MAC__ : undefined;
/** Die App läuft in ihrem Fenster auf einem Mac. */
export const NATIV = !!mac;
export const MACOS = mac?.version ?? 0;
export const rufe = <T>(befehl: string, args?: Record<string, unknown>) => invoke<T>(befehl, args);

if (typeof document !== 'undefined') {
  const h = document.documentElement;
  if (NATIV) { h.classList.add('macos', MACOS >= 26 ? 'macos-26' : 'macos-15'); h.dataset.macos = String(MACOS); }
  // <input type="checkbox" switch>: WebKit ab Safari 17.4, sonst zeichnet stil.css den Schalter.
  if ('switch' in HTMLInputElement.prototype) h.classList.add('kann-schalter');
}

/** Ein einzelnes & nähme das Menü für ein Tastenzeichen (Windows) und ließe es weg. */
const wort = (t: string) => t.replace(/&/g, '&&');
type Offen = { close(): Promise<void> };
/**
 * Jeder Punkt für sich angelegt, in `offen` gemerkt: Tauri hört auf einen Klick nur, solange es den Punkt gibt (einer, der
 * nur als Angabe in Menu.new steht, ist gleich wieder weg), und behält ihn, bis man ihn schließt.
 */
async function punkte(items: MenuItem[], offen: Offen[]) {
  const { MenuItem: Eintrag, CheckMenuItem, PredefinedMenuItem, Submenu } = await import('@tauri-apps/api/menu');
  const merke = async <T extends Offen>(p: Promise<T>) => { const x = await p; offen.push(x); return x; };
  return Promise.all(items.map(async (it) => {
    if (it.divider) return merke(PredefinedMenuItem.new({ item: 'Separator' }));
    if (it.header) return merke(Eintrag.new({ text: wort(it.header), enabled: false }));
    const text = wort(it.label ?? ''), enabled = !it.disabled;
    if (it.zahl) {
      const { wert, min, max, onWert } = it.zahl;
      const n = wert(), bis = Math.min(max, Math.max(12, n));
      const zahlen = await Promise.all(Array.from({ length: bis - min + 1 }, (_, i) => merke(CheckMenuItem.new({ text: String(min + i), checked: min + i === n, action: () => onWert(min + i) }))));
      return merke(Submenu.new({ text: `${text}: ${n}`, enabled, items: zahlen }));
    }
    const action = () => it.onClick?.();
    return merke(it.checked === undefined ? Eintrag.new({ text, enabled, action }) : CheckMenuItem.new({ text, enabled, checked: it.checked, action }));
  }));
}

/** Ein Menü des Systems an der Stelle x, y im Fenster. Fertig, wenn es wieder zu ist. */
export async function zeigeMenue(items: MenuItem[], x: number, y: number): Promise<void> {
  const [{ Menu }, { LogicalPosition }] = await Promise.all([import('@tauri-apps/api/menu'), import('@tauri-apps/api/dpi')]);
  const offen: Offen[] = [];
  try {
    const m = await Menu.new({ items: await punkte(items, offen) });
    offen.push(m);
    await m.popup(new LogicalPosition(x, y));
  } finally {
    // Der gewählte Punkt meldet sich erst nach dem Schließen: Menü und Punkte noch kurz behalten.
    setTimeout(() => { for (const o of offen.reverse()) void o.close().catch(() => undefined); }, 3000);
  }
}
