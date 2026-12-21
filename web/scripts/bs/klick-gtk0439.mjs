// Klick-Test für GTK 0.4.39 bis 0.4.41 im Web (Frank 14.11.): Doppelklick spielt, „Infos neu suchen …“,
// Drucker einrichten merkt die Eingabe, „Wird vorbereitet …“ beim Drucken.
//   LANG=C.UTF-8 DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-gtk0439.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

async function neu(groesse = [1366, 768]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, hasTouch: groesse[0] < 500 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  return { p, ctx };
}
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const kachel = (p, nr) => p.locator(`.shelf-card[aria-label^="${nr} "]`).first();
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const titelNamen = (p) => fach(p).locator('.titel-zeile .row-title').allInnerTexts();

{
  const { p, ctx } = await neu([1440, 1000]);
  // Doppelklick auf eine Titelzeile spielt
  await kachel(p, '01').click(); await warte(p, 600);
  const zeile = fach(p).locator('.titel-zeile').nth(1);
  await zeile.locator('.row-title').dblclick(); await warte(p, 500);
  ok(await zeile.evaluate((e) => e.classList.contains('spielt')), 'Doppelklick spielt den Titel');
  await zeile.locator('.row-title').dblclick(); await warte(p, 300);
  ok(await zeile.evaluate((e) => e.classList.contains('spielt')), 'noch ein Doppelklick: er läuft weiter');

  // Ein Klick markiert den Titel, bis ein anderer angeklickt wird (GTK 0.4.44)
  await fach(p).locator('.titel-zeile').nth(2).locator('.row-title').click(); await warte(p);
  const markiert = await fach(p).locator('.titel-zeile').evaluateAll((zs) => zs.map((z, i) => (z.classList.contains('titel-gewaehlt') ? i : -1)).filter((i) => i >= 0));
  ok(markiert.join() === '2', `angeklickter Titel bleibt markiert (${markiert.join()})`);

  // „Infos neu suchen …“ im ⋮-Menü und im Rechtsklick-Menü
  await fach(p).locator('[aria-label="Mehr für diesen Ordner"]').first().click().catch(() => undefined); await warte(p);
  const imMenue = await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Infos neu suchen' }).count();
  ok(imMenue === 1, '⋮-Menü hat „Infos neu suchen …“');
  await p.keyboard.press('Escape'); await warte(p);
  await kachel(p, '03').click({ button: 'right' }); await warte(p);
  const eintraege = await p.locator('.kontext-menue .dropdown-item').allInnerTexts();
  ok(eintraege.includes('Infos neu suchen …'), `Rechtsklick-Menü: ${eintraege.join(', ')}`);
  await p.locator('.kontext-menue .dropdown-item', { hasText: 'Infos neu suchen' }).click(); await warte(p, 2500);
  const dlg = await p.locator('.modal', { hasText: 'Infos aus den Dateien' }).count();
  const knoepfe = dlg ? await p.locator('.modal .modal-footer button').allInnerTexts() : [];
  const toast = await p.locator('.toast, [role="status"]').allInnerTexts();
  ok(dlg ? knoepfe.join('|') === 'Abbrechen|Nur Interpret|Übernehmen' : toast.some((t) => /dasselbe|keine Titel/.test(t)), dlg ? `Dialog: ${knoepfe.join(', ')} · ${(await p.locator('.modal .modal-body').innerText()).replace(/\n/g, ' / ')}` : `Meldung: ${toast.join(' / ')}`);
  if (dlg) { await p.locator('.modal .modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p); }
  await ctx.close();
}

{
  // Drucker einrichten: was eingetragen war, steht beim nächsten Öffnen wieder da
  const { p, ctx } = await neu([1440, 1000]);
  await p.evaluate(() => window.__bsFoto.zeige('druckereinrichten', '')); await warte(p, 1200);
  const m = p.locator('.modal', { hasText: 'Weißer Streifen' });
  // GTK 0.4.56: je Seite ein Feld, Skizze und Ergebnissatz (Frank 15.11.: „Ohne Visualisierung kapier ich hier nicht …“)
  const feldOben = m.getByLabel('Oben', { exact: true });
  await feldOben.fill('1.5'); await feldOben.dispatchEvent('change'); await warte(p, 300);
  const satz = await m.locator('.title-4').innerText();
  ok(/Der Druck rückt .*nach oben/.test(satz) || /Passt/.test(satz), `Ergebnissatz: ${satz}`);
  ok(await m.locator('.streifen-skizze .streifen-druck').count() === 1, 'Skizze mit dem Druck');
  ok(await m.getByText(/eingeplante weiße Rand .* ist schon abgezogen/).count() === 1, 'Satz zum weißen Rand');
  await m.getByRole('button', { name: 'Speichern' }).click(); await warte(p, 600);
  await p.evaluate(() => window.__bsFoto.zeige('druckereinrichten', '')); await warte(p, 1000);
  const m2 = p.locator('.modal', { hasText: 'Weißer Streifen' });
  const mm = await m2.getByLabel('Oben', { exact: true }).inputValue();
  ok(mm === '1.5', `wieder offen: Oben ${mm} mm`);
  // Streifen oben und unten gleich breit: nichts zu verschieben
  const fu = m2.getByLabel('Unten', { exact: true });
  await fu.fill('1.5'); await fu.dispatchEvent('change'); await warte(p, 300);
  ok(/Passt\. Nichts zu verschieben\./.test(await m2.locator('.title-4').innerText()), 'oben und unten gleich: „Passt. Nichts zu verschieben.“');
  await m2.getByRole('button', { name: 'Abbrechen' }).click(); await warte(p, 400);

  // Drucken: der Knopf zeigt gleich „Wird vorbereitet …“
  const knopf = p.locator('.sticker-fuss button', { hasText: /drucken|vorbereitet/ }).first();
  if (await knopf.count()) {
    await knopf.click();
    await p.waitForTimeout(40);
    const t = await knopf.innerText().catch(() => '');
    const dialogDa = await p.locator('.modal').count();
    ok(/Wird vorbereitet/.test(t) || dialogDa > 0, `nach dem Klick: „${t.trim()}“${dialogDa ? ' (Dialog schon da)' : ''}`);
  } else console.log('  (hier wird nicht gedruckt, nur gespeichert)');
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
