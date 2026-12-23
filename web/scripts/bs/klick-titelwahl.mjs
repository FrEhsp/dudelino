// Klick-Test „Titel hinzufügen“ (Frank 20.12.2026): ein Ordner wird ein Album, Doppelte bleiben weg („Trotzdem dazu“), mehrere
// Titel auswählen, verschieben und weglassen, „Nach Album aufteilen“ und zurück, noch einmal in denselben Ordner.
// DIST=/tmp/bs BENCH_CARD=mia node scripts/bs/klick-titelwahl.mjs [OUTDIR]   (ffmpeg macht die Dateien)
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const out = process.argv[2] ?? '/tmp/klick-titelwahl';
const NAMEN = ['Jingle Bells', 'O Tannenbaum', 'Schneeflöckchen', 'Stille Nacht', 'Ihr Kinderlein kommet', 'Kling Glöckchen'];
const ton = (datei, i, tags = {}) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=f=${300 + i * 90}:d=${31 + i}:r=22050`, '-ac', '1', '-b:a', '32k', ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]), '-y', datei]);
const lieder = mkdtempSync(join(tmpdir(), 'klick-wahl-')), musik = mkdtempSync(join(tmpdir(), 'klick-wahl-'));
NAMEN.forEach((n, i) => ton(join(lieder, `${n}.mp3`), i, { title: n, album: `Sampler ${i}`, artist: `Chor ${i}` }));
ton(join(lieder, 'Stille Nacht (1).mp3'), 3);
['Eins', 'Zwei'].forEach((album, a) => { for (let i = 0; i < 3; i++) ton(join(musik, `${album} ${i + 1}.mp3`), a * 3 + i, { title: `${album}-Lied ${i + 1}`, album: `Album ${album}`, artist: 'Rolf', track: String(i + 1) }); });

const c = await ensureCard();
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 350) => p.waitForTimeout(ms);

async function neu(imp, groesse, dunkel) {
  const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp });
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, colorScheme: dunkel ? 'dark' : 'light' });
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
  await warte(p, 1000);
  return { p, zu: async () => { await ctx.close(); await server.close(); } };
}
const modal = (p) => p.locator('.modal.d-block').last();
const knopf = (p, name) => modal(p).getByRole('button', { name, exact: true });
const zeile = (p, i) => modal(p).locator('.titel-zeile').nth(i);
const titel = (p) => modal(p).locator('.titel-zeile .row-title').allInnerTexts();
const gewaehlt = (p) => modal(p).locator('.titel-zeile.titel-gewaehlt').count();
const leiste = async (p) => ((await modal(p).locator('.hinzu-wahl').count()) ? (await modal(p).locator('.hinzu-wahl .heading').innerText()) : '');
const klick = (p, i, modifiers) => zeile(p, i).locator('.row-title').click({ modifiers });
const text = async (p) => (await modal(p).innerText()).replace(/\s+/g, ' ');
const waehle = async (p) => { await knopf(p, 'Ganzen Ordner auswählen …').click(); await modal(p).locator('.hinzu-ziel').waitFor({ timeout: 60000 }); await warte(p, 900); };
const auf = async (p) => { await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(p); await waehle(p); };

for (const [g, dunkel, name] of [[[1366, 768], false, 'hell'], [[1000, 700], true, 'dunkel'], [[390, 844], false, 'handy']]) {
  const { p, zu } = await neu(lieder, g, dunkel);
  await auf(p);
  let l = await titel(p);
  ok(l.length === 6, `${name}: ein Album mit 6 Titeln (${l.length})`);
  ok((await modal(p).locator('.album-kopf').count()) === 1, `${name}: nur ein Ordner`);
  ok(/„Stille Nacht“ ist doppelt Weggelassen/.test(await text(p)), `${name}: der doppelte Titel ist weggelassen und steht dabei`);
  await p.screenshot({ path: `${out}-${name}-1.png` });
  await klick(p, 1); await klick(p, 3, ['Shift']); await warte(p);
  ok((await gewaehlt(p)) === 3 && (await leiste(p)) === '3 Titel gewählt', `${name}: Umschalt-Klick wählt drei (${await leiste(p)})`);
  await klick(p, 2, ['Control']); await warte(p);
  ok((await leiste(p)) === '2 Titel gewählt', `${name}: Strg-Klick nimmt einen heraus`);
  await p.screenshot({ path: `${out}-${name}-2.png` });
  await p.keyboard.press('Alt+ArrowUp'); await warte(p);
  ok((await titel(p)).join() === [l[1], l[0], l[3], l[2], l[4], l[5]].join() && (await gewaehlt(p)) === 2, `${name}: Alt+Pfeil verschiebt beide, die Auswahl bleibt`);
  await p.keyboard.press('Delete'); await warte(p);
  ok((await titel(p)).join() === [l[0], l[2], l[4], l[5]].join() && (await gewaehlt(p)) === 1, `${name}: Entf lässt beide weg, der nächste ist gewählt`);
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await titel(p)).length === 6 && (await gewaehlt(p)) === 2, `${name}: Strg+Z holt sie zurück`);
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await titel(p)).join() === l.join(), `${name}: noch einmal Strg+Z: die alte Reihenfolge`);
  await p.keyboard.press('Control+a'); await warte(p);
  ok((await leiste(p)) === '6 Titel gewählt', `${name}: Strg+A`);
  await p.keyboard.press('Escape'); await warte(p);
  ok((await gewaehlt(p)) === 0 && (await titel(p)).length === 6, `${name}: Escape hebt nur die Auswahl auf`);
  await klick(p, 0); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Shift+ArrowDown'); await warte(p);
  ok((await gewaehlt(p)) === 2 && /titel-gewaehlt/.test(await zeile(p, 2).getAttribute('class')), `${name}: Pfeil und Umschalt+Pfeil`);
  await p.keyboard.press('Escape');
  await klick(p, 0); await p.keyboard.press('F2'); await warte(p);
  await modal(p).locator('input').fill('Neuer Name'); await modal(p).getByRole('button', { name: 'Speichern' }).click(); await warte(p);
  ok((await titel(p))[0] === 'Neuer Name', `${name}: F2 benennt um`);
  // Mit der Maus allein: Kästchen
  await knopf(p, 'Titel auswählen').click(); await warte(p);
  await modal(p).locator('.titel-zeile input[type=checkbox]').nth(4).check(); await klick(p, 5); await warte(p);
  const vor = await leiste(p);
  await p.screenshot({ path: `${out}-${name}-3.png` });
  ok(vor === '3 Titel gewählt', `${name}: Kästchen und Klick auf die Zeile (${vor})`);
  await knopf(p, 'Alle').click(); await warte(p);
  ok((await leiste(p)) === '6 Titel gewählt', `${name}: „Alle“`);
  await knopf(p, 'Keine').click(); await klick(p, 5); await warte(p);
  await modal(p).locator('.hinzu-wahl').getByRole('button', { name: 'Nach oben' }).click(); await warte(p);
  ok((await titel(p))[4] === l[5], `${name}: Leiste „Nach oben“`);
  await modal(p).locator('.hinzu-wahl').getByRole('button', { name: 'Weglassen' }).click(); await warte(p);
  ok((await titel(p)).length === 5, `${name}: Leiste „Weglassen“`);
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await titel(p))[0] === 'Neuer Name' && (await titel(p)).length === 6, `${name}: Strg+Z lässt den neuen Namen stehen`);
  await p.keyboard.press('Escape'); await warte(p);
  // Ziehen: die ersten zwei zusammen hinter den vierten
  l = await titel(p);
  await klick(p, 0); await klick(p, 1, ['Control']); await warte(p);
  await zeile(p, 0).scrollIntoViewIfNeeded();
  await modal(p).locator('.modal-body').evaluate((e) => { const z = e.querySelector('.titel-zeile'); e.scrollTop += z.getBoundingClientRect().top - e.getBoundingClientRect().top - 45; });
  const von = await zeile(p, 0).locator('.zieh-griff').boundingBox(), nach = await zeile(p, 2).boundingBox();
  await p.mouse.move(von.x + 10, von.y + von.height / 2); await p.mouse.down(); await p.mouse.move(von.x + 10, nach.y + nach.height - 8, { steps: 8 });
  await p.screenshot({ path: `${out}-${name}-4.png` });
  await p.mouse.up(); await warte(p);
  ok((await titel(p)).join() === [l[2], l[0], l[1], l[3], l[4], l[5]].join(), `${name}: Ziehen nimmt die Auswahl mit`);
  await p.keyboard.press('Escape');
  await knopf(p, 'Trotzdem dazu').click(); await warte(p);
  ok((await titel(p)).length === 7, `${name}: „Trotzdem dazu“`);
  if (name === 'hell') {
    // Auf die SD-Karte, dann derselbe Ordner noch einmal.
    await p.keyboard.press('Control+z');
    await modal(p).getByRole('button', { name: 'Auf die SD-Karte übertragen' }).click();
    await modal(p).getByRole('button', { name: /Noch etwas|Weitere|hinzufügen/ }).first().waitFor({ timeout: 90000 });
    await p.screenshot({ path: `${out}-${name}-5.png` });
    await p.keyboard.press('Escape'); await warte(p, 800);
    await auf(p);
    const t = await text(p);
    ok(/Alle 6 Titel sind schon in Ordner \d+ auf der SD-Karte|Titel sind schon in Ordner/.test(t) && /Nichts Neues/.test(t), `noch einmal: alles schon da (${t.match(/[^.“]*schon in Ordner[^.]*?SD-Karte/)?.[0]})`);
    ok(await modal(p).getByRole('button', { name: 'Auf die SD-Karte übertragen' }).isDisabled(), 'nichts zu übertragen');
    await p.screenshot({ path: `${out}-${name}-6.png` });
    await knopf(p, 'Trotzdem dazu').last().click(); await warte(p);
    ok((await titel(p)).length >= 6, '„Trotzdem dazu“ holt sie zurück');
  }
  await zu();
}

const { p, zu } = await neu(musik, [1366, 768], false);
await auf(p);
ok((await titel(p)).length === 6 && /2 ganze Alben in einem Ordner/.test(await text(p)), 'zwei ganze Alben: ein Ordner, Aufteilen angeboten');
await p.screenshot({ path: `${out}-musik-1.png` });
await knopf(p, 'Nach Album aufteilen').click(); await warte(p, 800);
ok((await modal(p).locator('.album-kopf').count()) === 2 && /ist auf 2 Ordner verteilt/.test(await text(p)), 'aufgeteilt in zwei Ordner');
await p.screenshot({ path: `${out}-musik-2.png` });
await knopf(p, 'Wieder zusammenlegen').click(); await warte(p, 800);
ok((await modal(p).locator('.album-kopf').count()) === 1, 'wieder ein Ordner');
await zu();
await browser.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
