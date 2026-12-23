// Klick-Test Behebungsrunde 23.12.2026 (Web 2): Firmware, Karten, Zettel, Sticker, Sichern, „Noch zu tun“, Werkstatt.
// Erst bauen (vite.bs.config.ts), dann den fertigen Bau prüfen:
//   DIST=/tmp/bs-dist BENCH_CARD=mia node scripts/bs/klick-behebung-2312.mjs [Teil …]
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const nur = process.argv.slice(2);
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const FOTOS = process.env.FOTOS;
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (ms = 500) => new Promise((r) => setTimeout(r, ms));
const text = (l) => l.innerText().then((t) => t.replace(/\s+/g, ' ')).catch(() => '');
const alles = (p) => text(p.locator('body'));

async function neu({ handy, init, vor, dunkel } = {}) {
  const ctx = await browser.newContext({ viewport: handy ? { width: 390, height: 844 } : { width: 1440, height: 900 }, locale: 'de-DE', hasTouch: !!handy, serviceWorkers: 'block', ...(handy ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' } : {}), colorScheme: dunkel ? 'dark' : 'light' });
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
  await ctx.addInitScript(PROBE);
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => { if (/'serviceWorker' property/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (vor) await vor(p, ctx);
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  return { p, ctx };
}
const zeige = async (p, was, a = '', ms = 900) => { await p.evaluate(([w, x]) => window.__bsFoto.zeige(w, x), [was, a]); await warte(ms); };
const foto = (p, name) => (FOTOS ? p.screenshot({ path: `${FOTOS}/${name}.png` }) : undefined);
async function teil(name, f) {
  if (nur.length && !nur.includes(name)) return;
  console.log(`\n### ${name}`);
  try { await f(); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n').slice(0, 4).join(' | ')}`); }
  for (const x of browser.contexts()) await x.close();
}
/** Ein gültiges Intel-Hex ab Adresse 0. */
const hex = (n) => {
  let o = '';
  for (let a = 0; a < n; a += 16) { const d = [16, a >> 8, a & 255, 0]; for (let i = 0; i < 16; i++) d.push((a * 7 + i * 13) & 255); const c = -d.reduce((x, y) => x + y, 0) & 255; o += `:${[...d, c].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}\r\n`; }
  return `${o}:00000001FF\r\n`;
};
/** Die Auswahl einer Zeile nach ihrem Titel. */
const sel = (p, titel) => p.locator('.combo-row', { has: (p.page?.() ?? p).locator('.row-title').getByText(titel, { exact: true }) }).locator('select');
const gewaehlt = (l) => l.evaluate((e) => e.selectedOptions[0].textContent);
const weiter = (p) => p.locator('.fw-nav').getByRole('button', { name: /^Weiter/ });

// ---------- Firmware: „Fertige Firmware“ nach anderen Tasten (K3, K4) ----------
await teil('firmware', async () => {
  let zoegern = 200;
  const geladen = [];
  const { p } = await neu({ vor: async (_p, ctx) => {
    await ctx.route(/tonuino\.github\.io.*\.hex/, async (r) => {
      geladen.push(r.request().url()); await warte(zoegern);
      await r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: hex(20000) }).catch(() => undefined);
    });
  } });
  await zeige(p, 'firmware', 'aioplus-3-source');
  await p.getByText(/^Fertige Firmware/).click(); await warte(1200);
  const nach3 = await alles(p);
  ok(geladen.length === 1, `3 Tasten: geladen (${geladen.length})`);
  await p.locator('.fw-nav').getByRole('button', { name: 'Zurück' }).click(); await warte(300);
  await p.getByText(/^5 Tasten/).first().click(); await weiter(p).click(); await warte(1500);
  await foto(p, 'firmware-k3');
  ok(geladen.length === 2 && geladen[1] !== geladen[0], `Nach „5 Tasten“ lädt die passende von selbst (${geladen.length}: ${geladen.map((u) => u.split('/').slice(-2)[0]).join(', ')})`);
  ok(!/wird geladen …/.test(await alles(p)) && nach3.length > 0, 'Laden ist fertig');
  // K4: während des Ladens umwählen
  zoegern = 2500; geladen.length = 0;
  await p.locator('.fw-nav').getByRole('button', { name: 'Zurück' }).click(); await warte(300);
  await p.getByText(/^3 Tasten/).first().click(); await weiter(p).click(); await warte(500);
  await p.locator('.fw-nav').getByRole('button', { name: 'Zurück' }).click(); await warte(200);
  await p.getByText(/^5 Tasten/).first().click(); await weiter(p).click(); await warte(6500);
  const t = await alles(p);
  await foto(p, 'firmware-k4');
  ok(/5/.test((t.match(/ALLinONE_Plus[^ ]*\.hex/) ?? [''])[0]), `Es zählt die Firmware für 5 Tasten: ${(t.match(/ALLinONE[^ ]*/) ?? ['keine'])[0]}`);
});

// ---------- Karten: Version der Box (K1), Minuten (A3), gelesene Karte (A1) ----------
await teil('karten', async () => {
  const { p } = await neu();
  await zeige(p, 'karte', 'box');
  await p.getByRole('button', { name: /Mehr Arten/ }).click(); await warte(300);
  await p.locator('.modal').getByText('Hörbuch einzeln', { exact: true }).click(); await warte(400);
  const wahl = sel(p.locator('.modal'), 'Titel pro Auflegen');
  const opt = await wahl.locator('option').allInnerTexts().catch(() => []);
  ok(opt.some((x) => /^5 Titel, etwa \d+ (Minuten|Stunde)/.test(x)), `„Titel pro Auflegen“ nennt Minuten: ${opt[4]}`);
  await foto(p, 'karte-minuten');
  ok(/Nur falls die Box fragt/.test(await alles(p)), 'Version unbekannt: „Letzter Ordner“ steht als „Nur falls die Box fragt“ da');
  // Eine Karte, die nur gelesen wird
  await p.evaluate(() => window.__bsFoto.zu?.()); await p.keyboard.press('Escape'); await warte();
  await zeige(p, 'karte', 'probeleser');
  const ohne = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('tonuino-studio'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('cards-written'); q.onsuccess = () => res(JSON.stringify(q.result ?? null)); }; }));
  await p.evaluate(() => window.__bsLeser.auflegen('1337b347020603000000000000000000')); await warte(2500);
  ok(/Auf dem Leser liegt eine Karte/.test(await alles(p)), 'Die Karte auf dem Leser wird gelesen');
  await p.evaluate(() => window.__bsLeser.weg()); await warte(2500);
  const m = await ohne();
  ok(/"0?6"|:6\b|\b6\b/.test(m ?? ''), `Gelesen und abgenommen: Ordner 6 hat eine Karte (${(m ?? '').slice(0, 120)})`);
  await p.evaluate(() => window.__bsLeser.auflegen('1337b347025803000000000000000000')); await warte(2500); await p.evaluate(() => window.__bsLeser.weg()); await warte(2500);
  ok((await ohne()) === m, 'Eine Karte für einen Ordner, den es hier nicht gibt, zählt nicht');
});

// ---------- Tastenzettel und Tasten-Sticker (K6) ----------
await teil('zettel', async () => {
  const { p } = await neu();
  await zeige(p, 'tastenzettel');
  const waehle = (l, v) => sel(p, l).selectOption({ label: v });
  await waehle('Firmware', 'TonUINO 2.1'); await waehle('Tasten', '5 Tasten'); await warte(400);
  const z = await text(p.locator('.zettel-karte'));
  ok(/Vor kurz Lauter/.test(z) && /Lauter kurz Beim Hören: nächster Titel/.test(z), 'TonUINO 2.1 mit 5 Tasten: ab Werk getauscht');
  ok((await sel(p, 'Vor und Zurück').count()) === 1, 'Zeile „Vor und Zurück“ zum Ändern');
  await foto(p, 'zettel-21-5');
  await waehle('Vor und Zurück', 'Nächster Titel'); await warte(300);
  ok(/Vor kurz Nächster Titel/.test(await text(p.locator('.zettel-karte'))), 'Umgestellt: Vor kurz ist „Nächster Titel“');
  await p.getByText('Kurzwahlen eintragen').click(); await warte(300);
  ok((await p.getByLabel('Lauter kurz, wenn nichts läuft').count()) === 1, 'Kurzwahl 2 startet mit „Lauter kurz“');
  await waehle('Tasten', '3 Tasten'); await warte(300);
  ok((await gewaehlt(sel(p, 'Kurz drücken'))) === 'Lauter und leiser', 'Andere Tastenzahl: wieder „wie ab Werk“');
});

// ---------- Sticker auf rundem Papier (S5) ----------
await teil('sticker', async () => {
  const { p } = await neu();
  await zeige(p, 'stickerpapier', 'round-30', 1200);
  await zeige(p, 'look', 'tape', 1200);
  const t = await text(p.locator('.app-body'));
  ok((await p.locator('.look-wahl').count()) === 0, 'Rund: keine vier gleichen Arten');
  ok((await sel(p, 'Logo').count()) === 0 && !/Kein Platz auf so kleinen/.test(t), 'Rund 30 mm: kein Logo zu wählen');
  const bild = sel(p, 'Bild');
  ok((await bild.count()) === 1, '„Bild“ bleibt wählbar');
  await foto(p, 'sticker-rund');
  await bild.selectOption({ label: 'Zugeschnitten' }); await warte(800);
  await zeige(p, 'stickerpapier', 'herma-5028', 900); await zeige(p, 'look', 'full', 900);
  ok((await p.locator('.look-wahl').count()) === 1 && (await sel(p, 'Logo').count()) === 1, 'Karten-Etikett: Arten und Logo sind da');
  await sel(p, 'Logo').selectOption({ label: 'Schriftzug' }); await warte(300);
  const feld = p.getByLabel('Schriftzug', { exact: true });
  await feld.fill(''); await feld.pressSequentially('Die Musikbox von Emma und Paul'); await warte(400);
  ok((await feld.inputValue()).length === 24, `Schriftzug: höchstens 24 Zeichen (${await feld.inputValue()})`);
  await zeige(p, 'stickerpapier', 'round-30', 900); await zeige(p, 'look', 'blur', 900);
  ok((await gewaehlt(bild)) === 'Zugeschnitten', '„Zugeschnitten“ auf rund bleibt, egal wie die Karten aussehen');
  ok(!(await p.getByText('Unschärfe', { exact: true }).count()), 'Rund mit „Klassisch“: keine Unschärfe');
  // „Sticker anpassen“
  await zeige(p, 'anpassen', '1', 1800);
  const m = await text(p.locator('.modal').last());
  ok(!(await sel(p.locator('.modal'), 'Stil').count()) && !(await sel(p.locator('.modal'), 'Logo').count()) && /Nummer/.test(m), '„Sticker anpassen“ auf rund: ohne Stil und Logo');
  await foto(p, 'sticker-rund-anpassen');
  // schon abgezogen
  await p.keyboard.press('Escape'); await warte();
  await zeige(p, 'stickerpapier', 'round-30', 600);
  await p.locator('.sheet-hit.empty').nth(2).click(); await warte(300);
  await p.getByRole('menuitem', { name: /Nur dieses abgezogen|Schon abgezogen/ }).click(); await warte(700);
  await foto(p, 'sticker-rund-abgezogen');
  ok((await p.locator('.sheet-hit.used').count()) === 1, 'Ein Feld ist abgezogen');
});

// ---------- Sticker: Bilder, die sich nicht öffnen lassen ----------
await teil('bilder', async () => {
  const { p } = await neu({ init: () => { delete window.showOpenFilePicker; } });
  await zeige(p, 'look', 'tape', 1000);
  const waehle = async (tun, dateien) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), tun()]); await fc.setFiles(dateien); await warte(1200); };
  const kaputt = { name: 'kaputt.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]) };
  await waehle(() => sel(p, 'Logo').selectOption({ label: 'Eigenes Bild' }), kaputt);
  const m = await text(p.locator('.toast-stack'));
  ok(/Logo lässt sich nicht laden/.test(m), `Kaputtes Logo wird gemeldet (${m.slice(0, 90)})`);
  ok((await gewaehlt(sel(p, 'Logo'))) !== 'Eigenes Bild', 'und nicht genommen');
});
// ---------- Sichern: nicht lesbare Dateien, unfertige Sicherung, Schreibschutz, Aufhören (W2, W6, T2) ----------
// Der Sicherungsordner liegt im Browserspeicher; `__unlesbar`: Dateiname, der sich nicht lesen lässt; `__langsam`: ms je Datei;
// `__schreibschutz`: die SD-Karte nimmt nichts an.
const sichereInit = () => {
  const vor = window.showDirectoryPicker;
  window.showDirectoryPicker = async (o) => (o?.id === 'tonuino-backup' ? (await navigator.storage.getDirectory()).getDirectoryHandle('Sicherungen', { create: true }) : vor(o));
};
const haken = (p) => p.evaluate(async () => {
  const wurzel = await window.showDirectoryPicker({});
  const d = await wurzel.getDirectoryHandle('05'), f = await d.getFileHandle('001.mp3');
  const P = Object.getPrototypeOf(f), lies = P.getFile, schreib = P.createWritable;
  P.getFile = async function () {
    if (window.__unlesbar && this.name === window.__unlesbar) throw new DOMException('The requested file could not be read.', 'NotReadableError');
    if (window.__langsam) await new Promise((r) => setTimeout(r, window.__langsam));
    return lies.call(this);
  };
  P.createWritable = async function (o) { if (window.__schreibschutz) throw new DOMException('read only', 'NoModificationAllowedError'); return schreib.call(this, o); };
});
const imDialog = (p) => p.locator('.modal').last();
const ordnerWaehlen = async (p) => { const w = imDialog(p).getByRole('button', { name: 'Weiter' }); if (await w.count()) { await w.click(); await warte(800); } await imDialog(p).getByRole('button', { name: /Ordner .*wählen|Speicherort|Sichern/ }).last().click(); };
const wartAuf = async (p, was, ms = 60000) => { await imDialog(p).getByText(was).first().waitFor({ timeout: ms }); await warte(300); };

await teil('sichern', async () => {
  const { p } = await neu({ init: sichereInit });
  await haken(p);
  await p.evaluate(() => { window.__unlesbar = '003.mp3'; });
  await zeige(p, 'aufbauen', 'rebuild', 1200);
  await ordnerWaehlen(p);
  await wartAuf(p, 'Noch einmal lesen');
  let t = await text(imDialog(p));
  await foto(p, 'sichern-luecken');
  ok(/nicht lesen|nicht lesbar/.test(t) && /Nach dem Formatieren/.test(t) && /Ohne .* weiter/.test(t), `Vor dem Formatieren steht, was fehlt: ${t.slice(0, 260)}`);
  ok(!/Neue SD-Karte einstecken|FAT32/.test(t), 'Formatieren kommt erst nach der Bestätigung');
  await p.evaluate(() => { window.__unlesbar = ''; });
  await imDialog(p).getByRole('button', { name: 'Noch einmal lesen' }).click();
  await wartAuf(p, /fertig und geprüft/);
  t = await text(imDialog(p));
  ok(!/fehlen|nicht lesen/.test(t), `Beim zweiten Lesen ist alles da: ${t.slice(0, 160)}`);
  await p.keyboard.press('Escape'); await warte(500);
  t = await text(imDialog(p));
  await foto(p, 'sichern-aufhoeren');
  ok(/Jetzt aufhören\?/.test(t) && /Sichern und umziehen/.test(t) && /Später weitermachen/.test(t), `Aufhören-Frage: ${t}`);
  await imDialog(p).getByRole('button', { name: 'Später weitermachen' }).click(); await warte(500);
  ok(await p.locator('.modal').count() === 0, 'Danach zu');
});
await teil('sichern2', async () => {
  // Nur sichern, schreibgeschützt und ohne Namensliste auf der SD-Karte (W6), mit einer nicht lesbaren Datei.
  const { p } = await neu({ init: sichereInit });
  await haken(p);
  await p.evaluate(() => { window.__schreibschutz = true; window.__unlesbar = '003.mp3'; });
  await zeige(p, 'aufbauen', 'backup', 1200);
  await ordnerWaehlen(p);
  await wartAuf(p, /gesichert und geprüft/);
  let t = await text(imDialog(p));
  await foto(p, 'sichern-nur');
  ok(/Der Rest ist gesichert und geprüft/.test(t) && /nicht lesen/.test(t), `Schreibgeschützt gesichert, Fehlendes genannt: ${t.slice(0, 240)}`);
  await imDialog(p).getByRole('button', { name: 'Fertig' }).click(); await warte(500);
  await p.evaluate(() => { window.__schreibschutz = false; });
  // Zurückspielen nennt, was fehlt
  await zeige(p, 'aufbauen', 'restore', 1000);
  await ordnerWaehlen(p); await warte(2500);
  t = await text(imDialog(p));
  await foto(p, 'sichern-zurueck');
  ok(/nicht lesen|fehlen|fehlt/.test(t), `Zurückspielen nennt, was fehlt: ${t.slice(0, 300)}`);
});
await teil('sichern3', async () => {
  // Mitten im Sichern angehalten: die unfertige Sicherung wird angeboten und sagt, wie viel fehlt (W2).
  const { p } = await neu({ init: sichereInit });
  await haken(p);
  await zeige(p, 'aufbauen', 'backup', 1200);
  await p.evaluate(() => { window.__langsam = 20; });
  await ordnerWaehlen(p); await wartAuf(p, / [1-9]\d\d? von \d+ Dateien/);
  await imDialog(p).getByRole('button', { name: 'Anhalten' }).click();
  await wartAuf(p, /Angehalten/);
  await p.evaluate(() => { window.__langsam = 0; });
  await p.keyboard.press('Escape'); await warte(500);
  await zeige(p, 'aufbauen', 'restore', 1000);
  await ordnerWaehlen(p); await warte(2500);
  const t = await text(imDialog(p));
  await foto(p, 'sichern-unfertig');
  ok(/Nicht fertig geworden|nicht fertig geworden/.test(t) && /von [\d.]+ Dateien fehlen/.test(t), `Unfertige Sicherung: ${t.slice(0, 300)}`);
});

// ---------- „Noch zu tun“ (B6), voller Ordner (W9) ----------
/** Schreibt auf die gedachte SD-Karte: `f(h)` bekommt den Griff ihrer Wurzel; danach neu einlesen. */
const aufKarte = async (p, f) => {
  await p.evaluate(`(async () => { const h = await window.showDirectoryPicker({}); await (${f.toString()})(h); })()`);
  await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(300);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Neu einlesen' }).click(); await warte(3000);
};
await teil('zutun', async () => {
  const { p } = await neu();
  await aufKarte(p, async (h) => {
    const kopie = async (d, a, b) => { const x = await (await d.getFileHandle(a)).getFile(); const w = await (await d.getFileHandle(b, { create: true })).createWritable(); await w.write(x); await w.close(); };
    // 1 und 2: ein Titel dazu (außerhalb geändert). 13 und 14: Lücke in den Nummern.
    for (const n of ['01', '02']) { const d = await h.getDirectoryHandle(n); let z = 0; for await (const _ of d.keys()) z++; await kopie(d, '001.mp3', `${String(z + 1).padStart(3, '0')}.mp3`); }
    for (const n of ['13', '14']) { const d = await h.getDirectoryHandle(n); await d.removeEntry('002.mp3'); }
  });
  await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(500);
  const leiste = p.locator('.split-sidebar');
  let t = await text(leiste);
  await foto(p, 'zutun');
  ok(/Alle reparieren/.test(t) && /Alle anpassen/.test(t), `Gebündelt mit Sammelknöpfen: ${t.slice(0, 400)}`);
  ok(t.indexOf('Alle reparieren') < t.indexOf('Alle anpassen'), 'Fehler stehen zuerst');
  await leiste.getByRole('button', { name: /Außerhalb von Dudelino geändert/ }).click(); await warte(300);
  await foto(p, 'zutun-auf');
  await leiste.locator('.expander-body button').first().click(); await warte(900);
  const zurueck = leiste.getByRole('button', { name: 'Zurück zu „Noch zu tun“' });
  ok(await zurueck.count() === 1, 'Im Ordner: Zurück zur Liste');
  t = await text(leiste);
  await foto(p, 'zutun-ordner');
  ok(/Außerhalb von Dudelino geändert/.test(t) && /1 neuer Titel ohne Namen/.test(t) && /Liste anpassen/.test(t), 'Im Ordner dieselben Wörter');
  await zurueck.click(); await warte(500);
  t = await text(leiste);
  ok(/Alle anpassen/.test(t) && await leiste.locator('.expander-body').count() === 1, 'Zurück in der Liste, die Gruppe ist noch auf');
  await leiste.getByRole('button', { name: 'Alle anpassen' }).click(); await warte(2500);
  t = await text(leiste);
  ok(!/Alle anpassen/.test(t) && /2 Titellisten angepasst/.test(await alles(p)), 'Alle anpassen: die Gruppe ist weg');
  await leiste.getByRole('button', { name: 'Alle reparieren' }).click(); await warte(600);
  t = await text(imDialog(p));
  await foto(p, 'zutun-reparieren');
  ok(/Alle reparieren\?/.test(t) && /13/.test(t) && /14/.test(t), `Nachfrage nur für die Lücken: ${t.slice(0, 220)}`);
  await imDialog(p).getByRole('button', { name: 'Jetzt reparieren' }).click(); await warte(4000);
  t = await text(imDialog(p));
  ok(/Fertig repariert/.test(t), `Ergebnis: ${t.slice(0, 200)}`);
  await imDialog(p).getByRole('button', { name: 'Weiter' }).click(); await warte(500);
  ok(await p.locator('.modal').count() === 0, 'Danach zu, nicht in die lange Liste');
  await foto(p, 'zutun-fertig');
});
await teil('zutun-handy', async () => {
  for (const dunkel of [false, true]) {
    const { p, ctx } = await neu({ handy: true, dunkel });
    await aufKarte(p, async (h) => {
      for (const n of ['01', '02']) await (await h.getDirectoryHandle(n)).removeEntry('016.mp3');
      for (const n of ['13', '14']) await (await h.getDirectoryHandle(n)).removeEntry('002.mp3');
    });
    await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(500);
    const leiste = p.locator('.split-sidebar'), art = dunkel ? '-dunkel' : '';
    await leiste.getByRole('button', { name: /Titelnummern fehlen/ }).click(); await warte(300);
    await foto(p, `zutun-handy${art}`);
    ok(await leiste.evaluate((e) => [...e.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; })), `Handy${art}: alles im Bild`);
    await leiste.locator('button', { hasText: 'Konzert am Herd' }).click(); await warte(900);
    await foto(p, `zutun-handy-ordner${art}`);
    ok(await leiste.getByRole('button', { name: 'Zurück zu „Noch zu tun“' }).count() === 1, 'Handy: Zurück zur Liste');
    await ctx.close();
  }
});
await teil('voll', async () => {
  // W9: 260 Titel in einem Ordner, planFix kann nichts tun.
  const { p } = await neu();
  await aufKarte(p, async (h) => {
    const d = await h.getDirectoryHandle('15'), x = await (await d.getFileHandle('001.mp3')).getFile();
    for (let i = 2; i <= 260; i++) { const w = await (await d.getFileHandle(`${String(i).padStart(3, '0')}.mp3`, { create: true })).createWritable(); await w.write(x); await w.close(); }
  });
  await zeige(p, 'pruefen', '', 800);
  let t = await text(imDialog(p));
  const knopf = imDialog(p).locator('.list-group-item', { hasText: 'Ordner 15' }).getByRole('button', { name: 'Nummern vergeben' }).first();
  console.log('     ', t.slice(0, 300));
  if (await knopf.count()) {
    await knopf.click(); await warte(600);
    t = await text(imDialog(p));
    await foto(p, 'voll');
    ok(!/Das passiert/.test(t) || /Jetzt reparieren/.test(t), `Keine leere Seite „Das passiert“: ${t.slice(0, 260)}`);
    ok(!/Nichts zu tun/.test(t), 'Kein Knopf „Nichts zu tun“');
  } else ok(false, 'Knopf für den vollen Ordner gefunden');
});

// ---------- „Gründlich prüfen“: doppelte Titel (A5) ----------
await teil('doppelte', async () => {
  const { p } = await neu();
  // Derselbe lange Titel in drei Ordnern (kurze, unter 30 s, zählen nicht als doppelt).
  await aufKarte(p, async (h) => {
    const x = await (await (await h.getDirectoryHandle('14')).getFileHandle('001.mp3')).getFile();
    for (const n of ['05', '15']) { const w = await (await (await h.getDirectoryHandle(n)).getFileHandle('002.mp3', { create: true })).createWritable(); await w.write(x); await w.close(); }
  });
  await zeige(p, 'pruefen', 'gruendlich', 800);
  await imDialog(p).getByRole('button', { name: 'Prüfen' }).click();
  await wartAuf(p, 'Doppelte Titel', 60000);
  await foto(p, 'doppelte');
  const z = imDialog(p).locator('button[aria-expanded]').first();
  await z.click(); await warte(300);
  ok(/-mal/.test(await text(z)), `Doppelt: ${(await text(z)).slice(0, 160)}`);
  const eins = imDialog(p).locator('.expander-body button').nth(1), was = await text(eins);
  const ordner = /Ordner (\d\d)/.exec(was)?.[1];
  await eins.click(); await warte(1500);
  await foto(p, 'doppelte-sprung');
  ok(await p.locator('.modal').count() === 0 && (await p.locator('.split-sidebar').getAttribute('aria-label')) === `Nr. ${ordner}`, `Sprung in Ordner ${ordner}`);
  const m = p.locator('.titel-liste .list-group-item').filter({ has: p.locator('xpath=self::*[contains(@class,"gewaehlt") or @aria-selected="true"]') });
  console.log('      markiert:', await m.count(), '|', was);
});

// ---------- „Lautstärke anpassen“ für mehrere Ordner (A4) ----------
await teil('laut', async () => {
  const { p } = await neu();
  await p.locator('.shelf-card').nth(0).click({ modifiers: ['Control'] });
  await p.locator('.shelf-card').nth(1).click({ modifiers: ['Control'] }); await warte(300);
  await foto(p, 'laut-leiste');
  await p.locator('.regal-leiste').getByRole('button', { name: 'Lautstärke anpassen …' }).click(); await warte(900);
  let t = await text(imDialog(p));
  await foto(p, 'laut-frage');
  ok(/Lautstärke von 2 Ordnern anpassen\?/.test(t), `Frage: ${t.slice(0, 200)}`);
  await imDialog(p).getByRole('button', { name: 'Lautstärke anpassen', exact: true }).click(); await warte(1500);
  await foto(p, 'laut-laeuft');
  await p.waitForFunction(() => /\d Ordner (angepasst|waren schon|war schon)|Nicht oder nicht ganz|hat nicht geklappt|aufgehört/.test(document.body.innerText), null, { timeout: 90000 });
  t = await alles(p);
  await foto(p, 'laut-fertig');
  ok(/2 Ordner angepasst|Alle 2 Ordner waren schon richtig/.test(t), `Ergebnis: ${(/[^.]*Ordner (angepasst|war)[^.]*\./.exec(t) ?? [t.slice(-300)])[0]}`);
});

// ---------- Werkstatt, Startseite, Hilfe (E1, E2, E3) ----------
await teil('werkstatt', async () => {
  for (const handy of [false, true]) {
    const { p, ctx } = await neu({ handy });
    await p.locator('nav').getByText('Werkstatt', { exact: true }).last().click(); await warte(900);
    const t = await alles(p);
    await foto(p, `werkstatt${handy ? '-handy' : ''}`);
    ok(['Was die Box selbst sagt', 'Schlummern, Stopptanz, Admin-Karte', 'Das Programm der Box, per USB', 'Klappt was nicht?'].every((x) => t.includes(x)), `Werkstatt${handy ? ' (Handy)' : ''}: Unterzeilen und Hilfe`);
    await p.getByText('Klappt was nicht?').first().click(); await warte(900);
    const h = await alles(p);
    ok(/Probleme mit der Box/.test(h) && /Einzelne Titel sind zu laut/.test(h), 'Klappt was nicht? öffnet die Hilfe');
    await ctx.close();
  }
});
await teil('start', async () => {
  for (const handy of [false, true]) {
    const { p, ctx } = await neu({ handy });
    await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(1200);
    const t = await alles(p);
    await foto(p, `start${handy ? '-handy' : ''}`);
    ok(await p.evaluate(() => [...document.querySelectorAll('.start-links > *')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), 'Nichts ragt über den Rand');
    ok(/Titel hinzufügen Karte zum Auflegen einrichten Sticker drucken/.test(t), `Startseite nennt den Weg${handy ? ' (Handy)' : ''}`);
    await ctx.close();
  }
});
await teil('leiste-handy', async () => {
  const { p } = await neu({ handy: true });
  await p.evaluate(() => { const e = (x) => new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch' }); document.querySelector('.shelf-card')?.dispatchEvent(e()); });
  await warte(600);
  const box = await p.locator('.shelf-card').first().boundingBox();
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 40, y: box.y + 40 }] }); await warte(900);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await warte(500);
  await foto(p, 'leiste-handy');
  const l = p.locator('.regal-leiste');
  if (ok(await l.count() === 1, 'Lang drücken zeigt die Leiste')) {
    await l.getByRole('button', { name: 'Mehr' }).click(); await warte(300);
    await foto(p, 'leiste-handy-menue');
    ok(/Lautstärke anpassen/.test(await text(p.locator('.dropdown-menu.show'))), 'Schmal: im Menü');
  }
});

//NEU

await browser.close(); await server.close();
console.log(fehler ? `\n${fehler} Fehler` : '\nalles ok');
process.exit(fehler ? 1 : 0);
