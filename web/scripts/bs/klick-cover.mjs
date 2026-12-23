// Cover suchen, wählen, speichern (Audit-Schleife 1b, Cover): der eine Dialog „Cover auswählen“ für Fach und
// „Sticker anpassen“, „Fehlende Cover“, Meldungen bei offenem Dialog, der erste Klick nach dem Start. Dienste und Bilder sind erfunden (cover-dienste.mjs).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-cover.mjs
import { start, aufKarte, fachEintrag, dialogOben, dialogeZu, setzeDatei, png, groesse } from './cover-dienste.mjs';

let fehler = 0;
const fehl = (w) => { fehler++; console.log(`FEHL ${w}`); };
const ok = (w) => console.log(`ok   ${w}`);
const pruefe = (bed, w) => (bed ? ok(w) : fehl(w));
const nr2 = (n) => String(n).padStart(2, '0');

/** Wartet, bis `f` true liefert (höchstens `ms`). */
async function bis(p, f, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await f()) return true; await p.waitForTimeout(150); }
  return false;
}
/** Die Cover-Suche im Hintergrund ist fertig (Zeile „Suche Cover …“ weg). */
async function ruhe(p) {
  await p.waitForTimeout(2500);
  await bis(p, async () => !(await p.getByText(/Suche Cover …/).count()), 90000);
  await p.waitForTimeout(500);
}
const meldungen = async (p) => (await p.locator('.toast-adw').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

async function coverDialogAuf(p, nr) {
  await dialogeZu(p);
  await p.evaluate((n) => window.__bsFoto.zeige('fach', String(n)), nr);
  await p.waitForTimeout(500);
  await p.locator('button.fach-cover').first().click();
  const d = dialogOben(p);
  await d.waitFor();
  await p.waitForTimeout(300);
  return d;
}
async function suche(p, d, text, mindestens = 1) {
  await d.locator('input[type=search]').fill(text);
  await d.locator('input[type=search]').press('Enter');
  return bis(p, async () => (await d.locator('.cover-treffer button').count()) >= mindestens, 10000);
}
const quelleDa = (p, d) => bis(p, async () => (await d.getByText(/^Quelle:/).count()) > 0, 9000);
const uebernehmen = (d) => d.getByRole('button', { name: 'Übernehmen' });

// ====================================================================== mit der erfundenen Karte
{
  const { p, fehler: seite, zu } = await start();
  await ruhe(p);
  let k = await aufKarte(p);
  // Ein Fach mit Name und Interpret, auf dem die Teile arbeiten.
  const nr = Number(Object.entries(k.kat.folders).find(([, e]) => e.title && e.artist)?.[0] ?? 1);
  console.log(`Fach ${nr2(nr)}: ${fachEintrag(k.kat, nr).title} / ${fachEintrag(k.kat, nr).artist}`);

  // --- C2, C12, GTK4: ein langsamer Treffer nach einem fertigen
  let d = await coverDialogAuf(p, nr);
  await suche(p, d, 'Langsam Probe', 3);
  const knoepfe = d.locator('.cover-treffer button');
  await knoepfe.nth(1).click();
  await quelleDa(p, d);
  await knoepfe.nth(0).click();
  await p.waitForTimeout(250);
  pruefe(await uebernehmen(d).isDisabled(), 'C2: „Übernehmen“ gesperrt, solange der neue Treffer lädt');
  pruefe((await knoepfe.nth(0).getAttribute('aria-pressed')) === 'true' && /\bactive\b/.test(await knoepfe.nth(0).getAttribute('class')), 'C12: der angeklickte Treffer ist markiert');
  pruefe((await knoepfe.nth(1).getAttribute('aria-pressed')) !== 'true', 'C12: der vorige Treffer ist es nicht mehr');
  await quelleDa(p, d);
  await bis(p, async () => !(await uebernehmen(d).isDisabled()), 6000);
  await uebernehmen(d).click();
  await bis(p, async () => !(await p.locator('.modal.d-block').count()), 5000);
  k = await aufKarte(p);
  let datei = fachEintrag(k.kat, nr)?.cover;
  pruefe(k.cover[datei] === '600x600', `C2/GTK4: gespeichert ist der zuletzt angeklickte Treffer (${k.cover[datei]})`);

  // --- C3: Name und Interpret übernehmen
  const interpretVorher = fachEintrag(k.kat, nr).artist;
  d = await coverDialogAuf(p, nr);
  await suche(p, d, 'Konzert', 3);
  await d.locator('.cover-treffer button').nth(2).click();
  await quelleDa(p, d);
  const schalter = d.getByRole('switch');
  if (!(await schalter.count())) fehl('C3: keine Zeile „Name und Interpret übernehmen“');
  else {
    if (!(await schalter.isChecked())) await schalter.check({ force: true });
    await uebernehmen(d).click();
    await bis(p, async () => !(await p.locator('.modal.d-block').count()), 5000);
    k = await aufKarte(p);
    pruefe(fachEintrag(k.kat, nr).artist === interpretVorher, `C3: Treffer ohne Interpret lässt den Interpreten stehen (${fachEintrag(k.kat, nr).artist})`);
    pruefe((await meldungen(p)).some((t) => t.startsWith('Cover, Name und Interpret gespeichert')), 'C3: Meldung „Cover, Name und Interpret gespeichert“');
    d = await coverDialogAuf(p, nr);
    await suche(p, d, 'Konzert', 3);
    await d.locator('.cover-treffer button').nth(1).click();
    await quelleDa(p, d);
    if (!(await d.getByRole('switch').isChecked())) await d.getByRole('switch').check({ force: true });
    await uebernehmen(d).click();
    await bis(p, async () => !(await p.locator('.modal.d-block').count()), 5000);
    k = await aufKarte(p);
    pruefe(fachEintrag(k.kat, nr).title === 'Konzert' && fachEintrag(k.kat, nr).artist === 'Testinterpret B', `C3: „ - Single“ fällt weg (${fachEintrag(k.kat, nr).title} / ${fachEintrag(k.kat, nr).artist})`);
  }

  // --- CG3, C17: viele Treffer, Vorschau bleibt zu sehen, nichts springt, feste Höhe
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h });
    d = await coverDialogAuf(p, nr);
    await suche(p, d, 'viele Probe', 20);
    const letzter = d.locator('.cover-treffer button').nth(19);
    await letzter.scrollIntoViewIfNeeded();
    const vorher = (await letzter.boundingBox()).y;
    await letzter.click();
    await quelleDa(p, d);
    await p.waitForTimeout(300);
    const nachher = (await letzter.boundingBox()).y;
    const vb = await d.locator('.cover-vorschau .bild').boundingBox();
    const body = await d.locator('.modal-body').boundingBox();
    pruefe(vb && vb.y >= body.y - 1 && vb.y + vb.height <= body.y + body.height + 1, `CG3 ${w}: Vorschau nach der Wahl zu sehen (y ${Math.round(vb?.y)}, Inhalt ${Math.round(body.y)}–${Math.round(body.y + body.height)})`);
    pruefe(Math.abs(nachher - vorher) < 2, `CG3 ${w}: Treffer springt nicht (${Math.round(vorher)} → ${Math.round(nachher)})`);
    const hoch1 = (await d.boundingBox()).height;
    if (w > 640) await d.getByRole('button', { name: /Eigenes Bild/ }).click();
    else await d.getByLabel('Woher das Bild kommt').selectOption({ label: 'Eigenes Bild' });
    await p.waitForTimeout(300);
    const hoch2 = (await d.boundingBox()).height;
    pruefe(Math.abs(hoch1 - hoch2) < 2, `C17 ${w}: Dialog bleibt gleich hoch (${Math.round(hoch1)} / ${Math.round(hoch2)})`);
    await dialogeZu(p);
  }
  await p.setViewportSize({ width: 1366, height: 768 });

  // --- CG4: langsamer Treffer, danach ein eigenes Bild: das eigene gilt
  d = await coverDialogAuf(p, nr);
  await suche(p, d, 'Langsam Probe', 3);
  await d.locator('.cover-treffer button').nth(0).click();
  await p.waitForTimeout(200);
  await d.getByRole('button', { name: /Eigenes Bild/ }).click();
  await setzeDatei(p, 'eigen.png', png(300, 300, [10, 200, 200]));
  await d.getByRole('button', { name: 'Bild auswählen …' }).click();
  await p.waitForTimeout(5000);
  pruefe(await d.getByText('Quelle: Datei').count(), 'CG4: nach 5 s steht noch „Quelle: Datei“');
  await uebernehmen(d).click();
  await bis(p, async () => !(await p.locator('.modal.d-block').count()), 5000);
  k = await aufKarte(p);
  datei = fachEintrag(k.kat, nr)?.cover;
  pruefe(k.cover[datei] === '300x300', `CG4: gespeichert ist das eigene Bild (${k.cover[datei]})`);
  await p.evaluate(() => { window.__eigen = undefined; });

  // --- C4: Piktogramm im selben Dialog
  d = await coverDialogAuf(p, nr);
  const arten = await d.getByLabel('Was für ein Cover?').locator('option').allTextContents();
  pruefe(arten.includes('Piktogramm'), `C4: Arten ${arten.join(', ')}`);
  if (arten.includes('Piktogramm')) {
    await d.getByLabel('Was für ein Cover?').selectOption({ label: 'Piktogramm' });
    await d.locator('input[type=search]').fill('Katze');
    await d.locator('input[type=search]').press('Enter');
    await bis(p, async () => (await d.locator('.cover-treffer button').count()) > 0, 8000);
    await d.locator('.cover-treffer button').first().click();
    await bis(p, async () => (await d.getByText('Quelle: ARASAAC').count()) > 0, 10000);
    await uebernehmen(d).click();
    await bis(p, async () => !(await p.locator('.modal.d-block').count()), 5000);
    k = await aufKarte(p);
    datei = fachEintrag(k.kat, nr)?.cover;
    pruefe(k.cover[datei] === '1200x750', `C4: Piktogramm als Cover gespeichert (${k.cover[datei]})`);
  }

  // --- C7, K3, S11: eine Meldung bei offenem Dialog liegt nicht über seinem Kopf und nicht über seinem Fuß
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h });
    d = await coverDialogAuf(p, nr);
    await p.evaluate(() => window.__bsFoto.zeige('probe-meldung', 'Probe für die Lage'));
    await p.waitForTimeout(400);
    const t = await p.locator('.toast-adw', { hasText: 'Probe für die Lage' }).boundingBox();
    const kopf = await d.locator('.modal-header').boundingBox();
    const fuss = await d.locator('.modal-footer').boundingBox();
    const ueber = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    pruefe(t && !ueber(t, kopf), `C7 ${w}: Meldung nicht über dem Kopf des Dialogs (Meldung y ${Math.round(t?.y)}, Kopf ${Math.round(kopf.y)}–${Math.round(kopf.y + kopf.height)})`);
    pruefe(t && !ueber(t, fuss), `C7 ${w}: Meldung nicht über dem Fuß des Dialogs`);
    await p.locator('.toast-adw', { hasText: 'Probe für die Lage' }).getByRole('button', { name: 'Schließen' }).click();
    await dialogeZu(p);
  }
  await p.setViewportSize({ width: 1366, height: 768 });

  // --- CG5, C6: „Cover-Vorschläge“ nicht bei offenem Dialog; „Ansehen“ sucht gleich
  // Erst ein Fach ohne Cover (die Suche im Hintergrund hat sonst allen eins gegeben), dann Treffer „finden“ lassen.
  d = await coverDialogAuf(p, nr);
  await d.getByRole('button', { name: 'Cover entfernen' }).click();
  await p.waitForTimeout(800);
  d = await coverDialogAuf(p, nr);
  await p.evaluate(() => window.__bsFoto.zeige('covertreffer', ''));
  await p.waitForTimeout(600);
  pruefe(!(await meldungen(p)).some((m) => /Cover-Vorschl/.test(m)), 'CG5: keine Meldung „Cover-Vorschläge“ bei offenem Dialog');
  await dialogeZu(p);
  const da = await bis(p, async () => (await meldungen(p)).some((m) => /Cover-Vorschl/.test(m)), 3000);
  pruefe(da, 'CG5: nach dem Schließen kommt die Meldung');
  if (da) {
    await p.locator('.toast-adw', { hasText: 'Cover-Vorschl' }).getByRole('button', { name: 'Ansehen' }).click();
    const fc = dialogOben(p);
    await fc.waitFor();
    await p.waitForTimeout(400);
    pruefe((await fc.getAttribute('aria-label')) === 'Fehlende Cover', 'C6: „Ansehen“ öffnet „Fehlende Cover“');
    pruefe(!(await fc.getByRole('button', { name: 'Suche starten' }).count()), 'C6: ohne „Suche starten“, die Suche läuft gleich');
    await bis(p, async () => (await fc.getByRole('button', { name: /Ausgewählte übernehmen/ }).count()) > 0, 30000);
    await dialogeZu(p);
  }

  // --- C5: „Sticker anpassen“ → Bild wählen: derselbe Dialog wie im Fach
  await p.evaluate(() => window.__bsFoto.zeige('fach', '9'));
  await p.waitForTimeout(400);
  await p.locator('.fach-knoepfe').getByRole('button', { name: 'Sticker drucken' }).click();
  await p.waitForSelector('.sheet-hit:not(.empty)', { timeout: 20000 });
  await p.waitForTimeout(1200);
  await p.locator('.sheet-hit:not(.empty)').first().click();
  d = dialogOben(p);
  await d.waitFor();
  await p.waitForTimeout(600);
  const bildKnopf = d.getByRole('button', { name: /Bild wählen|Anderes Bild|Cover suchen/ });
  if (!(await bildKnopf.count())) fehl('C5: kein Knopf „Bild wählen“ in „Sticker anpassen“');
  else {
    await bildKnopf.click();
    await p.waitForTimeout(600);
    d = dialogOben(p);
    pruefe((await d.getAttribute('aria-label')) === 'Cover auswählen', `C5: derselbe Dialog wie im Fach (${await d.getAttribute('aria-label')})`);
    // Kassetten-Cover gibt es nicht mehr (GTK 0.4.45, Frank 14.11.: „bringt nie was Ordentliches“).
    const arten = await d.getByLabel('Was für ein Cover?').evaluate((s) => [...s.options].map((o) => o.textContent).join('|')).catch(() => '');
    pruefe(arten === 'CD-Cover|Piktogramm', `C5: Arten „${arten}“, ohne Kassetten-Cover`);
  }
  await dialogeZu(p);

  // --- C9: eine kaputte Datei bei „Eigene Bilder …“ wird kein Sticker ohne Bild
  const vorherHits = await p.locator('.sheet-hit:not(.empty)').count();
  await setzeDatei(p, 'kaputt.jpg', Buffer.from('kein Bild, nur Text'), 'image/jpeg');
  await p.evaluate(() => window.__bsFoto.zeige('stickermehr', ''));
  await p.waitForTimeout(600);
  await p.locator('.dropdown-item', { hasText: 'Eigene Bilder …' }).first().click({ timeout: 5000 }).catch(() => fehl('C9: „Eigene Bilder …“ nicht gefunden'));
  await p.waitForTimeout(1200);
  pruefe((await p.locator('.sheet-hit:not(.empty)').count()) === vorherHits, 'C9: kein neuer Sticker aus der kaputten Datei');
  pruefe((await meldungen(p)).some((m) => /lässt sich nicht öffnen/.test(m)), `C9: Meldung „lässt sich nicht öffnen“ (${(await meldungen(p)).join(' | ')})`);

  if (seite.length) fehl(seite.join(' | '));
  await zu();
}

// ====================================================================== K15: der erste Klick gleich nach dem Start
{
  const { p, zu } = await start({ sofort: true });
  await p.locator('.shelf-card').first().click();
  pruefe(await bis(p, async () => (await p.locator('.fach-knoepfe').count()) > 0, 1500), 'K15: der erste Klick auf ein Fach gleich nach dem Start öffnet es');
  await zu();
}

// ====================================================================== CG2: SD-Karte ohne Katalog
{
  const ohneKatalog = async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('tonuino-bench', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').delete('card/tonuino-studio.json'); tx.objectStore('files').delete('card/tonuino-studio-covers.zip'); tx.oncomplete = res; });
    const idx = await new Promise((res) => { const q = db.transaction('meta').objectStore('meta').get('index'); q.onsuccess = () => res(q.result); });
    idx.card = idx.card.filter((x) => x.path !== 'tonuino-studio.json' && x.path !== 'tonuino-studio-covers.zip');
    await new Promise((res) => { const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(idx, 'index'); tx.oncomplete = res; });
  };
  const { p, fehler: seite, zu } = await start({ vorher: ohneKatalog });
  await p.waitForTimeout(1500);
  await p.locator('[aria-label="Mehr zur Box"]').click();
  await p.waitForTimeout(300);
  await p.locator('.dropdown-item', { hasText: 'Fehlende Cover suchen' }).click();
  await p.waitForTimeout(1000);
  const d = dialogOben(p);
  const offen = (await d.count()) && (await d.getAttribute('aria-label')) === 'Fehlende Cover';
  pruefe(offen, `CG2: „Fehlende Cover“ geht auf (Meldungen: ${(await meldungen(p)).join(' | ')})`);
  if (offen) {
    await setzeDatei(p, 'eigen.png', png(320, 320, [90, 30, 160]));
    await d.getByRole('button', { name: /Eigenes Bild/ }).first().click();
    await p.waitForTimeout(800);
    await bis(p, async () => !(await d.getByRole('button', { name: /Ausgewählte übernehmen/ }).isDisabled()), 5000);
    // Die ganze Zeile hakt an und ab, nicht nur das Kästchen (22.12.).
    const haken = d.locator('.row-item input[type=checkbox]').first(), name = d.locator('.row-item .row-title').first();
    await name.click(); await p.waitForTimeout(500);
    const ab = await haken.isChecked();
    await name.click(); await p.waitForTimeout(500);
    pruefe(!ab && await haken.isChecked(), '„Fehlende Cover“: Klick auf den Namen hakt ab und wieder an');
    await d.getByRole('button', { name: /Ausgewählte übernehmen/ }).click();
    await bis(p, async () => !(await p.locator('.modal.d-block').count()), 8000);
    const k = await aufKarte(p);
    const mit = Object.entries(k.kat?.folders ?? {}).filter(([, e]) => e.cover && k.cover[e.cover] === '320x320');
    pruefe(mit.length === 1, `CG2: das Cover steht danach im Katalog (${mit.map(([n]) => n).join(', ') || 'keins'})`);
  }
  if (seite.length) fehl(seite.join(' | '));
  await zu();
}

console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
