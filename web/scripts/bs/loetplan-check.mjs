// Prüft die Lötplan-Gesamtpläne im Build der Web-Version (src/bs/loetplan.tsx): jeder Schlüssel aus
// bs-loetplan/gesamt/gesamtplaene.json öffnet sich auf der Seite mit genau seinen Extras, zeigt sein Bild (geladen,
// nicht kaputt), und je Plan sind Bild, Schichten-Datei (gesamt/schichten/<name>.svgz, alle Schritte in einer Datei)
// und Fritzing-Datei da; jede Schichten-Datei hat so viele Schritte wie die Liste. Dazu: die Schritte blättern (jeder
// Schritt zeigt seine Schicht), und gesperrte Extras sagen „Nicht zusammen mit“.
//   SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs-x
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/loetplan-check.mjs [Anzahl]   (Anzahl: nur die ersten N, zum Ausprobieren)
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const json = join(dist, 'bs-loetplan/gesamt/gesamtplaene.json');
if (!existsSync(json)) { console.log(`Keine Gesamtpläne in ${dist} (Build mit LOETPLAN_GESAMT=off?)`); process.exit(1); }
const gesamt = JSON.parse(readFileSync(json, 'utf8'));
const schluessel = Object.keys(gesamt).slice(0, Number(process.argv[2]) || undefined);

const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
const p = await ctx.newPage();
let fehler = 0;
const fehl = (was) => { fehler++; console.log(`FEHL ${was}`); };
p.on('pageerror', (e) => fehl(`Seitenfehler: ${e.message}`));
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });

// Alle Dateien einmal: Bild, Schichten, Fritzing (HEAD reicht).
const schichten = (e) => `schichten/${e.bild.split('/').pop().replace(/\.png$/, '.svgz')}`;
const dateien = [...new Set(Object.values(gesamt).flatMap((e) => [e.bild, schichten(e), e.fritzing].filter(Boolean)))];
const fehlen = await p.evaluate(async (liste) => {
  const out = [];
  for (const d of liste) { const r = await fetch(`bs-loetplan/gesamt/${d}`, { method: 'HEAD' }); if (!r.ok) out.push(`${d} (${r.status})`); }
  return out;
}, dateien);
for (const d of fehlen) fehl(`Datei fehlt: ${d}`);
console.log(`${dateien.length - fehlen.length} von ${dateien.length} Dateien da`);

// Jede Schichten-Datei: so viele Schritte wie die Liste, jeder Schritt mit eigenen Teilen.
{
  let ok = 0;
  for (const [k, e] of Object.entries(gesamt)) {
    const f = join(dist, 'bs-loetplan/gesamt', schichten(e));
    if (!existsSync(f)) continue;
    const svg = gunzipSync(readFileSync(f)).toString('utf8');
    const n = Number(/<svg[^>]*\sdata-schritte="(\d+)"/.exec(svg)?.[1]);
    const soll = e.schritte?.length ?? 1;
    if (n !== soll) { fehl(`${k}: Schichten-Datei hat ${n} Schritte, Liste ${soll}`); continue; }
    const leer = [...Array(soll).keys()].map((i) => i + 1).filter((i) => !svg.includes(`data-schritt="${i}"`));
    if (leer.length) { fehl(`${k}: Schritt ${leer.join(', ')} ohne Teile in der Schichten-Datei`); continue; }
    ok++;
  }
  console.log(`${ok} von ${Object.keys(gesamt).length} Schichten-Dateien passen zur Liste`);
}

// Jeder Schlüssel auf der Seite: richtiges Bild, geladen, Schalter genau so an.
const NAMEN = { drehgeber: 'Drehknopf', poti: 'Poti', ring: 'LED-Ring', ledtasten: 'Tasten mit LED', pololu: 'Pololu', dauerled: 'Dauerlicht', akku: 'Akku' };
let gut = 0;
for (const k of schluessel) {
  const e = gesamt[k];
  await p.evaluate((a) => window.__bsFoto.zeige('loetplan', a), k);
  const erwartet = `bs-loetplan/gesamt/${e.bild}`;
  const r = await p.waitForFunction((src) => {
    const img = document.querySelector('.zoom-flaeche img');
    if (!img || !(img.dataset.src ?? img.getAttribute('src'))?.endsWith(src)) return null;
    return img.complete ? { w: img.naturalWidth, an: [...document.querySelectorAll('.lp-links .form-switch input:checked, .lp-links input[role=switch]:checked')].length } : null;
  }, erwartet, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
  if (!r) { const src = await p.evaluate(() => (document.querySelector('.zoom-flaeche img')?.dataset.src) ?? document.querySelector('.zoom-flaeche')?.textContent ?? '-'); fehl(`${k}: zeigt ${src}, erwartet ${erwartet}`); continue; }
  if (!r.w) { fehl(`${k}: Bild lädt nicht (${erwartet})`); continue; }
  const extras = k.split('|')[1].split('+');
  if (r.an !== extras.length) { fehl(`${k}: ${r.an} Schalter an, erwartet ${extras.length} (${extras.map((x) => NAMEN[x] ?? x).join(', ')})`); continue; }
  gut++;
}
console.log(`${gut} von ${schluessel.length} Schlüsseln zeigen ihr Bild`);

// Schritte blättern: ein Plan mit mehreren Schritten. Der Grundplan kommt als Text-Schritte auf Schicht 1, dann jedes
// Extra mit seiner Schicht (GTK 0.4.67, Frank 17.11.).
{
  const k = Object.keys(gesamt).find((x) => (gesamt[x].schritte?.length ?? 0) >= 3);
  await p.evaluate((a) => window.__bsFoto.zeige('loetplan', a), `${k}|1`);
  await p.waitForSelector('.lp-schritt .heading', { timeout: 15000 });
  const n = Number((await p.locator('.lp-schritt .heading').innerText()).match(/von (\d+)/)?.[1] ?? 0);
  const lagen = [], grunde = [];
  for (let i = 0; i < n; i++) {
    const da = await p.waitForFunction(() => {
      const img = document.querySelector('.lp-plan .zoom-flaeche img');
      return img && img.complete && img.naturalWidth > 0;
    }, null, { timeout: 15000 }).then(() => true, () => false);
    const bild = await p.evaluate(() => document.querySelector('.lp-plan')?.dataset.bild ?? '');
    if (!da || !bild.split('#')[0].endsWith(schichten(gesamt[k]))) fehl(`${k}: Schritt ${i + 1} zeigt keine Schicht (${bild})`);
    // „#k“ oder „#1:key“: ein Text-Schritt des Grundplans zeigt nur das bis dahin Gebaute (GTK 0.4.97).
    const [lage, grund] = (bild.split('#')[1] ?? '').split(':');
    lagen.push(Number(lage));
    if (Number(lage) === 1 && !grund) fehl(`${k}: Text-Schritt ${i + 1} ohne Grund-Schritt (${bild})`);
    if (grund) grunde.push(grund);
    const titel = await p.locator('.lp-schritt .heading').innerText().catch(() => '');
    if (!titel.startsWith(`Schritt ${i + 1} von ${n}`)) fehl(`${k}: Titel „${titel}“`);
    if (i < n - 1) await p.getByRole('button', { name: 'Nächster Schritt' }).click();
  }
  const m = gesamt[k].schritte.length, eins = lagen.filter((x) => x === 1).length;
  const soll = [...Array(eins).fill(1), ...Array.from({ length: m - 1 }, (_, j) => j + 2)];
  if (eins < 2 || lagen.join(',') !== soll.join(',')) fehl(`${k}: Schichten der Schritte ${lagen.join(',')}`);
  if (new Set(grunde).size !== grunde.length) fehl(`${k}: Grund-Schritte doppelt ${grunde.join(',')}`);
  console.log(`Schritte geblättert: ${k} (${eins} Text-Schritte ${grunde.join(' ')}, dann Schicht 2–${m})`);
}

// „Nicht zusammen mit“: Drehknopf an, Poti gesperrt.
{
  await p.evaluate(() => window.__bsFoto.zeige('loetplan', 'classic-3-platine|drehgeber'));
  await p.waitForTimeout(300);
  const poti = await p.locator('.lp-links .row-item', { hasText: 'Poti' }).first().innerText().catch(() => '');
  if (!/Nicht zusammen mit: Drehknopf/.test(poti)) fehl(`Poti neben Drehknopf: „${poti.replace(/\n/g, ' ')}“`);
  else console.log('Nicht zusammen mit: ok');
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
