// WebAssembly in GJS: LAME (core/audio/mp3encoder.ts) wandelt damit mehrmals so schnell um wie in reinem JavaScript.
// GJS bringt den Übersetzer mit, aber kein instantiateStreaming, und das Warten auf instantiate() hängt an einer
// Ereignisschleife, die es hier nicht gibt. Darum gleich an Ort und Stelle.
import GLib from 'gi://GLib';

const W: any = (globalThis as any).WebAssembly;
if (W) {
  W.instantiateStreaming = undefined;
  W.instantiate = async (quelle: any, einfuhr?: any) => {
    if (quelle instanceof W.Module) return new W.Instance(quelle, einfuhr);
    const module = new W.Module(quelle);
    return { module, instance: new W.Instance(module, einfuhr) };
  };
}
// Der Helfer zum Umwandeln hat kein Netz (netz.ts): Er braucht nur das Programm, das als data:-Adresse beiliegt.
(globalThis as any).fetch ??= async (adresse: string) => {
  const b64 = /^data:[^,]*;base64,(.*)$/s.exec(String(adresse))?.[1];
  if (b64 === undefined) throw new TypeError('Kein Netz');
  return { arrayBuffer: async () => { const b = GLib.base64_decode(b64); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
};
