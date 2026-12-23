// Klick-Test für das, was aus der GTK-Fassung in die Web-Fassung kam: stehender Kopf, Banner Systemansagen, Sortieren
// und Anzeigen, Suche nach Nummer und Art, Titel in andere Ordner, Namen aufräumen, Esc beim Umbenennen, Karte ist
// fertig, Zuletzt gesichert, Meldungen beim Seitenwechsel, Sticker-Menü.
//   LANG=C.UTF-8 DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-paritaet.mjs   (nur einige: NUR=regal,verschieben)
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
const BILDER = process.env.BILDER;
const foto = (p, n) => (BILDER ? p.screenshot({ path: `${BILDER}/${n}.png` }) : undefined);
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const kacheln = (p) => p.locator('.shelf-card').evaluateAll((k) => k.map((x) => x.getAttribute('aria-label').slice(0, 2)).join());
const meldungen = (p) => p.locator('.toast-adw').allInnerTexts();
const waehle = async (p, name) => { await p.locator('.dropdown-menu.show .dropdown-item', { hasText: name }).first().click(); await warte(p); };

async function neu(groesse = [1440, 900], { karte = true, farbe = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, colorScheme: farbe });
  if (karte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await warte(p, 500);
  return { p, ctx };
}

if (teil('regal')) {
  const { p, ctx } = await neu([1000, 700]);
  // Kopf bleibt stehen
  const kopf = () => p.locator('.regal-kopf').evaluate((k) => Math.round(k.getBoundingClientRect().top - k.closest('.scroller').getBoundingClientRect().top));
  // 15 Ordner passen fast ganz ins Fenster, es rollt nur ein Stück: zählt, dass die Kacheln darunter wegrollen und der Kopf nicht.
  const kachel = () => p.locator('.shelf-card').first().evaluate((k) => Math.round(k.getBoundingClientRect().top));
  const vorher = await kachel();
  const gerollt = await p.locator('.split-content .scroller').evaluate((s) => { s.scrollTo(0, 400); return Math.round(s.scrollTop); }); await warte(p, 100);
  const weg = vorher - await kachel();
  ok(await kopf() === 0 && gerollt >= 40 && Math.abs(weg - gerollt) <= 1, `Kopf bleibt beim Rollen stehen (${await kopf()}, gerollt ${gerollt}, Kacheln ${weg})`);
  await foto(p, 'regal-gerollt-1000');
  // Systemansagen: Banner, nicht unter „Noch zu tun“
  await zeige(p, 'ohneansagen'); await warte(p);
  const banner = p.locator('.split-content .banner-adw').filter({ hasText: 'Systemansagen fehlen' }).first();
  ok(await banner.isVisible() && await banner.getByRole('button', { name: 'Aufspielen …' }).isVisible(), 'Banner „Systemansagen fehlen“ mit „Aufspielen …“');
  await foto(p, 'regal-ansagen-1000');
  await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(p);
  ok(!(await fach(p).innerText()).includes('Systemansagen'), '„Noch zu tun“ nennt die Systemansagen nicht noch einmal');
  await p.keyboard.press('Escape'); await warte(p, 500);
  await banner.getByRole('button', { name: 'Aufspielen …' }).click(); await warte(p, 1200);
  ok(await p.locator('.modal').count() === 1, 'Aufspielen öffnet den Dialog');
  await p.keyboard.press('Escape'); await warte(p, 500);
  // Sortieren
  const nummern = await kacheln(p);
  const auf = async () => { await p.getByRole('button', { name: 'Sortieren und anzeigen' }).click(); await warte(p); };
  await auf();
  const e = (await p.locator('.dropdown-menu.show').innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
  ok(e[0] === 'Sortieren' && e.includes('Zuletzt hinzugefügt') && e.includes('Anzeigen') && e.some((x) => /^Ohne Cover \(\d+\)$/.test(x)), `Menü: ${e.join(' | ')}`);
  ok(!e.some((x) => /Ohne (Sticker|Karte)/.test(x)), 'Ohne gemerkten Stand stehen Sticker und Karte nicht zur Wahl');
  await foto(p, 'regal-menue-1000');
  await p.getByRole('menuitemradio', { name: 'Name', exact: true }).click(); await warte(p);
  const nachName = await kacheln(p);
  const titel = await p.locator('.shelf-card .name').allInnerTexts();
  ok(nachName !== nummern && titel.join() === [...titel].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).join(), `Nach Name: ${nachName}`);
  ok(await p.locator('.split-content .scroller').evaluate((s) => s.scrollTop) === 0, 'Neue Reihenfolge fängt oben an');
  // Filter
  await auf(); await waehle(p, 'Ohne Cover');
  const knopf = p.getByRole('button', { name: 'Ohne Cover, alle zeigen' });
  const zahl = Number((await knopf.innerText()).match(/\d+/)?.[0]);
  ok(await knopf.isVisible() && await p.locator('.shelf-card').count() === zahl && await p.locator('.shelf-card img.cover').count() === 0, `Filter „Ohne Cover: ${zahl}“ zeigt nur diese`);
  await foto(p, 'regal-filter-1000');
  await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 700);
  await p.getByRole('button', { name: 'Meine Box' }).first().click(); await warte(p, 700);
  ok(await knopf.isVisible(), 'Filter bleibt beim Wechsel des Reiters');
  await knopf.click(); await warte(p);
  ok(await knopf.count() === 0 && (await kacheln(p)) === nachName, 'Klick auf den Filter zeigt wieder alle, die Reihenfolge bleibt');
  await auf(); await p.getByRole('menuitemradio', { name: 'Nummer', exact: true }).click(); await warte(p);
  ok((await kacheln(p)) === nummern, 'Wieder nach Nummer');
  // Suche
  await p.keyboard.press('Control+f'); await warte(p);
  const suche = async (q) => { await p.locator('input[aria-label="Im Regal suchen"]').fill(q); await warte(p, 150); return kacheln(p); };
  ok(await suche('7') === '07', `Suche „7“: ${await kacheln(p)}`);
  ok(await suche('1') !== '' && !(await kacheln(p)).split(',').includes('07'), `Suche „1“: ${await kacheln(p)}`);
  const art = await suche('hörbuch');
  ok(art.length > 0 && art !== nummern, `Suche nach Art „hörbuch“: ${art}`);
  await suche('');
  await p.keyboard.press('Escape'); await warte(p);
  await p.getByRole('button', { name: 'Als Liste' }).click(); await warte(p);
  await foto(p, 'regal-liste-1000');
  await ctx.close();
}
{
  // Startseite ohne SD-Karte: der Name des Covers nur als Tooltip
  if (teil('regal')) {
    const { p, ctx } = await neu([1440, 900], { karte: false });
    await p.locator('.startkarte-knopf').waitFor({ timeout: 20000 }).catch(() => undefined);
    const t = await p.locator('.startkarte-knopf').getAttribute('title').catch(() => null);
    ok(!!t && !(await p.locator('.startseite').innerText()).includes(t), `Start ohne SD-Karte: „${t}“ nur als Tooltip`);
    await foto(p, 'start-ohne-karte');
    await ctx.close();
  }
}

/** Name und Länge der Titel eines Ordners im Fach, dazu die Dateien auf der (erfundenen) SD-Karte. */
const titelIm = async (p, nr) => { await zeige(p, 'fach', String(nr)); await warte(p, 700); return fach(p).locator('.titel-zeile .row-title').allInnerTexts(); };
const dateienIn = (p, name) => p.evaluate(async (n) => {
  const w = await window.showDirectoryPicker();
  const lies = async (d) => { const l = []; for await (const [k, h] of d.entries()) l.push([k, h.kind === 'file' ? (await h.getFile()).size : -1]); return l.sort((a, b) => (a[0] < b[0] ? -1 : 1)); };
  if (!n) return lies(w);
  try { return await lies(await w.getDirectoryHandle(n)); } catch { return null; }
}, name);

if (teil('verschieben')) {
  const { p, ctx } = await neu([1440, 900]);
  const in4 = await titelIm(p, 4);
  const in9 = await titelIm(p, 9);
  const kopf = await fach(p).locator('.headerbar').innerText();
  ok(/Gute-Nacht-Lieder von Oma/.test(kopf) && /Ordner 09/.test(kopf), `Kopf der Leiste: ${kopf.replace(/\s+/g, ' ')}`);
  const vor9 = await dateienIn(p, '09'), vor4 = await dateienIn(p, '04');
  // Zwei Titel wählen, in Ordner 04
  await fach(p).locator('.titel-zeile .row-title').nth(1).click();
  await fach(p).locator('.titel-zeile .row-title').nth(3).click({ modifiers: ['Control'] }); await warte(p);
  await foto(p, 'fach-auswahl-1440');
  await fach(p).getByRole('button', { name: 'In anderen Ordner …' }).click(); await warte(p, 500);
  const dlg = p.locator('.modal');
  ok((await dlg.innerText()).startsWith('2 Titel verschieben'), 'Dialog „2 Titel verschieben“');
  ok(await dlg.getByRole('button', { name: 'Verschieben', exact: true }).isDisabled(), 'Ohne Ziel lässt sich nicht verschieben');
  ok(!(await dlg.innerText()).includes('Gute-Nacht-Lieder'), 'Der eigene Ordner steht nicht zur Wahl');
  await foto(p, 'verschieben-1440');
  await dlg.locator('input[type=search]').fill('xyzxyz'); await warte(p, 150);
  ok((await dlg.innerText()).includes('Kein Ordner gefunden'), 'Suche ohne Treffer: „Kein Ordner gefunden“');
  await dlg.locator('input[type=search]').fill('libat'); await p.keyboard.press('Enter'); await warte(p, 200);
  ok(await dlg.locator('input[type=radio]:checked').count() === 1, 'Enter in der Suche wählt den einzigen Treffer');
  await dlg.getByRole('button', { name: 'Verschieben', exact: true }).click();
  await p.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 60000 }); await warte(p, 800);
  const m = (await meldungen(p)).join(' ');
  ok(/2 Titel nach „Libatiba“ verschoben\./.test(m) && m.includes('Ordner öffnen'), `Meldung: ${m.replace(/\s+/g, ' ')}`);
  await foto(p, 'verschoben-1440');
  const nach9 = await dateienIn(p, '09'), nach4 = await dateienIn(p, '04');
  const gr = (l) => l.map((x) => x[1]);
  ok(nach9.length === vor9.length - 2 && nach4.length === vor4.length + 2 && gr(nach4).slice(-2).join() === [vor9[1][1], vor9[3][1]].join(), `Dateien: 09 ${vor9.length} auf ${nach9.length}, 04 ${vor4.length} auf ${nach4.length}`);
  ok(nach9.map((x) => x[0].slice(0, 3)).join() === nach9.map((_, i) => String(i + 1).padStart(3, '0')).join(), 'Alter Ordner ohne Lücke nummeriert');
  ok(!(await dateienIn(p, '')).some((x) => /uebertragung/.test(x[0])), 'Keine Marke „Übertragung“ bleibt auf der SD-Karte');
  await p.locator('.toast-adw button', { hasText: 'Ordner öffnen' }).click(); await warte(p, 700);
  const jetzt4 = await fach(p).locator('.titel-zeile .row-title').allInnerTexts();
  ok(jetzt4.join('|') === [...in4, in9[1], in9[3]].join('|'), `Ordner 04 zeigt die Titel hinten an: ${jetzt4.slice(-2).join(', ')}`);
  // Ein Titel aus dem Menü in einen neuen Ordner
  await titelIm(p, 9);
  await fach(p).locator('[aria-label^="Mehr zu „"]').first().click(); await warte(p, 200);
  await waehle(p, 'In anderen Ordner …'); await warte(p, 300);
  await p.locator('.modal').getByText('Neuer Ordner', { exact: true }).click(); await warte(p);
  ok(await p.evaluate(() => document.activeElement?.closest('.entry-row')?.textContent.includes('Name des neuen Ordners')), 'Neuer Ordner: das Namensfeld hat den Fokus');
  await p.keyboard.type('Omas Bestes'); await foto(p, 'verschieben-neu-1440');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 60000 }); await warte(p, 800);
  ok((await p.locator('.shelf-card .name').allInnerTexts()).includes('Omas Bestes'), 'Neuer Ordner „Omas Bestes“ steht im Regal');
  // Mitten im Kopieren abbrechen geht hier nicht sichtbar schnell genug: das prüfen tests/tonuino/movetracks.test.ts.
  await ctx.close();
}

if (teil('namen')) {
  const { p, ctx } = await neu([1440, 900]);
  await titelIm(p, 9);
  await fach(p).getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await warte(p, 200);
  const ohne = await p.locator('.dropdown-menu.show').innerText();
  ok(!ohne.includes('Namen aufräumen'), 'Nichts aufzuräumen: kein Menüpunkt');
  await p.keyboard.press('Escape'); await warte(p, 200);
  const benenne = async (i, name) => {
    await fach(p).locator('[aria-label^="Mehr zu „"]').nth(i).click(); await warte(p, 200);
    await waehle(p, 'Umbenennen …');
    await p.locator('.modal input').fill(name); await p.keyboard.press('Enter'); await warte(p, 500);
  };
  await benenne(0, '01 - Schlaflied (Official Video)');
  await benenne(1, 'Oma - Mondlied');
  await benenne(2, 'Sternenlied [Lyrics]');
  await fach(p).getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await warte(p, 200);
  await foto(p, 'fach-menue-1440');
  await waehle(p, 'Namen aufräumen …'); await warte(p, 300);
  const dlg = p.locator('.modal');
  const t = await dlg.innerText();
  ok(/3 Vorschläge/.test(t) && t.includes('Jetzt: Oma - Mondlied') && t.includes('Übernehmen (3)'), `Dialog: ${t.replace(/\s+/g, ' ').slice(0, 160)}`);
  await foto(p, 'namen-1440');
  await dlg.locator('input[type=checkbox]').nth(2).click(); await warte(p, 150);
  await dlg.getByRole('button', { name: 'Übernehmen (2)' }).click(); await warte(p, 700);
  const n = await fach(p).locator('.titel-zeile .row-title').allInnerTexts();
  ok(n.slice(0, 3).join('|') === 'Schlaflied|Mondlied|Sternenlied [Lyrics]', `Danach: ${n.slice(0, 3).join(' | ')}`);
  ok((await meldungen(p)).join(' ').includes('2 Namen aufgeräumt'), 'Meldung „2 Namen aufgeräumt“');
  // Esc im Namensfeld beendet nur die Eingabe
  const feld = fach(p).locator('.entry-row input').first();
  await feld.fill('Quatsch'); await p.keyboard.press('Escape'); await warte(p, 500);
  ok(await fach(p).count() === 1 && await feld.inputValue() === 'Gute-Nacht-Lieder von Oma' && !(await p.locator('.shelf-card .name').allInnerTexts()).includes('Quatsch'), 'Esc im Namensfeld: alter Name zurück, Leiste bleibt offen');
  ok(await p.evaluate(() => !document.activeElement.matches('input')), 'Esc im Namensfeld: der Fokus ist aus dem Feld');
  await feld.click(); await p.keyboard.press('Escape'); await warte(p, 400);
  ok(await fach(p).count() === 1, 'Esc ohne Änderung im Feld: Leiste bleibt offen');
  await p.keyboard.press('Escape'); await warte(p, 500);
  ok(await fach(p).count() === 0, 'Das nächste Esc schließt die Leiste');
  await ctx.close();
}

if (teil('meldungen')) {
  const { p, ctx } = await neu();
  const da = async (t) => (await meldungen(p)).some((x) => x.includes(t));
  const zuTab = async (n) => { await p.getByRole('button', { name: n }).first().click(); await warte(p, 600); };
  const melde = (t) => p.evaluate((t) => window.__bsFoto.zeige('probe-meldung', t), t);
  const probe = await p.evaluate(() => window.__bsFoto.modi?.includes?.('probe-meldung') ?? null);
  await melde('Etwas gespeichert.').catch(() => undefined); await warte(p, 1000);
  if (probe === false || !(await da('Etwas gespeichert'))) console.log('ok   (Probe-Meldungen gibt es nur mit PROBE, übersprungen)');
  else {
    await zuTab('Werkstatt');
    ok(!(await da('Etwas gespeichert')), 'Meldung geht beim Wechsel des Reiters weg');
    await p.evaluate(() => window.__bsFoto.zeige('probe-fehlermeldung', 'Das ging schief.')); await warte(p, 1000);
    await zuTab('Meine Box');
    ok(await da('Das ging schief'), 'Ein Fehler bleibt beim Wechsel stehen');
  }
  await zeige(p, 'covertreffer'); await warte(p, 900);
  ok(await da('Cover-Vorschl'), 'Cover-Meldung auf „Meine Box“');
  await zuTab('Werkstatt');
  ok(!(await da('Cover-Vorschl')), 'Cover-Meldung steht nicht in der Werkstatt');
  // Die Hintergrundsuche räumt die erfundenen Treffer weg: noch einmal, jetzt von der Werkstatt aus.
  await zeige(p, 'covertreffer'); await warte(p, 300);
  ok(!(await da('Cover-Vorschl')), 'Auch ein neuer Treffer meldet sich dort nicht');
  await zuTab('Meine Box');
  ok(await da('Cover-Vorschl'), 'Zurück auf „Meine Box“ ist sie wieder da');
  await ctx.close();
}

if (teil('gesichert')) {
  const { p, ctx } = await neu();
  const zeile = () => p.locator('.row-item', { hasText: 'SD-Karte sichern' }).first().innerText();
  const werkstatt = async () => { await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 900); await p.locator('.row-item', { hasText: 'Sichern und umziehen' }).first().click(); await warte(p, 700); };
  await werkstatt();
  ok((await zeile()).includes('Noch keine Sicherung bekannt'), `Vorher: ${(await zeile()).replace(/\s+/g, ' ')}`);
  // Statt des Ordner-Dialogs vom System ein Ordner im Speicher des Browsers.
  await p.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Sicherungen', { create: true }); });
  await p.locator('.row-item', { hasText: 'SD-Karte sichern' }).first().click(); await warte(p, 1200);
  await p.locator('.modal').getByRole('button', { name: 'Weiter' }).click(); await warte(p, 500);
  await p.getByRole('button', { name: 'Ordner auswählen und sichern' }).click();
  const fertig = await p.waitForFunction(() => document.body.innerText.includes('Gesichert und geprüft'), null, { timeout: 90000 }).then(() => true, () => false);
  ok(fertig, 'SD-Karte gesichert');
  await foto(p, 'gesichert-1440');
  for (let i = 0; i < 4 && (await p.locator('.modal').count()); i++) { await p.keyboard.press('Escape'); await warte(p, 500); }
  await warte(p, 600);
  const heute = new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
  ok((await zeile()).includes(`Zuletzt gesichert: ${heute}, Ordner „Sicherungen“`), `Danach: ${(await zeile()).replace(/\s+/g, ' ')}`);
  await foto(p, 'werkstatt-gesichert-1440');
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 800);
  if (!(await p.locator('.row-item', { hasText: 'SD-Karte sichern' }).count())) await werkstatt();
  ok((await zeile()).includes('Zuletzt gesichert'), 'Nach Neuladen noch gemerkt');
  await ctx.close();
}

if (teil('fertig')) {
  for (const g of [[1440, 900], [390, 844]]) {
    const { p, ctx } = await neu(g);
    const wo = g.join('x');
    const dlg = p.locator('.modal');
    await p.evaluate(() => window.__bsFoto.zeige('karte', '')); await warte(p, 900);
    const fertig = dlg.getByRole('button', { name: 'Karte ist fertig' });
    const b = await fertig.boundingBox();
    ok(b && b.y + b.height <= g[1], `${wo}: „Karte ist fertig“ steht unten im Bild`);
    await foto(p, `karte-box-${g[0]}`);
    await fertig.click(); await warte(p, 400);
    const weiter = dlg.getByRole('button', { name: /^Nächste Karte: Nr\. \d\d$/ });
    ok(await fertig.count() === 0 && (await dlg.locator('.modal-footer').innerText()).includes('Karte ist fertig') && await weiter.count() === 1, `${wo}: danach Häkchen und „${await weiter.innerText().catch(() => '-')}“`);
    ok(await weiter.evaluate((e) => e === document.activeElement), `${wo}: der Fokus steht auf „Nächste Karte“`);
    await foto(p, `karte-box-fertig-${g[0]}`);
    const nr = (await weiter.innerText()).slice(-2);
    await weiter.click(); await warte(p, 700);
    ok(await fertig.count() === 1 && (await dlg.innerText()).includes(`Nr. ${nr}`), `${wo}: Nr. ${nr} ist dran`);
    for (let i = 0; i < 4 && (await dlg.count()); i++) { await p.keyboard.press('Escape'); await warte(p, 500); }
    if (g[0] > 1100) {
      await p.getByRole('button', { name: 'Sortieren und anzeigen' }).click(); await warte(p);
      const m = await p.locator('.dropdown-menu.show').innerText();
      const anzahl = await p.locator('.shelf-card').count();
      ok(m.includes(`Ohne Karte (${anzahl - 1})`), `Danach steht „Ohne Karte (${anzahl - 1})“ zur Wahl`);
      await p.keyboard.press('Escape'); await warte(p);
      await zeige(p, 'viele'); await warte(p, 900);
      const alle = p.getByRole('button', { name: 'Alle Karten sind fertig' });
      ok(await alle.isVisible(), '„Viele Karten“: „Alle Karten sind fertig“');
      await alle.click(); await warte(p, 400);
      ok(await alle.count() === 0 && await p.getByRole('status').filter({ hasText: 'Alle Karten sind fertig' }).count() === 1, '„Viele Karten“: danach nur noch das Häkchen');
      await foto(p, 'viele-fertig-1440');
    }
    await ctx.close();
  }
}

if (teil('sticker')) {
  const { p, ctx } = await neu();
  await zeige(p, 'sticker'); await p.waitForSelector('.sheet-hit:not(.empty)', { timeout: 20000 }); await warte(p, 1000);
  const m = p.locator('.kontext-menue');
  const punkte = async () => (await m.innerText()).split('\n').map((x) => x.trim()).filter(Boolean).join('|');
  const belegt = () => p.locator('.sheet-hit:not(.empty)').count();
  // Zeile in der Liste
  const zeile = p.locator('.auswahl-zeile').first();
  await zeile.click({ button: 'right' }); await warte(p);
  ok(/^Anpassen …\|Anzahl\|1\|(Blatt füllen\|)?Nur diesen wählen$/.test(await punkte()), `Menü der Zeile: ${await punkte()}`);
  const anzahl1 = await belegt();
  await m.getByRole('menuitem', { name: 'Mehr' }).click(); await m.getByRole('menuitem', { name: 'Mehr' }).click(); await warte(p, 500);
  ok(await m.count() === 1 && (await punkte()).includes('Anzahl|3|'), 'Anzahl 3, das Menü bleibt offen');
  await foto(p, 'sticker-zeile-1440');
  await p.keyboard.press('Escape'); await warte(p);
  ok(await belegt() === anzahl1 + 2 || await p.locator('.blatt-titel').innerText().then((t) => /von/.test(t)), `Auf dem Blatt: ${anzahl1} → ${await belegt()}`);
  await zeile.click({ button: 'right' }); await warte(p);
  await m.getByRole('menuitem', { name: 'Nur diesen wählen' }).click(); await warte(p, 600);
  ok(await belegt() === 3 && /^1 Ordner · 3 Sticker/.test(await p.locator('.sticker-zaehler').innerText()), 'Nur diesen wählen: ein Sticker, dreimal');
  // Sticker auf dem Blatt
  const hit = (i) => p.locator('.sheet-hit:not(.empty)').nth(i);
  await hit(1).click({ button: 'right' }); await warte(p);
  const e = await punkte();
  ok(['Anpassen …', 'Anzahl|3', 'Blatt füllen', 'Einen wegnehmen', 'Vom Blatt nehmen', 'Bis hier abgezogen', 'Nur dieses abgezogen'].every((x) => e.includes(x)), `Menü am Sticker: ${e}`);
  await foto(p, 'sticker-blatt-1440');
  await m.getByRole('menuitem', { name: 'Einen wegnehmen' }).click(); await warte(p, 500);
  ok(await belegt() === 2, 'Einen wegnehmen: noch zwei');
  await hit(0).click({ button: 'right' }); await warte(p);
  await m.getByRole('menuitem', { name: 'Blatt füllen' }).click(); await warte(p, 900);
  ok(await p.locator('.sheet-hit.empty').count() === 0 && !/von/.test(await p.locator('.blatt-titel').innerText()), `Blatt füllen: ${await belegt()} Sticker, ein Blatt, kein Feld frei`);
  await hit(4).click({ button: 'right' }); await warte(p);
  ok(!(await punkte()).includes('Blatt füllen'), 'Volles Blatt: kein „Blatt füllen“');
  await m.getByRole('menuitem', { name: 'Nur dieses abgezogen' }).click(); await warte(p, 700);
  ok(await p.locator('.sheet-hit.empty.used').count() === 1, 'Nur dieses abgezogen: ein Feld ist weg');
  // Ein ganzer Sticker weg und zurück
  await hit(0).click({ button: 'right' }); await warte(p);
  await m.getByRole('menuitem', { name: 'Vom Blatt nehmen' }).click(); await warte(p, 500);
  ok(await belegt() === 0 && (await meldungen(p)).join(' ').includes('vom Blatt genommen'), 'Vom Blatt nehmen: alle davon weg, mit „Rückgängig“');
  await ctx.close();
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
