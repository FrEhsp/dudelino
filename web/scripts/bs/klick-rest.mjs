// Titel hinzufügen, SD-Karte mitten in der Übertragung gezogen (Audit-Runde 1, P1, PG1, PG2): Das Ergebnis mit dem
// Rest bleibt stehen, auch wenn die App merkt, dass die SD-Karte fehlt. Ist sie wieder da, geht „Rest übertragen“, die
// leere Datei der unterbrochenen Übertragung sperrt nichts, kein Hinweis auf fehlende Titel, und am Ende liegen alle
// Titel ohne leere Datei im Ordner.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-rest.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

// Faults on the made-up card: writing fails after a number of bytes, then the card is gone until `weg` is false again.
const STOER = async () => {
  const root = await window.showDirectoryPicker();
  const DirP = Object.getPrototypeOf(root);
  let datei = null;
  const suche = async (d, tiefe) => { for await (const h of d.values()) { if (h.kind === 'file') { datei = h; return; } if (tiefe < 2) { await suche(h, tiefe + 1); if (datei) return; } } };
  await suche(root, 0);
  const FileP = Object.getPrototypeOf(datei);
  const weg = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
  const S = (window.__stoer = { weg: false, nachBytes: Infinity, geschrieben: 0 });
  const cw = FileP.createWritable;
  FileP.createWritable = async function (o) {
    if (S.weg) throw weg();
    const w = await cw.call(this, o);
    const write = w.write, close = w.close;
    w.write = async (arg) => {
      const n = arg && arg.data ? (arg.data.size ?? arg.data.byteLength ?? 0) : (arg && (arg.size ?? arg.byteLength)) || 0;
      S.geschrieben += n;
      if (S.geschrieben > S.nachBytes && !S.weg) S.weg = true;
      if (S.weg) throw weg();
      return write(arg);
    };
    w.close = async () => { if (S.weg) throw weg(); return close(); };
    return w;
  };
  for (const k of ['getFile']) { const o = FileP[k]; FileP[k] = async function (...a) { if (S.weg) throw weg(); return o.apply(this, a); }; }
  for (const k of ['getDirectoryHandle', 'getFileHandle', 'removeEntry']) { const o = DirP[k]; DirP[k] = async function (...a) { if (S.weg) throw weg(); return o.apply(this, a); }; }
  for (const k of ['entries', 'values', 'keys']) { const o = DirP[k]; DirP[k] = function (...a) { if (S.weg) return { [Symbol.asyncIterator]() { return this; }, next: async () => { throw weg(); } }; return o.apply(this, a); }; }
};

const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
await p.waitForTimeout(2000);
await p.evaluate(STOER);
const modal = () => p.locator('.modal.d-block').last();
const modalText = () => modal().innerText({ timeout: 1500 }).then((t) => t.replace(/\s+/g, ' '), () => '');
const ordner10 = () => p.evaluate(async () => {
  const root = await window.showDirectoryPicker();
  const out = [];
  const d = await root.getDirectoryHandle('10');
  for await (const [n, h] of d.entries()) if (h.kind === 'file') out.push([n, (await h.getFile()).size]);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}).catch(() => null);

await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
await modal().getByRole('button', { name: 'Dateien auswählen …' }).click();
const uebertragen = modal().getByRole('button', { name: 'Auf die SD-Karte übertragen' });
await uebertragen.waitFor({ timeout: 60000 });
await p.waitForTimeout(1200);
const alle = Number((await modalText()).match(/(\d+) Titel/)?.[1] ?? 0);
await p.evaluate(() => { window.__stoer.geschrieben = 0; window.__stoer.nachBytes = 12e6; });
await uebertragen.click();
for (let i = 0; i < 1200 && !(await p.evaluate(() => window.__stoer.weg)); i++) await p.waitForTimeout(50);
// The app looks for the card every 2 s: by then it knows the card is gone.
await p.waitForTimeout(4500);
const nachZiehen = await modalText();
ok(/nur zum Teil/.test(nachZiehen) && /SD-Karte öffnen/.test(nachZiehen), `P1: Ergebnis bleibt nach dem Ziehen stehen („${nachZiehen.slice(0, 90)}“)`);

await p.evaluate(() => { window.__stoer.weg = false; window.__stoer.nachBytes = Infinity; });
await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 30000 }).catch(() => undefined);
await p.waitForTimeout(3000);
const vorher = await ordner10();
console.log(`Ordner 10 vor dem Rest: ${vorher?.length} Dateien, leer: ${JSON.stringify(vorher?.filter((x) => x[1] === 0).map((x) => x[0]))}`);
let rest = modal().getByRole('button', { name: 'Rest übertragen' });
if (!(await rest.count())) {
  // Without the dialog (before the fix): the way through the main button.
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await p.waitForTimeout(1500);
  const weiter = modal().getByRole('button', { name: 'Weiter damit' });
  if (await weiter.count()) { await weiter.click(); await p.waitForTimeout(800); }
  rest = modal().getByRole('button', { name: 'Rest übertragen' });
}
ok(await rest.isVisible().catch(() => false), 'P1: „Rest übertragen“ steht da, wenn die SD-Karte wieder da ist');
await rest.click().catch(() => undefined); await p.waitForTimeout(1500);
const restText = await modalText();
ok(await uebertragen.isEnabled().catch(() => false), 'PG1: „Auf die SD-Karte übertragen“ geht beim Rest');
ok(!/hat sich seit dem Abbruch etwas geändert/.test(restText), 'PG1: kein „hat sich seit dem Abbruch etwas geändert“');
ok(!/fehl(t|en) (die )?Titel/.test(restText), `PG2: kein Hinweis auf fehlende Titel (${restText.match(/[^.]*fehl(t|en) (die )?Titel[^.]*\./)?.[0] ?? '–'})`);
if (await uebertragen.isEnabled().catch(() => false)) {
  await uebertragen.click(); await p.waitForTimeout(800);
  await p.waitForFunction(() => { const m = [...document.querySelectorAll('.modal.d-block')].at(-1); return m && !/Wird übertragen|übertragen …/.test(m.innerText); }, null, { timeout: 180000 }).catch(() => undefined);
  await p.waitForTimeout(2500);
  const nachher = await ordner10();
  const nummern = (nachher ?? []).map((x) => Number(x[0].slice(0, 3)));
  ok(nachher && nachher.length === alle && !nachher.some((x) => x[1] === 0) && nummern.every((n, i) => n === i + 1), `PG1: am Ende ${nachher?.length} von ${alle} Titeln in Ordner 10, keine leere Datei, Nummern lückenlos`);
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
