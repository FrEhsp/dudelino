// Fragt das installierte Dudelino nach den CD-Laufwerken des Rechners (echt-windows.ps1 hat ein Abbild ohne Musik eingelegt).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let p;
for (let i = 0; i < 40 && !p; i++) { const b = await chromium.connectOverCDP('http://127.0.0.1:9222').catch(() => null); p = b?.contexts()[0]?.pages()[0]; if (!p) await warte(1000); }
if (!p) { console.log('FEHL kein Debug-Anschluss'); process.exit(1); }
await p.waitForFunction(() => window.__TAURI_INTERNALS__);
const rufe = (cmd, args) => p.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a).then((r) => ({ r }), (e) => ({ e })), [cmd, args]);
const buchstabe = `${process.env.CD_LAUFWERK}:`;
let fehl = 0;
const ok = (gut, was, dazu) => { if (!gut) fehl++; console.log(`${gut ? 'ok  ' : 'FEHL'} ${was}: ${JSON.stringify(dazu)}`); };
const zustand = async () => (await rufe('cd_look')).r?.drives.find((d) => d.id === buchstabe);
const voll = await zustand();
ok(voll?.status === 'data' && voll.disc === null, 'Laufwerk mit Daten-CD erkannt', voll);
const lesen = await rufe('cd_read', { drive: buchstabe, toc: '1+1+10150+150', track: 1, job: 'x' });
ok(!!lesen.e, 'davon wird nichts eingelesen', lesen);
const aus = await rufe('cd_eject', { drive: buchstabe });
await warte(3000);
const leer = await zustand();
ok(!aus.e && leer?.status !== 'data', 'ausgeworfen', { aus, leer });
process.exit(fehl ? 1 : 0);
