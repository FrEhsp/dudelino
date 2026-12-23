// Karte einrichten, viele Karten, Werkstatt, Lötplan und Einstellungen nach der Prüfung vom 23.12.2026 (fable-web-2312b:
// werkstatt 1 bis 9, handy 2, 3, 5, 8, 9, einstieg Verbesserung 1) im FERTIGEN Bau. Die Box am USB ist erfunden: sie
// antwortet auf WRITECARD wie TNG und merkt sich jede Zeile, die ankommt.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-2312-karte.mjs [Fall …]   (BILDER=/tmp/bilder macht Fotos)
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const wahl = process.argv.slice(2);
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const bis = async (f, ms = 15000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await new Promise((r) => setTimeout(r, 100)); } };

/** Im Browser: eine Box an Web Serial. __box.got: empfangene Zeilen, __box.karte(): eine Karte liegt auf. */
function erfundeneBox() {
  const START = 'TonUINO Version 3.3.3\r\nV3.3.3 17.09.26\r\nC 3\r\nVer:2\r\nVol:20 3 8 15 3 8\r\nMFRC522: 146\r\nVolume: 8\r\nenter Idle\r\n';
  const enc = new TextEncoder(), dec = new TextDecoder(), box = (window.__box = { got: [] });
  let strom = null, readable = null, writable = null, rest = '', wartet = null;
  const send = (t) => { try { strom?.enqueue(enc.encode(t)); } catch { /* zu */ } };
  const zeile = (l) => {
    box.got.push(l);
    if (/^WRITECARD CANCEL/.test(l)) { wartet = null; setTimeout(() => send('WRITECARD: ERR\r\n'), 20); return; }
    const m = /^WRITECARD ([\d,]+)/.exec(l);
    if (m) { wartet = m[1]; setTimeout(() => send('enter WriteC\r\n'), 30); }
  };
  box.karte = () => { if (!wartet) return false; wartet = null; send('MIFARE_Write 4 ok\r\n'); setTimeout(() => send('WRITECARD: OK\r\nenter Idle\r\n'), 200); return true; };
  const port = new EventTarget();
  port.getInfo = () => ({ usbVendorId: 0x1a86, usbProductId: 0x7523 });
  Object.defineProperty(port, 'readable', { get: () => readable });
  Object.defineProperty(port, 'writable', { get: () => writable });
  port.open = async () => {
    readable = new ReadableStream({ start(x) { strom = x; }, cancel() { strom = null; } });
    writable = new WritableStream({ write(d) { rest += dec.decode(d); let i; while ((i = rest.search(/[\r\n]/)) >= 0) { const l = rest.slice(0, i); rest = rest.slice(i + 1); if (l) zeile(l); } } });
    setTimeout(() => send(START), 150);
  };
  port.setSignals = async (s) => { if (s.dtr && s.rts) setTimeout(() => send(START), 150); };
  port.close = async () => { readable = writable = strom = null; };
  const serial = new EventTarget();
  serial.getPorts = async () => [port];
  serial.requestPort = async () => port;
  Object.defineProperty(Navigator.prototype, 'serial', { get: () => serial, configurable: true });
}

/** Eine Seite mit Mias Box, ohne SD-Karte oder am Handy (dort gibt es keine). */
async function neu({ b = 1366, h = 768, karte = true, handy = false, box = false, hash = '', dunkel = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: b, height: h }, deviceScaleFactor: 1, hasTouch: handy, isMobile: handy, colorScheme: dunkel ? 'dark' : 'light', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'], ...(handy ? { userAgent: ANDROID } : {}) });
  if (karte && !handy) await ctx.addInitScript(PROBE);
  if (box) await ctx.addInitScript(erfundeneBox);
  await ctx.route((u) => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && /^http/.test(u.protocol), (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (/context is sandboxed|'serviceWorker' property/.test(e.message)) return; ok(false, `Seitenfehler: ${e.message}`); });
  if (karte && !handy) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html${hash}`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte && !handy) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await w(p, 600);
  return { ctx, p };
}
const w = (p, ms = 400) => p.waitForTimeout(ms);
const zeige = async (p, n, a = '') => { await p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]); await w(p, 1200); };
const foto = (p, n) => (BILDER ? p.screenshot({ path: `${BILDER}/${n}.png` }) : undefined);
const dlg = (p) => p.locator('.modal-content').last();
const seite = (p) => p.locator('.nav-page:not([hidden])').last();
const text = async (l) => ((await l.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
const knopf = (l, name) => l.getByRole('button', { name, exact: true });
const womit = (l) => l.locator('select').filter({ hasText: 'An der Box' }).first();
// Das erste CANCEL gehört zur Frage, ob die Box Karten schreiben kann: hier zählt, was nach dem ersten Auftrag kommt.
const got = (p) => p.evaluate(() => { const l = window.__box.got.filter((x) => /^WRITECARD/.test(x)); return l.slice(l.findIndex((x) => /\d/.test(x))); });

const FAELLE = {
  // werkstatt 1 (A): die Box bekam WRITECARD und gleich danach CANCEL.
  usb: async () => {
    const { ctx, p } = await neu({ box: true });
    await zeige(p, 'karte', 'usb');
    // Andere Spielart als der Ordner: sie wird beim Schreiben gemerkt, ohne den Schreiber zu stören.
    await dlg(p).getByText('Party', { exact: true }).click(); await w(p);
    await knopf(dlg(p), 'Verbinden').click();
    if (!ok(await bis(() => knopf(dlg(p), 'Karte einrichten').isVisible().catch(() => false)), 'USB: die Box kann Karten schreiben', await text(dlg(p)))) return ctx.close();
    await knopf(dlg(p), 'Karte einrichten').click(); await w(p, 1500);
    const l = await got(p);
    ok(l.some((x) => /^WRITECARD 3,9\b/.test(x)) && !l.some((x) => /CANCEL/.test(x)), 'USB: der Auftrag geht an die Box und bleibt', l);
    ok(/auf die Box legen/.test(await text(dlg(p))), 'USB: die Seite bittet um die Karte');
    await p.keyboard.press('Escape'); await w(p);
    ok(/auf die Box legen/.test(await text(dlg(p))), 'USB: Escape schließt nicht beim Schreiben');
    await p.evaluate(() => window.__box.karte());
    ok(await bis(() => knopf(dlg(p), 'Ja, stimmt').isVisible().catch(() => false)), 'USB: „Geschrieben“ kommt an', await text(dlg(p)));
    ok(await dlg(p).locator('.btn-primary').count() === 1, 'USB: beim Prüfen ist nur „Ja, stimmt“ lila'); await foto(p, 'usb-pruefen');
    await knopf(dlg(p), 'Ja, stimmt').click(); await w(p);
    await knopf(dlg(p), 'Fertig').last().click(); await w(p);
    ok(/Die Karte ist eingerichtet/.test(await text(dlg(p))), 'USB: am Ende eingerichtet'); await foto(p, 'usb-fertig');
    await knopf(dlg(p), 'Sticker drucken').click(); await w(p, 1500);
    ok(/#\/sticker/.test(p.url()) && !(await p.locator('.modal-content').count()), 'USB: weiter zu „Sticker drucken“', p.url());
    await zeige(p, 'karte', 'box');
    ok(await dlg(p).locator('label').filter({ hasText: 'Party' }).first().locator('input').isChecked(), 'USB: die Spielart steht beim Ordner');
    await ctx.close();
  },
  // werkstatt 5: Escape und Zurück ließen auf der Seite mitten im Schreiben alles fallen.
  'usb-viele': async () => {
    const { ctx, p } = await neu({ box: true });
    await zeige(p, 'karte', 'usb'); await knopf(dlg(p), 'Fertig').click(); await w(p);
    await zeige(p, 'viele');
    await knopf(seite(p), 'Verbinden').click();
    ok(await bis(() => knopf(seite(p), 'Karten einrichten').isVisible().catch(() => false)), 'Viele: die Box kann Karten schreiben');
    await knopf(seite(p), 'Karten einrichten').click(); await w(p, 1200);
    await p.keyboard.press('Escape'); await w(p); await p.goBack(); await w(p, 800);
    ok(/auf die Box legen/.test(await text(seite(p))) && !(await got(p)).some((x) => /CANCEL/.test(x)), 'Viele: Escape und Zurück brechen das Schreiben nicht ab', await got(p));
    await knopf(seite(p), 'Abbrechen').click(); await w(p, 1500);
    await p.keyboard.press('Escape'); await w(p, 800);
    ok(!/Viele Karten auf einmal/.test(await text(p.locator('.nav-page:not([hidden]) .headerbar').last())), 'Viele: nach dem Abbrechen geht die Seite zu');
    await ctx.close();
  },
  // werkstatt 2: „Karte ist fertig“ merkt die Spielart beim Ordner; einstieg Verbesserung 1: der Weg zum Sticker.
  art: async () => {
    const { ctx, p } = await neu();
    const art = () => dlg(p).locator('input[type=radio]:checked').evaluateAll((r) => r.map((e) => e.closest('.list-group-item').querySelector('.row-title').innerText).join());
    await zeige(p, 'karte', '9');
    const vorher = await art(), neuArt = vorher === 'Hörbuch' ? 'Album' : 'Hörbuch';
    await dlg(p).getByText(neuArt, { exact: true }).click(); await w(p);
    await knopf(dlg(p), 'Karte ist fertig').click(); await w(p, 800);
    ok(await knopf(dlg(p), 'Sticker drucken').isVisible() && await dlg(p).locator('.modal-footer .btn-primary').count() === 1, 'Art: danach „Sticker drucken“ und ein Hauptknopf', await text(dlg(p).locator('.modal-footer'))); await foto(p, 'art-fertig');
    await knopf(dlg(p), 'Fertig').click(); await w(p, 800);
    await zeige(p, 'karte', '9');
    ok(await art() === neuArt, `Art: Nr. 09 bleibt ${neuArt} (vorher ${vorher})`, await art());
    await knopf(dlg(p), 'Karte ist fertig').click(); await w(p);
    await knopf(dlg(p), 'Sticker drucken').click(); await w(p, 1500);
    const an = await p.locator('.auswahl-zeile').evaluateAll((l) => l.filter((z) => z.querySelector('input:checked')).map((z) => z.innerText.replace(/\s+/g, ' ')));
    ok(/#\/sticker/.test(p.url()) && an.length === 1, 'Art: „Sticker drucken“ mit diesem Ordner', an);
    await ctx.close();
  },
  // werkstatt 3: eine Nummer, die es nicht gibt, stand danach als Ordner im Regal.
  geist: async () => {
    const { ctx, p } = await neu();
    const kacheln = () => p.locator('.shelf-card').count();
    const vorher = await kacheln();
    await zeige(p, 'karte', 'box');
    await dlg(p).getByText('Andere Karte').click(); await w(p);
    await dlg(p).locator('input[type=number]').fill('50'); await w(p, 200);
    ok(/Nr\. 50 gibt es auf der SD-Karte nicht\./.test(await text(dlg(p))), 'Geist: der Auswahl-Dialog sagt, dass es Nr. 50 nicht gibt'); await foto(p, 'geist-andere');
    await dlg(p).locator('input[type=number]').press('Enter'); await w(p, 600);
    await dlg(p).getByText('Party', { exact: true }).click(); await w(p);
    await knopf(dlg(p), 'Viele Karten').click(); await w(p, 1500);
    const zeile = seite(p).locator('.list-group-item').filter({ hasText: 'Nr. 50' });
    ok(await zeile.locator('input').first().isChecked().catch(() => false), 'Geist: die Karte für Nr. 50 steht gewählt in der Liste', await text(seite(p))); await foto(p, 'geist-liste');
    await p.keyboard.press('Escape'); await w(p, 1000);
    ok(await kacheln() === vorher, `Geist: „Meine Box“ hat weiter ${vorher} Kacheln`, await kacheln());
    await zeige(p, 'karte', '50'); await knopf(dlg(p), 'Karte ist fertig').click(); await w(p, 800);
    ok(!(await knopf(dlg(p), 'Sticker drucken').count()), 'Geist: ohne Ordner kein „Sticker drucken“');
    await knopf(dlg(p), 'Fertig').click(); await w(p);
    ok(await kacheln() === vorher, 'Geist: auch „Karte ist fertig“ legt keinen Ordner an', await kacheln());
    await ctx.close();
  },
  ohnekarte: async () => {
    const { ctx, p } = await neu();
    await zeige(p, 'karte', '9'); await knopf(dlg(p), 'Karte ist fertig').click(); await w(p); await knopf(dlg(p), 'Fertig').click(); await w(p);
    await zeige(p, 'viele');
    await knopf(seite(p), 'Ohne Karte').click(); await w(p);
    const l = await seite(p).locator('label.list-group-item').evaluateAll((z) => z.map((x) => [parseInt(x.innerText, 10), x.querySelector('input').checked]));
    ok(l.length > 3 && l.every(([n, an]) => an === (n !== 9)), 'Ohne Karte: alle bis auf den Ordner, der schon eine hat', l); await foto(p, 'ohne-karte');
    await ctx.close();
  },
  // werkstatt 4: die Einstellungen kannten den Weg „USB an die Box“ nicht.
  einst: async () => {
    const { ctx, p } = await neu();
    await zeige(p, 'karte', 'usb'); await knopf(dlg(p), 'Fertig').click(); await w(p);
    await zeige(p, 'einstellungen');
    const s = womit(seite(p));
    ok(await s.evaluate((x) => x.selectedOptions[0].text) === 'USB an die Box', 'Einstellungen: der gewählte Weg steht da', await s.evaluate((x) => x.selectedOptions[0].text));
    await seite(p).getByText('Einstellungen zurücksetzen').click(); await w(p);
    ok(/: USB an die Box → An der Box/.test(await text(dlg(p))), 'Einstellungen: „Zurücksetzen“ nennt ihn genauso', await text(dlg(p)));
    await ctx.close();
  },
  // werkstatt 6: Schritte der Extras zeigten nur das Bild.
  loetschritt: async () => {
    const { ctx, p } = await neu();
    await zeige(p, 'loetplan', 'classic-3-platine|drehgeber+ring|1'); await w(p, 1200);
    const st = [];
    for (let i = 0; i < 20; i++) {
      st.push({ t: await text(p.locator('.lp-schritt .heading')), n: await p.locator('.lp-kasten .lp-draht').count() });
      const v = p.getByRole('button', { name: 'Nächster Schritt' });
      if (await v.isDisabled()) break;
      await v.click(); await w(p, 300);
    }
    const ex = st.filter((s) => /Drehknopf|LED-Ring/.test(s.t));
    ok(ex.length === 2 && ex.every((s) => s.n >= 3), 'Lötplan: Drehknopf und LED-Ring mit ihren Drähten', st); await w(p, 800); await foto(p, 'loet-extra');
    await ctx.close();
  },
  // werkstatt 7: der Satz stand über 152 Treffern.
  jugend: async () => {
    const { ctx, p } = await neu({ karte: false, hash: '#/entdecken' });
    await bis(() => seite(p).or(p.locator('.quelle-filter')).first().isVisible());
    await p.getByRole('radio', { name: 'Ab 12' }).or(p.getByRole('button', { name: 'Ab 12' })).first().click(); await w(p, 800);
    const t = await text(p.locator('.quelle-seite')), n = Number(/(\d+) (?:Titel|Hörspiele|Treffer|Folgen|Sendungen|Reihen|Quellen)/.exec(t)?.[1]);
    ok(/Ab 12/.test(t) && !/Auswahl noch klein/.test(t), `Entdecken: „Ab 12“ ohne den Satz zur kleinen Auswahl (${n})`, t.slice(0, 300));
    await ctx.close();
  },
  // werkstatt 9: ohne SD-Karte hinzugefügt, neu geladen, weg.
  spezial: async () => {
    const { ctx, p } = await neu({ karte: false, hash: '#/werkstatt/spezialkarten' });
    await seite(p).getByRole('button', { name: /Spezialkarte hinzufügen/ }).click(); await w(p);
    await knopf(dlg(p), 'Hinzufügen').click(); await w(p, 1000);
    await p.reload(); await w(p, 2500);
    ok(/Schlummerkarte/.test(await text(seite(p))), 'Spezialkarten: nach dem Neuladen noch da', await text(seite(p)));
    await p.goto(`${server.url}bootstrap.html#/werkstatt/viele`); await p.reload(); await w(p, 2500);
    ok(/Schlummerkarte/.test(await text(seite(p))), 'Viele Karten: sie steht auch dort in der Liste', await text(seite(p)));
    await ctx.close();
  },
  // handy 2 und 3: Prozentzahl über „Schritte“, zwei bis drei Zeilen Auswahl unter dem Plan.
  'handy-loet': async () => {
    for (const [b, h] of [[360, 640], [390, 844]]) {
      const { ctx, p } = await neu({ b, h, handy: true, hash: '#/werkstatt/loetplan' }); await w(p, 1500);
      await foto(p, `loet-${b}`);
      await p.getByRole('button', { name: 'Größer' }).tap(); await w(p);
      const r = await p.getByRole('radio', { name: 'Schritte' }).boundingBox();
      const l = p.locator('.lp-unter');
      const m = await l.evaluate((e) => ({ rollt: e.scrollHeight - e.clientHeight, innen: [...e.querySelectorAll('.lp-links, .lp-links *')].filter((x) => x.scrollHeight > x.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(x).overflowY)).length }));
      ok(m.rollt > 500 && !m.innen, `Lötplan ${b}x${h}: Plan und Auswahl rollen zusammen`, m);
      await l.evaluate((e) => e.scrollTo(0, e.scrollHeight)); await w(p, 200);
      const unten = await p.locator('.lp-links').getByText('Box testen').boundingBox();
      ok(!!unten && unten.y + unten.height <= h, `Lötplan ${b}x${h}: das Ende der Auswahl ist zu erreichen`, unten); await foto(p, `loet-${b}-unten`);
      await l.evaluate((e) => e.scrollTo(0, 0));
      await p.touchscreen.tap(r.x + r.width - 6, r.y + r.height / 2); await w(p, 600);
      ok(await p.locator('.lp-schritt').count() === 1, `Lötplan ${b}x${h}: ein Tipp auf den rechten Rand von „Schritte“ wirkt`); await foto(p, `loet-${b}-schritt`);
      await ctx.close();
    }
  },
  // handy 5: das Handy kann seinen eigenen Bildschirm nicht scannen.
  'handy-qr': async () => {
    const { ctx, p } = await neu({ handy: true, b: 390, h: 844, hash: '#/karte' }); await w(p, 1000);
    await womit(dlg(p)).selectOption({ label: 'QR-Code fürs Handy' }); await w(p, 800);
    const t = await text(dlg(p));
    ok(!/unten scannen|QRCode einlesen/.test(t) && /„Liste eingeben“ öffnen und die Liste einfügen/.test(t), 'Handy: die Schritte gehen über die Zwischenablage', t); await foto(p, 'handy-qr');
    await knopf(dlg(p), 'Liste kopieren').tap(); await w(p);
    ok(/^1337b347/.test(await p.evaluate(() => navigator.clipboard.readText())), 'Handy: „Liste kopieren“ legt die Karte in die Zwischenablage');
    await dlg(p).getByText('Mit einem anderen Handy scannen').tap(); await w(p, 600);
    ok(await dlg(p).getByAltText(/QR-Code mit/).isVisible(), 'Handy: der Code bleibt für ein zweites Handy'); await foto(p, 'handy-qr-code');
    await ctx.close();
    const d = await neu();
    await zeige(d.p, 'karte', 'qr');
    ok(/Code unten scannen/.test(await text(dlg(d.p))), 'Computer: weiter mit Scannen');
    await knopf(dlg(d.p), 'Karte ist fertig').click(); await w(d.p);
    ok(await knopf(dlg(d.p), 'Sticker drucken').isVisible(), 'Computer: auch mit dem Handy eingerichtet geht es zum Sticker'); await foto(d.p, 'qr-fertig');
    await d.ctx.close();
  },
  // handy 8 und 9: Werkstatt und Einstellungen am Handy, „Firm-/ware“.
  'handy-werkstatt': async () => {
    const { ctx, p } = await neu({ handy: true, b: 360, h: 640, hash: '#/werkstatt' }); await w(p, 800);
    const aus = (t) => p.locator('.werkstatt .list-group-item').filter({ hasText: t }).first().evaluate((e) => e.disabled || e.classList.contains('disabled-row'));
    ok(await aus('Firmware aufspielen') && await aus('Box testen') && !(await aus('Lötplan')), 'Handy: was USB braucht, ist grau wie der Rest'); await foto(p, 'handy-werkstatt');
    await p.goto(`${server.url}bootstrap.html#/werkstatt/einstellen`); await w(p, 1500);
    const f = seite(p).locator('.row-item').filter({ has: p.locator('.umschalter') }).first().locator('.row-title');
    ok(await f.evaluate((e) => e.getClientRects().length === 1 && e.offsetHeight < 2 * parseFloat(getComputedStyle(e).fontSize)), 'Handy: „Firmware“ in einer Zeile'); await foto(p, 'handy-einstellen');
    await p.goto(`${server.url}bootstrap.html#/einstellungen`); await w(p, 1500);
    const t = await text(seite(p));
    ok(/Darstellung/.test(t) && !/Töne|Gleiche Lautstärke|Dateien auf der SD-Karte|auf diesem Gerät merken/.test(t), 'Handy: Einstellungen ohne das, was nur mit SD-Karte wirkt', t.slice(0, 500)); await foto(p, 'handy-einst');
    await p.goto(`${server.url}bootstrap.html#/werkstatt/viele`); await w(p, 1500); await foto(p, 'handy-viele');
    await seite(p).getByText('Karte mit freier Nummer …').tap(); await w(p, 600);
    ok(/Karte mit freier Nummer/.test(await text(dlg(p))), 'Handy: aus der leeren Liste geht es zur ersten Karte');
    await ctx.close();
  },
};

for (const [name, f] of Object.entries(FAELLE)) {
  if (wahl.length && !wahl.includes(name)) continue;
  console.log(`-- ${name}`);
  try { await f(); } catch (e) { ok(false, name, e.message.split('\n').slice(0, 3).join(' ')); }
}
await browser.close();
await server.close();
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exit(fehler ? 1 : 0);
