// Legt eine nachgebildete Musik-CD für DUDELINO_CD_PROBE an (src-tauri/src/cd.rs): vier Titel mit 6, 8, 5 und 4 Sekunden,
// dazu ein kleiner Kratzer im zweiten.    node web/scripts/desk/probe-cd.mjs ORDNER
// Mit „iso“ stattdessen ein leeres Abbild für ein Laufwerk ohne Musik.    node web/scripts/desk/probe-cd.mjs iso DATEI
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [was, datei] = process.argv.slice(2);
if (was === 'iso') {
  // ISO 9660, nur ein leeres Hauptverzeichnis: Beschreibung in Sektor 16, Ende in 17, Pfadtabellen in 18 und 19, Verzeichnis in 20.
  const b = Buffer.alloc(200 * 2048);
  const beide32 = (ab, n) => { b.writeUInt32LE(n, ab); b.writeUInt32BE(n, ab + 4); };
  const beide16 = (ab, n) => { b.writeUInt16LE(n, ab); b.writeUInt16BE(n, ab + 2); };
  const ordner = (ab, name) => { b[ab] = 34; beide32(ab + 2, 20); beide32(ab + 10, 2048); b.set([127, 1, 1, 0, 0, 0, 0, 2], ab + 18); beide16(ab + 28, 1); b[ab + 32] = 1; b[ab + 33] = name; };
  const pvd = 16 * 2048, text = (ab, n, t) => b.write(t.padEnd(n), pvd + ab, 'latin1');
  b[pvd] = 1; b.write('CD001\x01', pvd + 1, 'latin1');
  text(8, 32, ''); text(40, 32, 'PROBE');
  beide32(pvd + 80, 200); beide16(pvd + 120, 1); beide16(pvd + 124, 1); beide16(pvd + 128, 2048); beide32(pvd + 132, 10);
  b.writeUInt32LE(18, pvd + 140); b.writeUInt32BE(19, pvd + 148);
  ordner(pvd + 156, 0);
  text(190, 623, '');
  for (const ab of [813, 830, 847, 864]) { b.write('0'.repeat(16), pvd + ab, 'latin1'); }
  b.write('2027010100000000', pvd + 813, 'latin1'); b[pvd + 881] = 1;
  b[pvd + 2048] = 255; b.write('CD001\x01', pvd + 2049, 'latin1');
  b[18 * 2048] = 1; b.writeUInt32LE(20, 18 * 2048 + 2); b.writeUInt16LE(1, 18 * 2048 + 6);
  b[19 * 2048] = 1; b.writeUInt32BE(20, 19 * 2048 + 2); b.writeUInt16BE(1, 19 * 2048 + 6);
  ordner(20 * 2048, 0); ordner(20 * 2048 + 34, 1);
  writeFileSync(datei, b);
} else {
  mkdirSync(was, { recursive: true });
  const sek = [6, 8, 5, 4], b = Buffer.alloc(sek.reduce((a, s) => a + s, 0) * 176400);
  let ab = 0;
  const zeilen = sek.map((s, t) => {
    for (let i = 0; i < s * 44100; i++) {
      const w = Math.round(9000 * Math.sin((i * 2 * Math.PI * (220 + 130 * t)) / 44100) * (0.5 + 0.5 * Math.sin((i * (t + 1)) / 9000)));
      b.writeInt16LE(w, (ab * 44100 + i) * 4); b.writeInt16LE(w, (ab * 44100 + i) * 4 + 2);
    }
    ab += s;
    return `${(ab - s) * 75} audio`;
  });
  writeFileSync(join(was, 'sound.raw'), b);
  writeFileSync(join(was, 'bad.txt'), '700-703\n');
  writeFileSync(join(was, 'toc.txt'), `${[...zeilen, `${ab * 75} leadout`].join('\n')}\n`);
}
