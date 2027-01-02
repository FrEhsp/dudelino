// Die Streifen in „Meine Box“ in der Farbe des Covers: neue Cover werden in ruhigen Momenten
// ausgemessen, danach stehen ihre Farben fest (features/covers/stripe.ts).
import { effect, signal } from '@preact/signals';
import { card, shownMemory } from '../../../src/app/state';
import { knownStripe, measureStripe, saveStripes, STRIPE_PIXELS } from '../../../src/features/covers/stripe';
import { quietMoment } from '../../../src/ui/quiet';

/** Zählt hoch, wenn neue Farben da sind: Wer eine Farbe zeigt, zeichnet sich dann neu. */
const stand = signal(0);
/** Bilder, die sich nicht lesen ließen: nicht noch einmal versuchen. */
const ohne = new WeakSet<Uint8Array>();
const offen = new Set<Uint8Array>();
let laeuft = false;

/** Die Farbe vom Cover dieses Ordners; undefined ohne Cover und solange es nicht ausgemessen ist. */
export function coverStreifen(cover: string | undefined): string | undefined {
  void stand.value;
  const bild = cover ? (card.value ?? shownMemory.value)?.covers?.get(cover) : undefined;
  return bild && knownStripe(bild);
}

async function pixel(bild: Uint8Array): Promise<ImageData> {
  const bmp = await createImageBitmap(new Blob([bild as BlobPart]));
  try {
    const k = Math.min(1, STRIPE_PIXELS / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  } finally { bmp.close(); }
}

async function messen() {
  if (laeuft) return;
  laeuft = true;
  let neu = false;
  try {
    for (const bild of offen) {
      await quietMoment();
      offen.delete(bild);
      try { const p = await pixel(bild); measureStripe(bild, p.data, p.width, p.height); neu = true; } catch { ohne.add(bild); }
    }
  } finally {
    laeuft = false;
    // Alle auf einmal, statt Streifen für Streifen umzufärben.
    if (neu) { saveStripes(); stand.value++; }
  }
}

effect(() => {
  const s = card.value ?? shownMemory.value;
  if (!s || ('status' in s && s.status !== 'ready')) return;
  // Bilder der Karte davor braucht niemand mehr.
  offen.clear();
  for (const e of Object.values(s.catalog?.folders ?? {})) {
    const bild = e.cover && !e.color ? s.covers?.get(e.cover) : undefined;
    if (bild && !ohne.has(bild) && !knownStripe(bild)) offen.add(bild);
  }
  if (offen.size) void messen();
});
