// Klick-Test „Entdecken“ bis auf die SD-Karte (GTK-Runde 1, GTK1: in der GTK-App lud „Zur Box hinzufügen“ nichts, weil
// rangedFetch dort an ReadableStream scheiterte). Zwei Wege mit der Quelle OHRKA, beide bis „Karte einrichten“:
//  A  wie im Browser üblich: die Folge auf der Webseite gespeichert, hier mit „Datei auswählen …“ übernommen;
//  B  „Zur Box hinzufügen“: Die Liste des Test-Builds lädt keine Quelle direkt, darum wird OHRKA hier auf direktes
//     Laden umgestellt (die Liste kommt umgeschrieben aus dem Netz des Tests). Das Laden geht dann über fetch.
// Die Quellen antworten nicht aus dem Netz: jede MP3-Adresse bekommt eine kurze MP3 von ffmpeg, alles andere 404.
// DIST=/tmp/bs-musik BENCH_CARD=mia node scripts/bs/klick-entdecken-hinzu.mjs   (nur einen Weg: NUR=A oder NUR=B)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);

const mp3 = join(mkdtempSync(join(tmpdir(), 'klick-entdecken-')), 'teil.mp3');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=4', '-c:a', 'libmp3lame', '-b:a', '128k', '-y', mp3]);
const ton = readFileSync(mp3);
const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-length, content-range, accept-ranges' };

async function neu({ direkt = false } = {}) {
  const geladen = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  // Der Dateidialog liefert die gespeicherte Folge (Name wie auf der Webseite von OHRKA).
  await ctx.addInitScript((b64) => {
    window.showOpenFilePicker = async () => {
      const f = new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], 'Alice_im_Wunderland_komplett.mp3', { type: 'audio/mpeg', lastModified: Date.parse('2026-10-01T10:00:00Z') });
      return [{ kind: 'file', name: f.name, getFile: async () => f }];
    };
  }, ton.toString('base64'));
  if (direkt) {
    await ctx.route(/\/(assets\/index-v1-[^/]*\.js|quellen\/index-v1\.json)(\?|$)/, async (route) => {
      const r = await route.fetch();
      const body = (await r.text()).replaceAll('delivery:`browser`', 'delivery:`direct`').replaceAll('"delivery":"browser"', '"delivery":"direct"');
      await route.fulfill({ response: r, body });
    });
  }
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (route) => {
    const r = route.request();
    if (!/\.mp3(\?|$)/i.test(r.url())) return route.fulfill({ status: 404, headers: CORS, body: '' });
    if (r.method() === 'GET' && r.resourceType() !== 'media') geladen.push(r.url());
    const range = /bytes=(\d+)-(\d*)/.exec(r.headers().range ?? '');
    if (range) {
      const a = Number(range[1]), b = Math.min(ton.length - 1, range[2] ? Number(range[2]) : ton.length - 1);
      return route.fulfill({ status: 206, headers: { ...CORS, 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${ton.length}` }, body: ton.subarray(a, b + 1) });
    }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes' }, body: r.method() === 'HEAD' ? '' : ton });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  // Erst lädt „Entdecken“ (dort meldet sich der Foto-Modus mit Quellen an), dann die Quelle.
  await p.evaluate(() => window.__bsFoto.zeige('entdecken', ''));
  await p.waitForTimeout(1500);
  await p.evaluate(() => window.__bsFoto.zeige('entdecken', 'quelle=ohrka'));
  await p.waitForTimeout(2500);
  return { p, ctx, geladen };
}

const modal = (p) => p.locator('.modal').last();
/** Im Dialog „Titel hinzufügen“ übertragen und weiter zu „Karte einrichten“. */
async function bisZurKarte(p, weg) {
  const uebertragen = modal(p).getByRole('button', { name: /Auf die SD-Karte übertragen/ });
  await uebertragen.waitFor({ timeout: 90000 }).catch(() => undefined);
  const ansicht = await modal(p).innerText().catch(() => '');
  if (!ok(await uebertragen.count() === 1, `${weg}: „Titel hinzufügen“ hat die Folge (${ansicht.replace(/\s+/g, ' ').slice(0, 100)})`)) return;
  ok(/Alice/.test(ansicht), `${weg}: Name der Folge aus der Liste`);
  await uebertragen.click();
  await p.waitForFunction(() => /Karte einrichten|Karten einrichten|Zum Ordner/.test([...document.querySelectorAll('.modal')].at(-1)?.querySelector('.modal-footer')?.innerText ?? ''), null, { timeout: 120000 }).catch(() => undefined);
  const fertig = await modal(p).innerText().catch(() => '');
  ok(/auf der SD-Karte/.test(fertig), `${weg}: übertragen (${fertig.replace(/\s+/g, ' ').slice(0, 100)})`);
  const karte = modal(p).locator('.modal-footer').getByRole('button', { name: /Karten? einrichten/ });
  if (!ok(await karte.count() === 1, `${weg}: „Karte einrichten“ auf der Fertig-Seite`)) return;
  await karte.click(); await p.waitForTimeout(1500);
  const dlg = p.locator('.modal [role=dialog]').last();
  const name = await dlg.getAttribute('aria-label').catch(() => '');
  const inhalt = await dlg.innerText().catch(() => '');
  ok(name === 'Karte einrichten' && /Alice/.test(inhalt), `${weg}: „Karte einrichten“ für die neue Folge offen (${name})`);
}

if (teil('A')) {
  const { p, ctx } = await neu();
  const waehlen = p.locator('.nav-page').last().locator('.quelle-ablage').getByRole('button', { name: 'Datei auswählen …' });
  ok(await waehlen.count() === 1, 'A: Quelle OHRKA offen, „Datei auswählen …“ da');
  const wahl = p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
  await waehlen.click();
  const fc = await wahl;
  if (fc) await fc.setFiles({ name: 'Alice_im_Wunderland_komplett.mp3', mimeType: 'audio/mpeg', buffer: ton });
  await p.waitForTimeout(2500);
  // Gespeicherte Dateien warten unter „Titel hinzufügen“ (wie 0.7.4); die Meldung führt hin.
  const meldung = (await p.locator('.toast-stack').innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok(/Liegt bereit unter „Titel hinzufügen“/.test(meldung), `A: Meldung nach der Wahl (${meldung.slice(0, 100)})`);
  await p.locator('.toast-stack').getByRole('button', { name: /Jetzt kopieren|Ansehen/ }).click().catch(() => undefined);
  await p.waitForTimeout(1500);
  // Wer den Namen nicht erkennt, fragt „Welche Folge ist das?“: dann die erste Wahl nehmen.
  const frage = modal(p);
  if (await frage.count() && /Welche Folge/.test(await frage.innerText())) await frage.locator('.modal-footer .btn').last().click();
  await bisZurKarte(p, 'A');
  await ctx.close();
}

if (teil('B')) {
  const { p, ctx, geladen } = await neu({ direkt: true });
  const haken = p.locator('.quelle-folge input[type=checkbox]');
  ok(await haken.count() >= 1, `B: OHRKA mit Folgen zum Ankreuzen (${await haken.count()})`);
  if (await haken.count()) {
    await haken.first().check(); await p.waitForTimeout(300);
    const zurBox = p.locator('.quelle-leiste').getByRole('button', { name: 'Zur Box hinzufügen' });
    ok(await zurBox.isEnabled().catch(() => false), 'B: „Zur Box hinzufügen“ bereit');
    await zurBox.click();
    await bisZurKarte(p, 'B');
    ok(geladen.some((u) => /Alice_im_Wunderland/.test(u)), `B: die Datei kam aus dem Netz (${geladen.length} Abrufe)`);
  }
  await ctx.close();
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
