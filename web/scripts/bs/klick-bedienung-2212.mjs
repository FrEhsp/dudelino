// Klick-Test für die Bedienfehler vom 20. bis 22.12.: untere Reiterleiste überall anklickbar, Reiter oben und unten je
// nach Platz (auch zurück), Strg+S und Strg+F, Kürzel-Fenster, mehrere Titel im Ordner wählen (Maus, Tasten, Finger),
// Enter in den Dialogen, ganze Zeilen in den Einstellungen, Gründe an grauen Zeilen, Fehlermeldung, Regal bei 390 px.
//   LANG=C.UTF-8 DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-bedienung-2212.mjs   (nur einige: NUR=reiter,titel)
// Nur die Teile ohne SD-Karte in Firefox (anderer Browser-Ordner, das Chromium bleibt):
//   BROWSER=firefox PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-ff NUR=leiste,reiter … (Schrift 16, 18, 20 px, Zoom 100, 125, 150 %)
import { chromium, firefox } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const ff = process.env.BROWSER === 'firefox';
/** Ein Browser je Grundschrift: in Firefox die echte Einstellung, in Chromium die Schrift der Wurzel. */
const starte = (schrift) => (ff ? firefox.launch({ firefoxUserPrefs: { 'font.size.variable.x-western': schrift, 'font.size.variable.x-unicode': schrift } }) : chromium.launch());
const browser = await starte(16);
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);
const warte = (p, ms = 250) => p.waitForTimeout(ms);
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const zeile = (p, i) => fach(p).locator('.titel-zeile').nth(i);
const namen = (p) => fach(p).locator('.titel-zeile .row-title').allInnerTexts();
const gewaehlt = (p) => fach(p).locator('.titel-zeile').evaluateAll((zs) => zs.flatMap((z, i) => (z.classList.contains('titel-gewaehlt') ? [i] : [])).join());
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);

async function neu(groesse, { karte = true, br = browser, dpr = 1, schrift, touch } = {}) {
  const ctx = await br.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: dpr });
  if (karte) await ctx.addInitScript(PROBE);
  const finger = () => p.evaluate(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer: coarse/.test(q) ? { ...mm(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q)); });
  if (schrift && !ff) await ctx.addInitScript((s) => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = `:root{font-size:${s}px}`; document.head.append(st); }); }, schrift);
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
  // Erst jetzt ein Finger als Zeiger: ein Handy-Browser dürfte die SD-Karte gar nicht öffnen.
  if (touch) { await (await ctx.newCDPSession(p)).send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await finger(); }
  return { p, ctx };
}
/** Was von jedem Reiter unten anklickbar ist: 5 × 3 Punkte je Knopf. */
const leisteTreffer = (p) => p.evaluate(() => [...document.querySelectorAll('.view-switcher-bar .btn')].map((b) => {
  const r = b.getBoundingClientRect();
  let n = 0;
  for (let x = 0; x < 5; x++) for (let y = 0; y < 3; y++) if (b.contains(document.elementFromPoint(r.left + r.width * (0.1 + 0.2 * x), r.top + r.height * (0.2 + 0.3 * y)))) n++;
  return n;
}));
/** Die Reiter unten erzwingen, auch in einem breiten Fenster: ein Logo, das den Platz braucht. */
const engMachen = (p) => p.addStyleTag({ content: '.kopf-logo { min-width: 60vw !important; }' });

if (teil('leiste')) {
  // Breites Fenster, Reiter unten, kein Sticker gewählt: jeder Reiter lässt sich überall anklicken.
  const { p, ctx } = await neu([1440, 740], { karte: false });
  await engMachen(p); await warte(p, 400);
  ok(await p.locator('.view-switcher-bar').count() === 1, 'Leiste: Reiter stehen unten (erzwungen, 1440 breit)');
  for (const t of ['Meine Box', 'Sticker', 'Werkstatt', 'Entdecken']) {
    await p.locator('.view-switcher-bar .btn', { hasText: t }).click(); await warte(p, 900);
    const n = await leisteTreffer(p);
    ok(n.join() === '15,15,15,15', `Leiste auf „${t}“: Treffer je Reiter ${n.join(' ')} von 15`);
  }
  await p.locator('.view-switcher-bar .btn', { hasText: 'Sticker' }).click(); await warte(p, 700);
  const wort = await p.locator('.view-switcher-bar .btn', { hasText: 'Werkstatt' }).boundingBox();
  await p.mouse.click(wort.x + wort.width * 0.1, wort.y + wort.height * 0.75); await warte(p, 700);
  ok(await p.locator('.werkstatt').count() === 1, 'Leiste: Klick unten links auf „Werkstatt“ wechselt von der leeren Sticker-Seite');
  await p.locator('.view-switcher-bar .btn', { hasText: 'Sticker' }).click(); await warte(p, 700);
  const m = await p.evaluate(() => { const b = document.querySelector('.blatt-bereich').getBoundingClientRect(), s = document.querySelector('.blatt-bereich .status-page').getBoundingClientRect(); return [Math.round(s.top - b.top), Math.round(s.bottom - b.bottom)]; });
  ok(m.join() === '0,0', `„Kein Sticker gewählt“ füllt genau den Platz des Blatts (${m.join(', ')})`);
  await ctx.close();
}

if (teil('reiter')) {
  for (const schrift of [16, 18, 20]) {
    const br = schrift === 16 ? browser : await starte(schrift);
    for (const zoom of [1, 1.25, 1.5]) {
      const { p, ctx } = await neu([Math.round(1000 / zoom), 740], { karte: false, br, dpr: zoom, schrift });
      const falsch = [], unten = [];
      const stand = () => p.evaluate(() => {
        const oben = document.querySelector('.view-switcher'), hb = document.querySelector('.headerbar').getBoundingClientRect();
        if (!oben) {
          // Wie viel Platz wäre oben? Dieselben Reiter noch einmal gezeichnet.
          const n = document.createElement('div'); n.className = 'view-switcher'; n.style.cssText = 'position:absolute;visibility:hidden;width:max-content';
          for (const [i, t] of [['collection-play', 'Meine Box'], ['printer', 'Sticker drucken'], ['tools', 'Werkstatt'], ['download', 'Entdecken']]) n.innerHTML += `<span class="btn btn-flat"><i class="bi bi-${i}"></i><span>${t}</span></span>`;
          document.body.append(n); const w = n.getBoundingClientRect().width; n.remove();
          const l = document.querySelector('.kopf-logo').getBoundingClientRect(), r = document.querySelector('.hb-end').lastElementChild.getBoundingClientRect();
          return { oben: false, frei: r.left - l.right - w - 24 };
        }
        const n = oben.getBoundingClientRect(), a = document.querySelector('.kopf-logo').getBoundingClientRect(), e = document.querySelector('.hb-end').firstElementChild.getBoundingClientRect();
        return { oben: true, abstand: Math.min(n.left - a.right, e.left - n.right), ueber: document.querySelector('.headerbar').scrollWidth - Math.ceil(hb.width) };
      });
      const pruefe = async (b) => {
        const w = Math.round(b / zoom);
        await p.setViewportSize({ width: w, height: 740 }); await warte(p, 120);
        const s = await stand();
        if (s.oben && (s.abstand < 10 || s.ueber > 0)) falsch.push(`${b}: oben, aber zu eng (${JSON.stringify(s)})`);
        if (!s.oben && w > 640 && s.frei > 2) falsch.push(`${b}: unten, obwohl ${Math.round(s.frei)} px frei sind`);
        return s.oben;
      };
      const weite = [1000, 1112, 1200, 1280, 1366, 1390, 1440, 1536, 1700, 1920, 2000];
      const hin = [], her = [];
      for (const b of weite) hin.push(await pruefe(b));
      for (const b of [...weite].reverse()) her.unshift(await pruefe(b));
      weite.forEach((b, i) => { if (!hin[i]) unten.push(b); });
      ok(!falsch.length && hin.join() === her.join(), `Reiter bei Schrift ${schrift}, Zoom ${zoom * 100} %: unten nur bei ${unten.join(', ') || 'keiner Breite'}, hin und zurück gleich${falsch.length ? ` · ${falsch.join(' | ')}` : ''}`);
      await ctx.close();
    }
    if (br !== browser) await br.close();
  }
}

if (teil('tasten')) {
  const { p, ctx } = await neu([1440, 900]);
  // Strg+F auf „Sticker drucken“: das Suchfeld der Liste, nicht „Entdecken“.
  await zeige(p, 'sticker'); await warte(p, 900);
  await p.keyboard.press('Control+f'); await warte(p, 500);
  ok(await p.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Sticker suchen', 'Strg+F auf „Sticker drucken“: Suchfeld der Liste');
  await p.keyboard.type('Hobbit'); await warte(p);
  ok(await p.locator('.auswahl-zeile').count() === 1, 'gleich getippt: ein Treffer');
  await p.keyboard.press('Escape'); await warte(p); await p.keyboard.press('Escape'); await warte(p);
  // Strg+S geht nie an den Browser („Seite speichern unter“).
  await p.evaluate(() => window.addEventListener('keydown', (e) => { if (e.key === 's') window.__s = e.defaultPrevented; }));
  await p.keyboard.press('Control+s'); await warte(p);
  ok(await p.evaluate(() => window.__s) === true, 'Strg+S ohne Ordner: nicht an den Browser');
  await zeige(p, 'kuerzel'); await warte(p);
  const k = (await p.locator('.modal').innerText()).replace(/\s+/g, ' ');
  ok(['Titel in einem Ordner', 'Sticker-Blatt', 'Titel zuschneiden', 'Entf', 'Alle wählen', 'Änderungen speichern', 'Leertaste'].every((x) => k.includes(x)), 'Kürzel-Fenster nennt Ordner, Sticker-Blatt und Zuschneiden');
  await p.keyboard.press('Control+s'); await warte(p);
  ok(await p.evaluate(() => window.__s) === true, 'Strg+S über einem Dialog: nicht an den Browser');
  await ctx.close();
}

if (teil('titel')) {
  const { p, ctx } = await neu([1440, 900]);
  await zeige(p, 'fach', '3'); await warte(p, 800);
  const alt = await namen(p);
  const klick = (i, mit) => zeile(p, i).locator('.row-title').click(mit ? { modifiers: mit } : undefined).then(() => warte(p, 450));
  const leiste = fach(p).locator('.auswahl-leiste');
  await klick(1);
  ok(await gewaehlt(p) === '1' && !(await leiste.count()), 'Klick wählt einen Titel, ohne Leiste');
  await klick(4, ['Shift']);
  ok(await gewaehlt(p) === '1,2,3,4' && (await leiste.innerText()).includes('4 Titel gewählt'), `Umschalt-Klick wählt bis hierher (${await gewaehlt(p)})`);
  ok(await p.evaluate(() => String(getSelection())) === '', 'Umschalt-Klick markiert keinen Text');
  await klick(2, ['Control']);
  ok(await gewaehlt(p) === '1,3,4', `Strg-Klick nimmt einen heraus (${await gewaehlt(p)})`);
  await klick(6, ['Control']);
  ok(await gewaehlt(p) === '1,3,4,6', `Strg-Klick nimmt einen dazu (${await gewaehlt(p)})`);
  await p.keyboard.press('Escape'); await warte(p);
  ok(await gewaehlt(p) === '' && await fach(p).locator('.titel-zeile').count() === alt.length, 'Esc hebt die Auswahl auf, der Ordner bleibt offen');
  await p.keyboard.press('Control+a'); await warte(p);
  ok((await gewaehlt(p)).split(',').length === alt.length, 'Strg+A wählt alle');
  // Hoch und Runter in der Leiste
  await klick(2); await klick(4, ['Control']);
  await leiste.getByRole('button', { name: 'Nach unten' }).click(); await warte(p);
  ok((await namen(p)).slice(0, 6).join('|') === [alt[0], alt[1], alt[3], alt[2], alt[5], alt[4]].join('|'), 'Runter: beide Titel eine Stelle weiter');
  ok(await gewaehlt(p) === '3,5', `Auswahl bleibt auf den Titeln (${await gewaehlt(p)})`);
  await leiste.getByRole('button', { name: 'Nach oben' }).click(); await warte(p);
  ok((await namen(p)).join('|') === alt.join('|'), 'Hoch: wieder wie vorher');
  // Ziehen nimmt alle gewählten mit
  const griff = await zeile(p, 4).locator('.zieh-griff').boundingBox(), oben = await zeile(p, 0).boundingBox();
  await p.mouse.move(griff.x + griff.width / 2, griff.y + griff.height / 2); await p.mouse.down();
  await p.mouse.move(griff.x + 5, oben.y + 20, { steps: 8 }); await p.mouse.move(griff.x + 5, oben.y + 5); await p.mouse.up(); await warte(p);
  ok((await namen(p)).slice(0, 4).join('|') === [alt[2], alt[4], alt[0], alt[1]].join('|'), 'Ziehen: beide gewählten Titel stehen oben');
  // Strg+S speichert die Reihenfolge
  await p.keyboard.press('Control+s'); await warte(p, 700);
  const frage = p.locator('.modal.alert-dialog');
  if (await frage.count()) await frage.locator('.modal-footer button').last().click();
  await p.waitForFunction(() => /Neue Reihenfolge gespeichert/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => undefined); await warte(p, 500);
  const neuR = await namen(p);
  ok(neuR.slice(0, 4).join('|') === [alt[2], alt[4], alt[0], alt[1]].join('|') && !(await fach(p).getByRole('button', { name: 'Speichern', exact: true }).count()), 'Strg+S speichert die neue Reihenfolge');
  ok(await gewaehlt(p) === '', 'nach dem Speichern ist nichts mehr gewählt');
  // Entf merkt zum Löschen vor, Strg+S löscht
  await klick(0); await klick(2, ['Shift']);
  await p.keyboard.press('Delete'); await warte(p);
  ok((await namen(p)).join('|') === neuR.slice(3).join('|') && (await fach(p).innerText()).includes('3 Titel löschen?'), 'Entf merkt drei Titel zum Löschen vor');
  await fach(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p);
  ok((await namen(p)).join('|') === neuR.join('|'), '„Verwerfen“ holt sie zurück');
  await klick(0); await klick(1, ['Shift']);
  await leiste.getByRole('button', { name: 'Löschen' }).click(); await warte(p);
  ok((await fach(p).innerText()).includes('2 Titel löschen?'), 'die Leiste nennt, wie viele es sind');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(() => /gelöscht/.test(document.querySelector('.toast-stack').innerText), null, { timeout: 30000 }).catch(() => undefined); await warte(p, 500);
  ok((await namen(p)).join('|') === neuR.slice(2).join('|'), 'zwei Titel sind gelöscht');
  // Tastatur: Pfeile und Umschalt-Pfeile
  await klick(0); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowDown'); await warte(p);
  ok(await gewaehlt(p) === '1,2,3', `Pfeil und Umschalt-Pfeil (${await gewaehlt(p)})`);
  // Im Namensfeld gehören Entf und Strg+A dem Feld; Strg+S speichert den getippten Namen.
  await p.keyboard.press('Escape'); await warte(p);
  const name = fach(p).getByLabel('Name', { exact: true });
  await name.click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.type('Zappelei'); await p.keyboard.press('Control+s'); await warte(p, 900);
  ok(await gewaehlt(p) === '' && (await p.locator('.shelf-card[aria-label^="03 "]').innerText()).includes('Zappelei'), 'Strg+S speichert den getippten Namen');
  await zeile(p, 0).locator('.row-title').click(); await p.keyboard.press('Escape'); await warte(p); await p.keyboard.press('Escape'); await warte(p, 500);
  ok(!(await fach(p).locator('.titel-zeile').count()), 'zweites Esc schließt den Ordner');
  // Mit der Maus zu finden: Knopf „Mehrere auswählen“
  await zeige(p, 'fach', '4'); await warte(p, 700);
  await fach(p).getByRole('button', { name: 'Mehrere auswählen' }).click(); await warte(p);
  await klick(0); await klick(3); await klick(5, ['Shift']);
  ok(await gewaehlt(p) === '0,3,4,5', `„Mehrere auswählen“: jeder Klick wählt dazu (${await gewaehlt(p)})`);
  await fach(p).getByRole('button', { name: 'Fertig' }).click(); await warte(p);
  ok(await fach(p).locator('.titel-zeile input[type=checkbox]').count() === 0 && await gewaehlt(p) === '', '„Fertig“ beendet das Auswählen');
  await ctx.close();
}

if (teil('finger')) {
  const { p, ctx } = await neu([390, 844], { touch: true });
  const cdp = await ctx.newCDPSession(p);
  const tippe = async (loc) => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await warte(p, 450);
  };
  await zeige(p, 'fach', '3'); await warte(p, 800);
  await tippe(fach(p).getByRole('button', { name: 'Auswählen', exact: true }));
  await tippe(zeile(p, 0)); await tippe(zeile(p, 2));
  ok(await gewaehlt(p) === '0,2' && (await fach(p).locator('.auswahl-leiste').innerText()).includes('2 Titel gewählt'), `Handy: „Auswählen“, dann antippen (${await gewaehlt(p)})`);
  await tippe(fach(p).getByRole('button', { name: 'Alle', exact: true }));
  ok((await gewaehlt(p)).split(',').length === 12, 'Handy: „Alle“');
  const breit = await p.evaluate(() => [...document.querySelectorAll('.auswahl-leiste, .auswahl-leiste button')].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5));
  ok(breit, 'Handy: die Leiste passt ins Fenster');
  await tippe(fach(p).locator('.auswahl-leiste').getByRole('button', { name: 'Löschen' }));
  ok((await fach(p).innerText()).includes('12 Titel löschen?'), 'Handy: Löschen merkt vor');
  await ctx.close();
}

if (teil('regal')) {
  const { p, ctx } = await neu([390, 844]);
  const rechts = await p.locator('.shelf-card').evaluateAll((k) => Math.max(...k.map((x) => x.getBoundingClientRect().right)));
  ok(rechts <= 390, `Regal bei 390 px: Kacheln enden bei ${Math.round(rechts)}`);
  // Fehlermeldung: die letzte Zeile lässt sich darüber rollen.
  await zeige(p, 'fach', '3'); await warte(p, 700);
  await zeige(p, 'probe-fehlermeldung', 'Kopieren ging nicht: Probe'); await warte(p);
  const frei = () => p.evaluate(() => {
    const s = [...document.querySelectorAll('.split-sidebar .scroller')].at(-1); s.scrollTo(0, 1e6);
    const z = [...s.querySelectorAll('.list-group-item')].at(-1).getBoundingClientRect(), t = document.querySelector('.toast-adw').getBoundingClientRect();
    return Math.round(t.top - z.bottom);
  });
  ok(await frei() >= 0, `Fehlermeldung verdeckt die letzte Zeile nicht (${await frei()} px darüber)`);
  await p.locator('.toast-adw').getByRole('button', { name: 'Schließen' }).click(); await warte(p);
  ok(await p.locator('[data-meldung-platz]').count() === 0, 'Meldung zu: der Platz ist wieder weg');
  await p.keyboard.press('Escape'); await warte(p, 500);
  // Menü „Hinzufügen“: an seinem Ende rollt die Seite dahinter nicht mit.
  await zeige(p, 'stickermehr'); await warte(p, 1200);
  const mb = await p.locator('.dropdown-menu.show').boundingBox();
  const rollen = () => p.evaluate(() => [...document.querySelectorAll('.app-body .scroller')].map((s) => s.scrollTop).join());
  const vorher = await rollen();
  await p.mouse.move(mb.x + 40, mb.y + 60);
  for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 120); await warte(p, 100); }
  ok(await rollen() === vorher, `Menü „Hinzufügen“: die Seite dahinter bleibt stehen (${await rollen()})`);
  await ctx.close();
}

if (teil('zeilen')) {
  const { p, ctx } = await neu([1390, 760], { karte: false });
  // Einstellungen: ein Klick auf den Text schaltet, der Klick auf „?“ nicht.
  await zeige(p, 'einstellungen'); await warte(p, 700);
  const an = (t) => p.getByRole('switch', { name: t, exact: true }).isChecked();
  for (const t of ['Gleiche Lautstärke', 'Leise MP3s lauter machen']) {
    const vor = await an(t);
    await p.locator('.nav-page .row-title', { hasText: new RegExp(`^${t}$`) }).click(); await warte(p);
    ok(await an(t) !== vor, `Einstellungen: Klick auf „${t}“ schaltet`);
    await p.locator('.nav-page .row-title', { hasText: new RegExp(`^${t}$`) }).click(); await warte(p);
  }
  const hilfe = p.getByRole('button', { name: /^Mehr zu „Leise/ });
  const vor = await an('Leise MP3s lauter machen');
  await hilfe.click(); await warte(p);
  ok(await p.locator('.modal').count() === 1 && await an('Leise MP3s lauter machen') === vor, 'Einstellungen: „?“ öffnet nur die Erklärung');
  await p.keyboard.press('Escape'); await warte(p); await p.keyboard.press('Escape'); await warte(p);
  // Graue Zeilen sagen, warum.
  await zeige(p, 'werkstatt'); await warte(p, 700);
  for (const t of ['SD-Karte prüfen', 'Inhaltsliste']) {
    const text = await p.locator('.werkstatt .row-item', { hasText: t }).innerText();
    ok(/Erst SD-Karte/.test(text), `Werkstatt ohne SD-Karte: ${text.replace(/\n/g, ' · ')}`);
  }
  await zeige(p, 'sichern'); await warte(p, 500);
  const text = (await p.locator('.nav-page .clamp').innerText()).replace(/\n+/g, ' · ');
  ok(/Graue Zeilen: erst SD-Karte/.test(text) && text.split('SD-Karte öffnen').length <= 2, `Sichern und umziehen: ${text}`);
  await ctx.close();
}

if (teil('enter')) {
  const { p, ctx } = await neu([1440, 900]);
  const modal = p.locator('.modal');
  await zeige(p, 'anpassen', '2'); await warte(p, 1200);
  await modal.getByLabel('Text auf dem Sticker').fill('Mit Enter'); await p.keyboard.press('Enter'); await warte(p, 700);
  ok(await modal.count() === 0, 'Sticker anpassen: Enter übernimmt');
  await zeige(p, 'anpassen', '2'); await warte(p, 1000);
  ok(await modal.getByLabel('Text auf dem Sticker').inputValue() === 'Mit Enter', 'Sticker anpassen: der Text ist gespeichert');
  await p.keyboard.press('Escape'); await warte(p);
  await zeige(p, 'papiernummer', 'L4775'); await warte(p, 500);
  await modal.locator('input').press('Enter'); await warte(p, 400);
  ok(await modal.count() === 0, 'Nummer auf der Packung: Enter nimmt das Papier');
  await zeige(p, 'eigenegroesse'); await warte(p, 400);
  await modal.getByLabel('Breite').fill('50'); await p.keyboard.press('Enter'); await warte(p);
  ok(await modal.count() === 1, 'Eigene Größe: Enter tut nichts, solange die Höhe fehlt');
  await modal.getByLabel('Höhe').fill('50'); await p.keyboard.press('Enter'); await warte(p, 500);
  ok(await modal.count() === 0, 'Eigene Größe: Enter übernimmt');
  await p.locator('.view-switcher .btn', { hasText: 'Meine Box' }).click(); await warte(p);
  await zeige(p, 'dlg', 'infos.3'); await warte(p, 1500);
  await modal.getByRole('textbox', { name: /^Titel/ }).first().fill('Neuer Titelname'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => /Titel-Infos gespeichert/.test(document.querySelector('.toast-stack').innerText), null, { timeout: 30000 }).catch(() => undefined);
  ok(await modal.count() === 0 && (await p.locator('.toast-stack').innerText()).includes('Titel-Infos gespeichert'), 'Titel-Infos bearbeiten: Enter speichert');
  // Zahlenfeld in einer Frage: Enter nimmt die getippte Zahl.
  await warte(p, 800);
  const vor = await namen(p);
  await zeile(p, 0).getByRole('button', { name: /^Mehr zu/ }).click(); await p.locator('.dropdown-item', { hasText: 'An eine andere Stelle' }).click(); await warte(p, 400);
  await modal.locator('input').fill('4'); await p.keyboard.press('Enter'); await warte(p, 500);
  ok((await namen(p))[3] === vor[0], '„An eine andere Stelle“: Enter nimmt die getippte Zahl');
  // Titel zusammenfügen: die Auswahl kommt mit, Enter im Namen fügt zusammen.
  await zeige(p, 'fachextras', '4'); await warte(p, 700);
  const anzahl = (await namen(p)).length;
  await zeile(p, 0).locator('.row-title').click(); await zeile(p, 1).locator('.row-title').click({ modifiers: ['Shift'] }); await warte(p);
  await fach(p).getByRole('button', { name: 'Mehr zu den Titeln' }).click(); await p.locator('.dropdown-item', { hasText: 'Titel zusammenfügen' }).click(); await warte(p);
  ok((await fach(p).locator('.fach-leiste').innerText()).includes('2 gewählt'), 'Zusammenfügen beginnt mit den gewählten Titeln');
  await fach(p).getByRole('button', { name: 'Zusammenfügen …' }).click(); await warte(p, 500);
  await modal.getByRole('textbox', { name: 'Name des neuen Titels' }).fill('Beide'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => /zusammengefügt/.test(document.querySelector('.toast-stack').innerText), null, { timeout: 40000 }).catch(() => undefined); await warte(p, 600);
  ok((await namen(p)).length === anzahl - 1 && (await namen(p))[0] === 'Beide', `Titel zusammenfügen: Enter fügt zusammen (${(await namen(p))[0]})`);
  await ctx.close();
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
