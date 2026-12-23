// Nachrichten zwischen Dudelino und dem Umwandel-Helfer (encoder-arbeiter.js) über eine Pipe:
// [u32 Länge][u32 Kopflänge][Kopf als JSON][Datenblöcke]. Float32Array und Uint8Array gehen als Blöcke.
type Block = { __b: number; t: 'f32' | 'u8' };

export function packe(msg: unknown): Uint8Array {
  const bloecke: Uint8Array[] = [];
  const kopf = JSON.stringify(msg, (_k, v) => {
    if (v instanceof Float32Array) { bloecke.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); return { __b: bloecke.length - 1, t: 'f32' } satisfies Block; }
    if (v instanceof Uint8Array) { bloecke.push(v); return { __b: bloecke.length - 1, t: 'u8' } satisfies Block; }
    return v;
  });
  const k = new TextEncoder().encode(JSON.stringify({ k: JSON.parse(kopf), l: bloecke.map((b) => b.byteLength) }));
  const gesamt = 4 + k.byteLength + bloecke.reduce((s, b) => s + b.byteLength, 0);
  const out = new Uint8Array(4 + gesamt);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, gesamt, true); dv.setUint32(4, k.byteLength, true);
  out.set(k, 8);
  let o = 8 + k.byteLength;
  for (const b of bloecke) { out.set(b, o); o += b.byteLength; }
  return out;
}

/** `rumpf`: alles nach der Längenangabe. */
export function entpacke(rumpf: Uint8Array): any {
  const dv = new DataView(rumpf.buffer, rumpf.byteOffset, rumpf.byteLength);
  const kl = dv.getUint32(0, true);
  const { k, l } = JSON.parse(new TextDecoder().decode(rumpf.subarray(4, 4 + kl)));
  const bloecke: (Float32Array | Uint8Array)[] = [];
  let o = 4 + kl;
  for (const n of l as number[]) {
    // Kopie: eigener, ausgerichteter Puffer (Float32Array braucht durch 4 teilbare Anfänge).
    const b = rumpf.slice(o, o + n);
    bloecke.push(b);
    o += n;
  }
  const auf = (v: any): any => {
    if (Array.isArray(v)) return v.map(auf);
    if (v && typeof v === 'object') {
      if (typeof v.__b === 'number') { const b = bloecke[v.__b] as Uint8Array; return v.t === 'f32' ? new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4) : b; }
      for (const key of Object.keys(v)) v[key] = auf(v[key]);
    }
    return v;
  };
  return auf(k);
}

/** Setzt gelesene Stücke zu Nachrichten zusammen; `jede` bekommt sie der Reihe nach. */
function sammler(jede: (m: any) => void) {
  let puffer = new Uint8Array(0);
  return (neu: Uint8Array) => {
    const z = new Uint8Array(puffer.byteLength + neu.byteLength); z.set(puffer); z.set(neu, puffer.byteLength); puffer = z;
    while (puffer.byteLength >= 4) {
      const n = new DataView(puffer.buffer, puffer.byteOffset, 4).getUint32(0, true);
      if (puffer.byteLength < 4 + n) break;
      const rumpf = puffer.subarray(4, 4 + n);
      puffer = puffer.slice(4 + n);
      jede(entpacke(rumpf));
    }
  };
}

/** Liest Nachrichten aus einem Gio.InputStream, nacheinander, bis zum Ende, ohne zu warten (für das Fenster). */
export function leseNachrichten(GLib: any, ein: any, jede: (m: any) => void, ende: (fehler?: unknown) => void) {
  const dazu = sammler(jede);
  const weiter = () => ein.read_bytes_async(1 << 20, GLib.PRIORITY_DEFAULT, null, (_s: any, r: any) => {
    try {
      const b = ein.read_bytes_finish(r);
      if (!b.get_size()) { ende(); return; }
      dazu(b.toArray());
    } catch (e) { ende(e); return; }
    weiter();
  });
  weiter();
}

/** Dasselbe der Reihe nach und wartend, für den Helfer-Prozess: kein Rückruf, den GJS verlieren könnte. */
export function leseWartend(ein: any, jede: (m: any) => void) {
  const dazu = sammler(jede);
  for (;;) {
    const b = ein.read_bytes(1 << 20, null);
    if (!b.get_size()) return;
    dazu(b.toArray());
  }
}
