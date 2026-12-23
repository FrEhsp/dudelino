// Der Baustein der Aufnahme im Ton-Teil des Browsers (AudioWorklet): sammelt das Mikrofon in Blöcken von 2048 Werten und
// reicht sie an fachdialoge.tsx weiter. Eine eigene Datei, weil die Seite Skripte nur aus ihrem Ordner lädt (mitRegeln in
// scripts/bs/pwa.ts): als blob: im Text des Programms ging die Aufnahme in der fertigen Web-Version nie (Prüfung 22.12., X1).
class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.parts = [];
    this.n = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length || !input[0].length) return true;
    this.parts.push(input.map((c) => c.slice()));
    this.n += input[0].length;
    if (this.n >= 2048) {
      const out = this.parts[0].map((_, c) => {
        const h = new Float32Array(this.n);
        let at = 0;
        for (const p of this.parts) { h.set(p[c] || p[0], at); at += p[0].length; }
        return h;
      });
      this.port.postMessage(out, out.map((c) => c.buffer));
      this.parts = [];
      this.n = 0;
    }
    return true;
  }
}
registerProcessor('tonuino-tap', Tap);
