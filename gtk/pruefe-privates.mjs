// Sucht Ordner von Personen und E-Mail-Adressen in den gebauten Dateien: pruefe-privates.mjs DATEI…
import { readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';

// Stehen in den Lizenzhinweisen der eingebauten Bibliotheken und müssen dort bleiben.
const FREMD = new Set(['aras.abbasi@gmail.com', 'dominikhlbg@gmail.com', 'juan@remolacha.biz', 'juandelperal@htfonts.com', 'mail@patrickwagesreiter.at', 'steven@twelvetone.tv']);
const muster = [
  ['Ordner einer Person', /(?:\/(?:var\/)?home\/(?!web_user\b)|\/Users\/|[A-Za-z]:\\+Users\\+)[A-Za-z0-9._-]+/g],
  ['E-Mail', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
];
const heim = homedir(), ich = userInfo().username;
let funde = 0;
if (process.argv.length < 3) { console.error('Keine Datei angegeben.'); process.exit(2); }
for (const datei of process.argv.slice(2)) {
  const melde = (was, stelle, text) => { funde++; console.error(`${path.basename(datei)}:${text.slice(0, stelle).split('\n').length}: ${was}: ${text.slice(stelle, stelle + 80).split('\n')[0]}`); };
  const text = readFileSync(datei, 'utf8');
  for (const [was, re] of muster) for (const m of text.matchAll(re)) if (!FREMD.has(m[0].toLowerCase())) melde(was, m.index, text);
  // Wer hier gerade baut (außer root in einem Baurechner).
  if (ich !== 'root') { const i = text.indexOf(heim); if (i >= 0) melde('Eigener Ordner', i, text); }
}
if (funde) process.exit(1);
