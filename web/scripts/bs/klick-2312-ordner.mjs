// Klickproben zu den Funden vom 23.12.2026 am Regal und am offenen Ordner (regal 2, 6 bis 13, 15, 16 und Verbesserungen
// 1 bis 5; zugang Z2, Z4 bis Z6; tempo T1, T8; einstieg Verbesserung 3). Im FERTIGEN Bau, mit einer eigenen Testkarte:
// Mias Box und dazu Ordner ohne Namen, mit veralteter Titelliste und mit Titel-Infos ohne Interpret.
//   DIST=/tmp/bs BILDER=/tmp/bilder [DUNKEL=1] node scripts/bs/klick-2312-ordner.mjs [Fall …]
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
process.env.BENCH_CARD = 'mia';
const { serve, PROBE } = await import('../bench/server.mjs');
const { ensureCard } = await import('../bench/card.mjs');

const DIST = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const wahl = process.argv.slice(2);
let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };

// ---------- Die Testkarte ----------
const c = await ensureCard();
const karte = mkdtempSync(join(tmpdir(), 'dudelino-ordner-'));
cpSync(c.card, karte, { recursive: true });
/** Dieselbe MP3 mit eigenen Titel-Infos davor (ID3v2.3, UTF-16). */
const roh = readFileSync(join(karte, '13', '001.mp3'));
const ton = roh.subarray(roh.toString('latin1', 0, 3) === 'ID3' ? 10 + ((roh[6] << 21) | (roh[7] << 14) | (roh[8] << 7) | roh[9]) : 0);
const mp3 = (infos) => {
  const teile = Object.entries(infos).map(([id, text]) => {
    const t = Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(text, 'utf16le')]), k = Buffer.alloc(10);
    k.write(id, 'latin1'); k.writeUInt32BE(t.length, 4);
    return Buffer.concat([k, t]);
  });
  const l = teile.reduce((n, t) => n + t.length, 0);
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (l >> 21) & 127, (l >> 14) & 127, (l >> 7) & 127, l & 127]), ...teile, ton]);
};
const ordner = (nr, dateien) => { mkdirSync(join(karte, nr), { recursive: true }); dateien.forEach((i, n) => writeFileSync(join(karte, nr, `${String(n + 1).padStart(3, '0')}.mp3`), i ? mp3(i) : ton)); };
ordner('20', [1, 2, 3].map((n) => ({ TALB: 'Waldlieder', TPE1: 'Die Eichen', TIT2: `Baum ${n}` })));
ordner('21', [1, 2].map((n) => ({ TALB: 'Meereslieder', TPE1: 'Die Wellen', TIT2: `Welle ${n}` })));
ordner('22', [null, null]);
ordner('23', []);
ordner('24', [1, 2].map((n) => ({ TALB: 'Neues Album', TIT2: `Stück ${n}` })));
// Wie Ordner 07: eine Lücke, damit „SD-Karte prüfen“ eine Gruppe zeigt.
ordner('25', [null, null, null]); rmSync(join(karte, '25', '002.mp3'));
ordner('26', [1, 2, 3].map((n) => ({ TALB: 'Liste', TPE1: 'Wer', TIT2: `Teil ${n}` })));
{
  const f = join(karte, 'tonuino-studio.json'), k = JSON.parse(readFileSync(f, 'utf8')), jetzt = Date.now();
  const e = (title, artist, tracks, dazu = {}) => ({ title, artist, kind: 'lieder', card: { mode: 2 }, tracks: tracks.map((t, i) => ({ file: `${String(i + 1).padStart(3, '0')}.mp3`, title: t })), addedAt: jetzt, updatedAt: jetzt, ...dazu });
  k.folders['24'] = e('Alter Name', 'Von Hand', ['01 - Stück 1', '02 - Stück 2']);
  k.folders['25'] = e('Mit Lücke', 'Wer', ['Eins']);
  k.folders['26'] = e('Alte Liste', 'Wer', ['Teil 1', 'Teil 2'], { fingerprint: '2:1' });
  writeFileSync(f, JSON.stringify(k));
}
process.on('exit', () => rmSync(karte, { recursive: true, force: true }));

const server = await serve(DIST, { card: karte, imp: c.imp });
const browser = await chromium.launch();
const seitenfehler = [];
const w = (p, ms = 400) => p.waitForTimeout(ms);
async function neu({ gr = [1440, 900], finger = false, dunkel = !!process.env.DUNKEL, seite } = {}) {
  const ctx = await browser.newContext({ viewport: { width: gr[0], height: gr[1] }, hasTouch: finger, ...(finger ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' } : {}), colorScheme: dunkel ? 'dark' : 'light', serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  await ctx.route((u) => !/^http:\/\/127\.0\.0\.1/.test(u.href), (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => { if (!/sandboxed/.test(e.message)) seitenfehler.push(e.message); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await laden(p, seite);
  return { p, zu: () => ctx.close() };
}
const laden = async (p, seite = '') => {
  await p.goto(`${server.url}bootstrap.html${seite}`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  await w(p, 900);
};
const bild = (p, name) => (BILDER ? p.screenshot({ path: join(BILDER, `${name}.png`) }) : undefined);
const kachel = (p, nr) => p.locator(`.shelf-card[data-ordner="${nr}"]`);
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const zeile = (p, i) => fach(p).locator('.titel-zeile').nth(i);
const toast = (p) => p.evaluate(() => [...document.querySelectorAll('.toast-adw')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
const punkt = (p, text) => p.locator('.dropdown-menu.show .dropdown-item', { hasText: text }).first();
const menue = (p) => p.locator('.dropdown-menu.show .dropdown-item').allInnerTexts();
const fachMenue = async (p) => { await fach(p).getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await w(p, 300); };
const boxMenue = async (p) => { await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await w(p, 300); };
const rueckgaengig = (p) => p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).first();
/** Der Eintrag des Ordners in der Namensliste, wie er auf der SD-Karte steht. */
const eintrag = (p, nr) => p.evaluate(async (n) => { const r = await window.showDirectoryPicker(); return JSON.parse(await (await (await r.getFileHandle('tonuino-studio.json')).getFile()).text()).folders[n] ?? null; }, nr);
const dateien = (p, nr) => p.evaluate(async (n) => { const r = await window.showDirectoryPicker(); try { const l = []; for await (const [x] of (await r.getDirectoryHandle(n)).entries()) l.push(x); return l.sort(); } catch { return null; } }, nr);
const bis = async (f, ms = 15000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await new Promise((r) => setTimeout(r, 100)); } };
const fokus = (p) => p.evaluate(() => { const a = document.activeElement; return a === document.body ? 'body' : `${a.dataset.ordner ? `Kachel ${a.dataset.ordner}` : a.getAttribute('aria-label') ?? (a.className.includes('modal') ? 'Dialog' : a.innerText.trim().slice(0, 30))}`; });
const hash = (p) => p.evaluate(() => location.hash);
const auswahlFeld = (p, name) => fach(p).locator('.list-group-item').filter({ hasText: name }).locator('select');
const wahlText = (s) => s.evaluate((x) => x.selectedOptions[0]?.text ?? '(leer)');

const faelle = {
  /** regal 2: Doppelklick auf einen leeren Ordner ließ ihn später von selbst losspielen. */
  async spielt() {
    const { p, zu } = await neu();
    await kachel(p, 23).dblclick(); await w(p, 900);
    await kachel(p, 1).click(); await w(p, 900);
    await zeile(p, 0).click({ button: 'right' }); await w(p); await punkt(p, 'In anderen Ordner').click(); await w(p, 600);
    await p.locator('.modal-content .list-group-item', { hasText: 'Ordner 23' }).click(); await w(p);
    await p.locator('.modal-footer .btn-primary').click(); await bis(async () => (await dateien(p, '23'))?.length === 1); await w(p, 1500);
    await kachel(p, 23).click(); await w(p, 1800);
    ok(await fach(p).locator('.titel-zeile').count() === 1 && !await fach(p).locator('.titel-zeile.spielt').count(), 'regal 2: ein Klick auf den Ordner spielt nichts von selbst');
    await kachel(p, 2).dblclick(); await w(p, 1500);
    ok(await fach(p).locator('.titel-zeile.spielt').count() === 1, 'Doppelklick auf einen Ordner mit Titeln spielt weiter');
    await zu();
  },
  /** regal 6, Verbesserung 2: nichts Gefundenes löscht den Interpreten nicht; bisher → neu; Rückgängig. */
  async infos() {
    const { p, zu } = await neu();
    await kachel(p, 24).click(); await w(p, 700);
    await fachMenue(p); await punkt(p, 'Infos neu suchen').click(); await w(p, 1200);
    const text = await p.locator('.modal-body').innerText(), knoepfe = await p.locator('.modal-footer button').allInnerTexts();
    ok(/bisher „Alter Name“/.test(text) && /nennen keinen Interpreten/.test(text), 'regal 6: der Dialog zeigt bisher und neu und sagt, dass kein Interpret dasteht', text);
    ok(knoepfe.join() === 'Abbrechen,Übernehmen', 'regal 6: ohne neuen Interpreten kein „Nur Interpret“', knoepfe);
    await bild(p, 'infos');
    await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    let e = await eintrag(p, '24');
    ok(e.title === 'Neues Album' && e.artist === 'Von Hand', 'regal 6: neuer Name, der Interpret bleibt', [e.title, e.artist]);
    if (ok(await rueckgaengig(p).count() === 1, 'V2: Meldung mit „Rückgängig“', await toast(p))) {
      await rueckgaengig(p).click(); await w(p, 900);
      e = await eintrag(p, '24'); ok(e.title === 'Alter Name' && e.artist === 'Von Hand', 'V2: Rückgängig bringt den alten Namen', [e.title, e.artist]);
    }
    await fachMenue(p); await punkt(p, 'Infos neu suchen').click(); await w(p, 1200); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    await zeile(p, 0).click(); await p.keyboard.press('Control+z'); await w(p, 900);
    ok((await eintrag(p, '24')).title === 'Alter Name', 'V2: Strg+Z im Ordner nimmt es auch zurück');
    await p.keyboard.press('Control+Shift+Z'); await w(p, 900);
    ok((await eintrag(p, '24')).title === 'Neues Album', 'V2: Strg+Umschalt+Z wieder vor');
    await zu();
  },
  /** Verbesserung 2: Namen aufräumen, Liste anpassen. */
  async namen() {
    const { p, zu } = await neu();
    const titel = async (nr) => (await eintrag(p, nr)).tracks.map((t) => t.title).join();
    await kachel(p, 24).click(); await w(p, 700);
    await fachMenue(p); await punkt(p, 'Namen aufräumen').click(); await w(p, 600);
    await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    ok(await titel('24') === 'Stück 1,Stück 2', 'Namen aufgeräumt', await titel('24'));
    if (ok(await rueckgaengig(p).count() === 1, 'V2: „Namen aufräumen“ mit „Rückgängig“')) { await rueckgaengig(p).click(); await w(p, 900); }
    ok(await titel('24') === '01 - Stück 1,02 - Stück 2', 'V2: die alten Titelnamen sind wieder da', await titel('24'));
    await fachMenue(p); await punkt(p, 'Namen aufräumen').click(); await w(p, 600); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    // Inzwischen von Hand geändert: das bleibt.
    await zeile(p, 0).click({ button: 'right' }); await w(p); await punkt(p, 'Umbenennen').click(); await w(p, 500);
    await p.locator('.modal-content input').fill('Von Hand'); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    if (await rueckgaengig(p).count()) { await rueckgaengig(p).click(); await w(p, 900); }
    ok(await titel('24') === 'Von Hand,Stück 2' && /Inzwischen geändert/.test(await toast(p)), 'V2: was inzwischen anders ist, nimmt „Rückgängig“ nicht mit', [await titel('24'), await toast(p)]);
    await kachel(p, 26).click(); await w(p, 900);
    await fach(p).getByRole('button', { name: 'Liste anpassen' }).click(); await w(p, 1000);
    ok((await eintrag(p, '26')).tracks.length === 3, 'Liste angepasst');
    if (ok(await rueckgaengig(p).count() >= 1, 'V2: „Liste anpassen“ mit „Rückgängig“')) { await p.locator('.toast-adw', { hasText: 'Titelliste angepasst' }).getByRole('button', { name: 'Rückgängig' }).click(); await w(p, 900); }
    ok((await eintrag(p, '26')).tracks.length === 2 && await fach(p).getByRole('button', { name: 'Liste anpassen' }).count() === 1, 'V2: die alte Liste ist wieder da');
    await zu();
  },
  /** regal 7: nach dem Löschen spielt die Karte nur Titel, die es gibt. */
  async karte() {
    const { p, zu } = await neu();
    await kachel(p, 3).click(); await w(p, 900);
    await auswahlFeld(p, /^Art/).selectOption({ label: 'Album von-bis' }); await w(p, 600);
    await auswahlFeld(p, /^Von Titel/).selectOption({ index: 4 }); await w(p, 600);
    await zeile(p, 6).click(); await zeile(p, 11).click({ modifiers: ['Shift'] }); await p.keyboard.press('Delete'); await w(p);
    await fach(p).locator('.fach-leiste').getByRole('button', { name: 'Löschen' }).click(); await bis(async () => (await dateien(p, '03'))?.length === 6); await w(p, 1500);
    let k = (await eintrag(p, '03')).card;
    ok(k.special === 5 && k.special2 === 6, 'regal 7: von 5 bis 6 statt bis 12', k);
    ok(await wahlText(auswahlFeld(p, /^Bis Titel/)) !== '(leer)', 'regal 7: „Bis Titel“ ist nicht leer');
    ok(/Neue Karten spielen Titel 5 bis 6/.test(await toast(p)), 'regal 7: die Meldung sagt es', await toast(p));
    await bild(p, 'karte');
    if (await rueckgaengig(p).count()) { await rueckgaengig(p).click(); await bis(async () => (await dateien(p, '03'))?.length === 12); await w(p, 2500); }
    k = (await eintrag(p, '03')).card;
    ok((await dateien(p, '03')).length === 12 && k.special === 5 && k.special2 === 12, 'regal 7: „Rückgängig“ stellt auch die Karte wieder her', k);
    await auswahlFeld(p, /^Art/).selectOption({ label: 'Einzel' }); await w(p, 600);
    await auswahlFeld(p, /^Welcher Titel/).selectOption({ index: 7 }); await w(p, 600);
    await zeile(p, 0).click(); await p.keyboard.press('Delete'); await w(p);
    await fach(p).locator('.fach-leiste').getByRole('button', { name: 'Löschen' }).click(); await bis(async () => (await dateien(p, '03'))?.length === 11); await w(p, 1500);
    ok((await eintrag(p, '03')).card.special === 7, 'regal 7: die Karte bleibt bei ihrem Titel, auch wenn er nachrückt', (await eintrag(p, '03')).card);
    await zu();
  },
  /** regal 8, 9: ein Satz statt einer Frage; leeres Feld verschiebt nichts. */
  async stelle() {
    const { p, zu } = await neu();
    await kachel(p, 1).click(); await w(p, 900);
    const namen = () => fach(p).locator('.titel-zeile .row-title').allInnerTexts();
    const vorher = await namen();
    await zeile(p, 2).click({ button: 'right' }); await w(p); await punkt(p, 'An eine andere Stelle').click(); await w(p, 500);
    await p.locator('.modal-content input').fill(''); await p.locator('.modal-footer .btn-primary').click(); await w(p, 600);
    ok((await namen()).join() === vorher.join(), 'regal 9: ohne Zahl bleibt der Titel, wo er ist', (await namen()).slice(0, 4));
    await zeile(p, 2).click({ button: 'right' }); await w(p); await punkt(p, 'An eine andere Stelle').click(); await w(p, 500);
    await p.locator('.modal-content input').fill('5'); await p.keyboard.press('Enter'); await w(p, 600);
    ok((await namen())[4] === vorher[2], 'regal 9: mit Zahl geht er dorthin', (await namen()).slice(0, 6));
    await fachMenue(p); await punkt(p, 'Nummer ändern').click(); await w(p, 500);
    ok(await toast(p) === 'Erst speichern oder verwerfen.', 'regal 8: die Meldung sagt, was zuerst kommt', await toast(p));
    await zu();
  },
  /** regal 10, Verbesserung 1: Rechtsklick auf eine gewählte Kachel gilt für alle. */
  async wahlmenue() {
    const { p, zu } = await neu();
    for (const n of [1, 2, 3]) await kachel(p, n).click({ modifiers: ['Control'] });
    await kachel(p, 2).click({ button: 'right' }); await w(p);
    ok((await menue(p)).join() === 'Sticker drucken,Lautstärke anpassen …,3 Ordner löschen', 'V1: das Menü gilt für alle drei', await menue(p));
    ok(await p.locator('.shelf-card.selected').count() === 3, 'regal 10: die Auswahl bleibt');
    await bild(p, 'wahlmenue');
    await punkt(p, '3 Ordner löschen').click(); await bis(async () => !(await dateien(p, '03'))); await w(p, 900);
    ok(!(await dateien(p, '01')) && !(await dateien(p, '02')) && !(await dateien(p, '03')), 'V1: alle drei sind gelöscht');
    ok(await fokus(p) === 'Kachel 4', 'Z2: der Fokus steht auf dem Ordner, der nachrückt', await fokus(p));
    await p.keyboard.press('Control+z'); await bis(async () => (await dateien(p, '03'))?.length); await w(p, 1500);
    ok((await dateien(p, '01'))?.length && (await dateien(p, '03'))?.length, 'Z2: Strg+Z im Regal holt sie zurück');
    for (const n of [5, 6]) await kachel(p, n).click({ modifiers: ['Control'] });
    await kachel(p, 9).click({ button: 'right' }); await w(p);
    ok((await menue(p)).includes('Name ändern'), 'Rechtsklick daneben gilt nur dieser Kachel');
    await zu();
  },
  /** Z2: Entf auf einer Kachel, auch der letzten. */
  async fokus() {
    const { p, zu } = await neu();
    for (const [nr, danach] of [[2, 'Kachel 3'], [26, 'Kachel 25']]) {
      const n = String(nr).padStart(2, '0');
      await kachel(p, nr).focus(); await p.keyboard.press('Delete'); await bis(async () => !(await dateien(p, n))); await w(p, 900);
      ok(await fokus(p) === danach, `Z2: nach dem Löschen von ${n} Fokus auf ${danach}`, await fokus(p));
      await p.keyboard.press('Control+z'); await bis(() => dateien(p, n)); await w(p, 1500);
      ok(!!(await dateien(p, n)), `Z2: Strg+Z holt ${n} zurück`);
    }
    await zu();
  },
  /** regal 12, Verbesserung 5: Suche mit ss, Sortierung bleibt. */
  async suche() {
    const { p, zu } = await neu();
    await p.keyboard.press('Control+f'); await w(p);
    for (const wort of ['PREUSSLER', 'maer', 'zappelmaenner']) {
      await p.getByLabel('Im Regal suchen').fill(wort); await w(p, 300);
      const n = await p.locator('.shelf-card').count();
      if (wort !== 'maer') ok(n > 0 && n < 5, `regal 12: „${wort}“ findet etwas`, n);
    }
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await w(p);
    await p.getByRole('button', { name: 'Sortieren und anzeigen' }).click(); await w(p, 300); await punkt(p, 'Name').click(); await w(p);
    const erste = () => p.locator('.shelf-card').first().getAttribute('data-ordner');
    const vorher = await erste();
    await laden(p);
    ok(vorher !== '1' && await erste() === vorher, 'V5: nach dem Neuladen noch nach Namen sortiert', [vorher, await erste()]);
    await zu();
  },
  /** regal 11, 13. */
  async texte() {
    const { p, zu } = await neu();
    await boxMenue(p); ok((await menue(p)).some((t) => /Fehlende Cover/.test(t)), 'Mit Ordnern steht „Fehlende Cover suchen …“ im Menü');
    await p.keyboard.press('Escape'); await w(p, 300);
    await boxMenue(p); await punkt(p, 'SD-Karte prüfen').click(); await w(p, 900);
    const knoepfe = await p.locator('.modal-content button').allInnerTexts();
    ok(knoepfe.includes('Alle reparieren') && !knoepfe.includes('Alle beheben'), 'regal 11: „Alle reparieren“ wie in „Noch zu tun“', knoepfe);
    await p.keyboard.press('Escape'); await w(p);
    await kachel(p, 1).focus(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete');
    await bis(async () => p.getByText('SD-Karte leer').count(), 30000); await w(p, 900);
    await boxMenue(p); ok((await menue(p)).length > 3 && !(await menue(p)).some((t) => /Fehlende Cover/.test(t)), 'regal 13: ohne Ordner nicht', await menue(p));
    await zu();
  },
  /** regal 15: langer Name der Box am Handy. */
  async kopf() {
    const { p, zu } = await neu({ gr: [390, 844], finger: true });
    await boxMenue(p); await punkt(p, 'Box umbenennen').click(); await w(p, 500);
    await p.locator('.modal-content input').fill('Die große bunte Musikbox von Mia und Paul und allen Kindern im Haus 12'); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    const z = await p.evaluate(() => { const h = document.querySelector('.regal-kopf h1'); return Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)); });
    ok(z === 2, 'regal 15: höchstens zwei Zeilen', z);
    await bild(p, 'kopf-390');
    await zu();
  },
  /** regal 16: die Adresse eines Ordners, den es nicht gibt. */
  async adresse() {
    const { p, zu } = await neu();
    await kachel(p, 7).click(); await w(p, 700);
    await p.evaluate(() => { location.hash = '#/ordner/99'; }); await w(p, 1000);
    ok(await hash(p) === '#/ordner/07' && await fach(p).locator('.titel-zeile').count() > 0, 'regal 16: Ordner 07 bleibt offen, die Adresse auch', await hash(p));
    await p.evaluate(() => { location.hash = '#/ordner/08'; }); await w(p, 1000);
    ok(await hash(p) === '#/ordner/08', 'regal 16: ein Ordner, den es gibt, geht auf', await hash(p));
    await p.goBack(); await w(p, 700); await p.goBack(); await w(p, 700);
    ok(!/99/.test(await hash(p)), 'regal 16: Zurück kommt nicht bei 99 vorbei', await hash(p));
    await zu();
  },
  /** Verbesserung 3: Zurück und Esc heben zuerst die Auswahl auf. */
  async zurueck() {
    const { p, zu } = await neu({ gr: [390, 844], finger: true });
    const lang = async (l) => { const b = await l.boundingBox(); const cdp = await p.context().newCDPSession(p); const punkte = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punkte }); await w(p, 750); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await w(p, 900); };
    await lang(kachel(p, 1));
    ok(await p.locator('.regal-leiste').count() === 1, 'Langes Drücken wählt');
    await p.goBack(); await w(p, 700);
    ok(await p.locator('.regal-leiste').count() === 0 && await kachel(p, 1).count() === 1, 'V3: Zurück hebt die Auswahl im Regal auf, das Regal bleibt');
    await kachel(p, 1).tap(); await w(p, 1000);
    await fach(p).getByRole('button', { name: 'Auswählen' }).tap(); await w(p); await zeile(p, 0).tap({ position: { x: 90, y: 14 } }); await w(p, 500);
    await p.goBack(); await w(p, 700);
    ok(await hash(p) === '#/ordner/01' && await fach(p).locator('.mit-kaestchen').count() === 0, 'V3: Zurück hebt die Auswahl der Titel auf, der Ordner bleibt', await hash(p));
    await p.goBack(); await w(p, 700);
    ok(await fach(p).count() === 0 && await kachel(p, 1).count() === 1, 'V3: noch einmal Zurück schließt den Ordner');
    await zu();
  },
  /** Verbesserung 4: schmal eine Leiste statt zwei. */
  async leiste() {
    for (const gr of [[390, 844], [360, 740], [914, 412]]) {
      const { p, zu } = await neu({ gr, finger: true });
      await kachel(p, 1).tap(); await w(p, 1000);
      await fach(p).getByRole('button', { name: 'Auswählen' }).tap(); await w(p);
      for (const i of [1, 2]) await zeile(p, i).tap({ position: { x: 90, y: 14 } });
      await fach(p).getByRole('button', { name: 'Nach unten' }).last().tap(); await w(p, 500);
      const l = await fach(p).locator('.fach-leiste').evaluateAll((x) => x.map((e) => Math.round(e.getBoundingClientRect().height)));
      const text = (await fach(p).locator('.fach-leiste').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
      const raus = await fach(p).locator('.fach-leiste button').evaluateAll((x) => x.filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; }).length);
      ok(l.length === 1 && l[0] < 125 && /2 Titel gewählt/.test(text) && /Speichern/.test(text) && !raus, `V4: ${gr.join('x')} eine Leiste mit allem`, { l, text, raus });
      await bild(p, `leiste-${gr[0]}`);
      await fach(p).locator('.auswahl-leiste').getByRole('button', { name: 'Löschen' }).tap(); await w(p, 400);
      await fach(p).getByRole('button', { name: 'Auswählen' }).tap(); await w(p); await zeile(p, 0).tap({ position: { x: 90, y: 14 } }); await w(p, 400);
      ok(await fach(p).locator('.fach-leiste').count() === 1 && /2 Titel löschen\?/.test(await fach(p).locator('.fach-leiste').innerText()), `V4: ${gr.join('x')} auch mit Vorgemerktem eine Leiste`);
      await bild(p, `leiste-weg-${gr[0]}`);
      await zu();
    }
    const { p, zu } = await neu();
    await kachel(p, 1).click(); await w(p, 900);
    await zeile(p, 1).click(); await zeile(p, 2).click({ modifiers: ['Shift'] }); await fach(p).locator('.auswahl-leiste').getByRole('button', { name: 'Nach unten' }).click(); await w(p, 500);
    ok(await fach(p).locator('.fach-leiste').count() === 2, 'Breit bleiben es zwei');
    await zu();
  },
  /** Z4 und sticker B2: „Sticker anpassen …“ liegt über dem Ordner. */
  async sticker() {
    const { p, zu } = await neu();
    const stand = async () => { await p.locator('header').getByRole('button', { name: 'Sticker drucken' }).first().click(); await w(p, 1500); const t = (await p.locator('body').innerText()).match(/(\d+|Alle \d+|Alle) von \d+[^\n]*|Alle \d+[^\n]*/)?.[0]; const n = await p.locator('.sticker-split input[type=checkbox]:checked').count(); await p.locator('header').getByRole('button', { name: 'Meine Box' }).last().click(); await w(p, 900); return `${t} ${n}`; };
    const vorher = await stand();
    await kachel(p, 1).click(); await w(p, 900);
    await fachMenue(p); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await w(p, 1800);
    ok(await p.locator('.modal-content', { hasText: 'Text auf dem Sticker' }).count() === 1 && await hash(p) === '#/ordner/01', 'Z4: der Dialog liegt über dem Ordner', await hash(p));
    ok(await p.locator('.anpassen-flaeche canvas').count() === 1 && await p.locator('.modal-content', { hasText: 'Bildausschnitt' }).count() === 1, 'Z4: Vorschau und Bildausschnitt sind da');
    await bild(p, 'sticker-anpassen');
    await p.keyboard.press('Escape'); await w(p, 700);
    ok(await fokus(p) === 'Mehr für diesen Ordner' && await fach(p).locator('.titel-zeile').count() > 0, 'Z4: nach Esc im Ordner, Fokus am Menüknopf', await fokus(p));
    await fachMenue(p); await punkt(p, 'Sticker anpassen').click(); await w(p, 1200);
    await p.locator('.modal-content input').first().fill('Anderer Text'); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    ok((await eintrag(p, '01')).sticker?.title === 'Anderer Text' && await hash(p) === '#/ordner/01', 'Z4: „Übernehmen“ speichert und bleibt im Ordner');
    const nachher = await stand();
    ok(vorher === nachher, 'B2: die Auswahl auf dem Blatt ist unverändert', [vorher, nachher]);
    // Nur Ordner 02 auf dem Blatt: der Sticker von 01 lässt sich trotzdem anpassen und bleibt weg vom Blatt.
    await kachel(p, 2).click(); await w(p, 700); await fach(p).getByRole('button', { name: 'Sticker drucken' }).click(); await w(p, 1200);
    const eins = await stand();
    if (await fach(p).count()) { await fach(p).getByRole('button', { name: 'Schließen' }).click(); await w(p, 900); }
    await kachel(p, 1).click(); await w(p, 900);
    await fachMenue(p); await punkt(p, 'Sticker anpassen').click(); await w(p, 1200);
    const text = await p.locator('.modal-content').innerText();
    ok(/Farbe/.test(text) && !/Vom Blatt nehmen|Anzahl/.test(text) && await p.locator('.anpassen-flaeche canvas').count() === 1, 'Z4: nicht auf dem Blatt: ohne „Vom Blatt nehmen“ und „Anzahl“');
    await p.locator('.modal-content input').first().fill('Noch anders'); await p.locator('.modal-footer .btn-primary').click(); await w(p, 900);
    const danach = await stand();
    ok((await eintrag(p, '01')).sticker?.title === 'Noch anders' && danach === eins && eins !== vorher, 'B2: gespeichert, das Blatt bleibt bei dem einen', [vorher, eins, danach]);
    await zu();
  },
  /** Z5: eine Meldung mit Fokus oder Zeiger bleibt stehen. */
  async meldung() {
    const { p, zu } = await neu();
    await kachel(p, 2).focus(); await p.keyboard.press('Delete'); await bis(async () => rueckgaengig(p).count()); await rueckgaengig(p).focus(); await w(p, 11500);
    ok(await rueckgaengig(p).count() === 1 && await fokus(p) === 'Rückgängig', 'Z5: mit dem Fokus auf „Rückgängig“ bleibt die Meldung', await fokus(p));
    await kachel(p, 5).focus(); await w(p, 3000);
    ok(await rueckgaengig(p).count() === 0, 'Z5: ohne Fokus geht sie');
    await zu();
  },
  /** Z6: „Titel hinzufügen“ in der zweiten Ansicht gibt den Fokus zurück. */
  async dialog() {
    const { p, zu } = await neu();
    const knopf = p.locator('.regal-kopf').getByRole('button', { name: 'Titel hinzufügen' });
    await knopf.focus(); await p.keyboard.press('Enter'); await w(p, 900);
    await p.getByRole('button', { name: /Ganzen Ordner auswählen/ }).focus(); await p.keyboard.press('Enter');
    await bis(async () => p.locator('.modal-content', { hasText: /Nr\. \d+|Neuer Ordner/ }).count()); await w(p, 1500);
    ok(await p.evaluate(() => !!document.activeElement?.closest('.modal-content')), 'Z6: der Fokus steht im Dialog', await fokus(p));
    await p.keyboard.press('Escape'); await w(p, 700);
    if (await p.locator('.modal-content').count()) { await p.locator('.modal-footer button', { hasText: 'Verwerfen' }).click().catch(() => undefined); await w(p, 700); }
    ok(await fokus(p) === 'Titel hinzufügen', 'Z6: danach auf dem Knopf „Titel hinzufügen“', await fokus(p));
    await zu();
  },
  /** einstieg Verbesserung 3: Ordner ohne Namen in einem Zug. */
  async benennen() {
    const { p, zu } = await neu();
    await p.locator('button', { hasText: 'noch zu tun' }).click(); await w(p, 700);
    await bild(p, 'benennen');
    const knopf = fach(p).getByRole('button', { name: 'Alle benennen' });
    if (!ok(await knopf.count() === 1, 'Einstieg V3: „Alle benennen“ steht an der Gruppe')) { await zu(); return; }
    await knopf.click(); await bis(async () => /benannt/.test(await toast(p))); await w(p, 600);
    const [a, b, ohne] = [await eintrag(p, '20'), await eintrag(p, '21'), await eintrag(p, '22')];
    ok(a?.title === 'Waldlieder' && a.artist === 'Die Eichen' && a.tracks[1].title === 'Baum 2' && b?.title === 'Meereslieder', 'Einstieg V3: Name, Interpret und Titel aus den Dateien', [a?.title, b?.title]);
    ok(!ohne && /2 Ordner benannt/.test(await toast(p)), 'Einstieg V3: ohne Titel-Infos bleibt der Ordner, die Meldung sagt es', await toast(p));
    await rueckgaengig(p).click(); await w(p, 900);
    ok(!(await eintrag(p, '20')) && !(await eintrag(p, '21')), 'Einstieg V3: „Rückgängig“ nimmt sie wieder weg');
    await zu();
  },
  /** tempo T1, T8: kein Zuwachs, und beim Schließen wird nichts noch einmal aufgebaut. */
  async tempo() {
    const { p, zu } = await neu();
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Performance.enable');
    const knoten = async () => { for (let i = 0; i < 2; i++) { await cdp.send('HeapProfiler.collectGarbage'); await w(p, 300); } return (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'Nodes').value; };
    const runden = (n) => p.evaluate(async (n) => { const s = (ms) => new Promise((r) => setTimeout(r, ms)), tab = (t) => [...document.querySelectorAll('header button')].find((x) => x.innerText.trim() === t).click(); for (let i = 0; i < n; i++) { document.querySelectorAll('.shelf-card')[i % 8].click(); await s(400); tab('Werkstatt'); await s(350); tab('Meine Box'); await s(350); history.back(); await s(400); } }, n);
    await runden(2); const a = await knoten(); await runden(8); const b = await knoten();
    ok(b - a < 400, 'T1: acht Runden Ordner auf, Werkstatt, zurück, zu: kein Zuwachs', `${a} → ${b} Knoten`);
    await kachel(p, 7).click(); await w(p, 900);
    const gebaut = await p.evaluate(async () => { let n = 0; const o = new MutationObserver((l) => { for (const m of l) for (const x of m.addedNodes) if (x.nodeType === 1) n += (x.matches('.titel-zeile') ? 1 : 0) + x.querySelectorAll('.titel-zeile').length; }); o.observe(document.body, { childList: true, subtree: true }); history.back(); await new Promise((r) => setTimeout(r, 120)); const gleitet = !!document.querySelector('.split-sidebar.gleitet-aus .titel-zeile'); await new Promise((r) => setTimeout(r, 600)); o.disconnect(); return { n, gleitet, noch: document.querySelectorAll('.split-sidebar').length }; });
    ok(gebaut.n === 0 && gebaut.gleitet && gebaut.noch === 0, 'T8: die Leiste gleitet hinaus, ohne neu gebaut zu werden', gebaut);
    await zu();
  },
};

for (const [name, f] of Object.entries(faelle)) {
  if (wahl.length && !wahl.includes(name)) continue;
  console.log(`--- ${name}`);
  try { await f(); } catch (e) { ok(false, `${name}: ${e.message.split('\n')[0]}`); for (const x of browser.contexts()) await x.close(); }
}
ok(!seitenfehler.length, 'Keine Fehler in der Seite', seitenfehler);
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'Alles in Ordnung');
process.exit(fehler ? 1 : 0);
