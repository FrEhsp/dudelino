// Zeichnet einige Sticker ohne Karte (ohne Cover) in allen Looks. Läuft in GJS (mit Leinwand) und im Browser;
// beide Ergebnisse nebeneinander zeigen, ob die Leinwand wie ein echtes Canvas zeichnet.
// @ts-nocheck
import { folderSticker } from '../../src/features/stickers/content';
import { DEFAULT_DESIGN } from '../../src/features/stickers/design';
import { BUILTIN_TEMPLATES } from '../../src/core/stickers/templates';
import { renderPreview } from '../../src/features/stickers/pipeline';
import { loadAllTitleFaces } from '../../src/features/stickers/fonts';
import { renderKeySticker } from '../../src/features/stickers/keystickers';
import { keyStickers } from '../../src/core/stickers/keysymbols';
import { getTemplate } from '../../src/core/stickers/templates';
export async function vergleich(): Promise<string[]> {
  if ((globalThis as any).__nurTasten || (globalThis as any).ARGV?.includes?.('tasten')) {
    const t = getTemplate('round-30'); const out = [];
    for (const s of [...keyStickers(3, { marks: 'both', shortPressVolume: true }), ...keyStickers(5, { marks: 'both', shortPressVolume: true })]) {
      const b = await renderKeySticker(s.mark, t, 'white', 6, 0).convertToBlob({ type: 'image/png' });
      const u = new Uint8Array(await b.arrayBuffer()); let x = ''; for (let i = 0; i < u.length; i += 0x8000) x += String.fromCharCode(...u.subarray(i, i + 0x8000)); out.push(btoa(x));
    }
    return out;
  }
  await loadAllTitleFaces?.();
  const items = [folderSticker(1, 'Konzert am Herd'), folderSticker(2, 'Unter meinem Bett 8'), folderSticker(12, 'Die drei Fragezeichen Folge 1')];
  const out = [];
  for (const style of ['tape', 'blur', 'bild', 'full']) for (const it of items) {
    const c = await renderPreview(it, { design: { ...DEFAULT_DESIGN, style }, template: BUILTIN_TEMPLATES[0], bleedMm: 0, marginMm: 0, logo: null, back: 'none' }, 8);
    const b = await c.convertToBlob({ type: 'image/png' });
    const u = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    out.push(btoa(s));
  }
  return out;
}
