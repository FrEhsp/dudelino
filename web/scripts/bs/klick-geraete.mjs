// Geräte und Bedienung nach der Audit-Schleife Runde 1 (Blickwinkel „geraete“ und „tempo“): Handy-Browser ohne Weg zur
// SD-Karte (G1), Hauptknopf bei wenig Höhe (G2), Neuladen auf Unterebenen (G3), Tastatur (G4, G5, G7, GG6), Name im
// Fach beim Neuladen (G6), Tippziele und Schrift am Finger (G8, GG5), Entdecken am Handy (G9, GG3), 320 px (G13),
// Dialoge bei wenig Platz (G14, G15), Ringe (G16), weniger Bewegung (GG4), Startskript (P7), Klick nach dem Schließen (P8).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-geraete.mjs   (nur einige: NUR=G1,P8)
import { readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);
const w = (p, ms = 400) => p.waitForTimeout(ms);
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

/** Eine Seite mit Mias Box (oder ohne SD-Karte). */
async function neu({ w: breit = 1366, h: hoch = 768, karte = true, touch = false, handy = false, ua, hash = '', dunkel = false, wenigBewegung = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: breit, height: hoch }, deviceScaleFactor: 1, hasTouch: touch, isMobile: handy, colorScheme: dunkel ? 'dark' : 'light',
    reducedMotion: wenigBewegung ? 'reduce' : 'no-preference', serviceWorkers: 'block', ...(ua ? { userAgent: ua } : {}),
  });
  if (karte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; ok(false, `Seitenfehler: ${e.message}`); });
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html${hash}`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await w(p, 600);
  return { ctx, p };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const neuLaden = async (p) => { await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 1500); };
/** Der lila Knopf der obersten Ebene ganz im Fenster und nicht verdeckt? */
const lilaSichtbar = (p) => p.evaluate(() => {
  const oben = [...document.querySelectorAll('.modal-content')].at(-1) ?? [...document.querySelectorAll('.nav-page:not([hidden])')].at(-1) ?? document.body;
  return [...oben.querySelectorAll('.btn-primary')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => {
    const r = b.getBoundingClientRect();
    const e = r.bottom <= innerHeight ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return { t: (b.innerText || b.getAttribute('aria-label') || '').trim(), y: Math.round(r.bottom), sichtbar: !!e && (b.contains(e) || e.contains(b)) };
  });
});
// Der Vorlesename einer Kachel, geglättet wie in fokus(): „11 Titel“ steht dort mit festem Leerzeichen.
const kachelName = async (p, n) => ((await p.locator('.shelf-card').nth(n).getAttribute('aria-label')) ?? '?').trim().replace(/\s+/g, ' ').slice(0, 40);
const fokus = (p) => p.evaluate(() => { const a = document.activeElement; return `${a?.tagName} ${(a?.getAttribute('aria-label') || a?.innerText || a?.value || '').trim().replace(/\s+/g, ' ').slice(0, 40)}`; });

try {
  // ---- G1: Handy-Browser, kein Weg zur SD-Karte: gesperrte Zeilen statt Knöpfe, die nichts tun.
  if (teil('G1')) {
    const { ctx, p } = await neu({ w: 390, h: 844, karte: false, touch: true, handy: true, ua: ANDROID });
    await p.locator('.view-switcher-bar').getByRole('button', { name: /Werkstatt/ }).tap(); await w(p, 800);
    const aus = async (titel, wo = '.werkstatt') => p.locator(`${wo} .list-group-item`).filter({ hasText: titel }).first().evaluate((b) => b.disabled || b.classList.contains('disabled-row'));
    ok(await aus('Systemansagen'), 'G1: „Systemansagen“ im Handy-Browser grau');
    ok(await aus('SD-Karte prüfen'), 'G1: „SD-Karte prüfen“ weiter grau');
    ok(!(await aus('Box einstellen')), 'G1: „Box einstellen“ bleibt offen');
    ok(await aus('Sichern und umziehen'), 'G1: „Sichern und umziehen“ grau, statt einer Seite mit lauter grauen Zeilen');
    await p.goto(`${server.url}bootstrap.html#/werkstatt/ansagen`); await w(p, 1500);
    const seite = (await p.locator('.nav-page').last().innerText()).replace(/\s+/g, ' ');
    ok(/SD-Karte im Handy-Browser nicht möglich/.test(seite) && !/SD-Karte öffnen/.test(seite), `G1: Systemansagen nennt den Zustand statt „SD-Karte öffnen …“ (${seite.slice(0, 80)})`);
    await ctx.close();
  }

  // ---- G2: bei 914x412 der Hauptknopf ohne Rollen.
  if (teil('G2')) {
    for (const modus of ['tastenzettel', 'tastensticker', 'teile', 'leser']) {
      const { ctx, p } = await neu({ w: 914, h: 412 });
      await zeige(p, modus); await w(p, 1500);
      const l = await lilaSichtbar(p);
      ok(l.length > 0 && l.every((x) => x.sichtbar), `G2: ${modus} bei 914x412, lila Knopf sichtbar (${JSON.stringify(l)})`);
      await ctx.close();
    }
  }

  // ---- G3: Neuladen behält Hilfe-Thema, Entdecken-Eintrag und das Fach unter „Karte einrichten“.
  if (teil('G3')) {
    const { ctx, p } = await neu();
    await p.keyboard.press('F1'); await w(p, 1200);
    const thema = p.locator('.nav-page').last().locator('.list-group-item').first();
    await thema.click(); await w(p, 800);
    const text = async () => (await p.locator('.nav-page:not([hidden])').last().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120);
    const vorher = await text();
    const h1 = await p.evaluate(() => location.hash);
    ok(/^#\/hilfe\/.+/.test(h1), `G3: Hilfe-Thema hat eine eigene Adresse (${h1})`);
    await neuLaden(p);
    const nachher = await text();
    ok(nachher === vorher && (await p.evaluate(() => location.hash)) === h1, `G3: nach Neuladen steht dieselbe Hilfe-Seite (${nachher.slice(0, 60)})`);
    await p.goto(`${server.url}bootstrap.html#/entdecken`); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 2500);
    await p.locator('.quelle-kachel').first().click(); await w(p, 1500);
    const h2 = await p.evaluate(() => location.hash);
    ok(/^#\/entdecken\/.+/.test(h2), `G3: Entdecken-Eintrag hat eine eigene Adresse (${h2})`);
    await neuLaden(p); await w(p, 1000);
    ok((await p.locator('.nav-page:not([hidden])').count()) > 0 && (await p.evaluate(() => location.hash)) === h2, 'G3: nach Neuladen ist der Eintrag wieder offen');
    await p.goto(`${server.url}bootstrap.html#/karte/03`); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 2500);
    await neuLaden(p); await w(p, 1000);
    ok((await p.locator('.modal-content').count()) > 0, 'G3: #/karte/03 öffnet „Karte einrichten“');
    await p.keyboard.press('Escape'); await w(p, 800);
    ok(await p.locator('.split-sidebar input').first().isVisible().catch(() => false), 'G3: darunter ist das Fach 03 offen');
    await ctx.close();
  }

  // ---- G4: Pfeile in Auswahlgruppen und im Regal, Pos1/Ende im Menü.
  if (teil('G4')) {
    const { ctx, p } = await neu();
    await zeige(p, 'stickerteil', 'aussehen'); await w(p, 1500);
    const radios = p.locator('.look-wahl [role=radio]');
    const tabs = await radios.evaluateAll((e) => e.map((b) => b.tabIndex));
    ok(tabs.filter((t) => t === 0).length === 1, `G4: Aussehen ist ein Tab-Halt (${tabs.join(',')})`);
    const vorher = await p.locator('.look-wahl [role=radio][aria-checked=true]').innerText();
    await p.locator('.look-wahl [role=radio][aria-checked=true]').focus();
    await p.keyboard.press('ArrowRight'); await w(p, 300);
    const nachher = await p.locator('.look-wahl [role=radio][aria-checked=true]').innerText();
    ok(vorher !== nachher, `G4: Pfeil rechts wechselt das Aussehen (${vorher.trim()} → ${nachher.trim()})`);
    await p.keyboard.press('ArrowLeft'); await w(p, 300);
    await p.goto(`${server.url}bootstrap.html`); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 1200);
    await p.locator('.shelf-card').first().focus();
    await p.keyboard.press('ArrowRight'); await w(p, 150);
    ok((await fokus(p)) === `BUTTON ${await kachelName(p, 1)}`, `G4: Pfeil rechts im Regal zur zweiten Kachel (${await fokus(p)})`);
    const spalten = await p.evaluate(() => { const t = [...document.querySelectorAll('.shelf-card')].map((b) => Math.round(b.getBoundingClientRect().top)); return t.filter((x) => x === t[0]).length; });
    await p.keyboard.press('ArrowDown'); await w(p, 150);
    const lage = await p.evaluate(() => { const r = [...document.querySelectorAll('.shelf-card')][1].getBoundingClientRect(), f = document.activeElement.getBoundingClientRect(); return { links: Math.round(f.left - r.left), tiefer: f.top >= r.bottom }; });
    ok((await fokus(p)) === `BUTTON ${await kachelName(p, 1 + spalten)}` && lage.links === 0 && lage.tiefer, `G4: Pfeil runter eine Reihe weiter (${spalten} Spalten, ${await fokus(p)})`);
    await p.getByRole('button', { name: 'Hauptmenü' }).first().click(); await w(p, 300);
    const punkte = p.locator('.dropdown-menu.show .dropdown-item:not(:disabled)');
    await p.keyboard.press('End');
    ok((await fokus(p)) === `BUTTON ${(await punkte.last().innerText()).trim().replace(/\s+/g, ' ').slice(0, 40)}`, `G4: Ende im Menü zum letzten Eintrag (${await fokus(p)})`);
    await p.keyboard.press('Home');
    ok((await fokus(p)) === `BUTTON ${(await punkte.first().innerText()).trim().replace(/\s+/g, ' ').slice(0, 40)}`, `G4: Pos1 im Menü zum ersten Eintrag (${await fokus(p)})`);
    await p.keyboard.press('Escape');
    await ctx.close();
  }

  // ---- G5: Fokus in „Firmware aufspielen“ nie unter der festen Leiste.
  if (teil('G5')) {
    const { ctx, p } = await neu();
    await zeige(p, 'firmware'); await w(p, 1500);
    let verdeckt = [];
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press('Tab'); await w(p, 80);
      const r = await p.evaluate(() => {
        const a = document.activeElement; const nav = a?.closest('.fw-nav') ? null : document.querySelector('.fw-nav');
        if (!a || !nav || a === document.body) return null;
        const r = a.getBoundingClientRect(), n = nav.getBoundingClientRect();
        return r.height > 0 && r.bottom > n.top + 1 && r.top < n.bottom ? (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 40) : null;
      });
      if (r) verdeckt.push(r);
    }
    ok(!verdeckt.length, `G5: kein Element mit Fokus unter der Fußleiste (${verdeckt.join(' | ')})`);
    await ctx.close();
  }

  // ---- G6: getippter Name: Neu laden speichert ihn und der Browser fragt kurz, bis er auf der SD-Karte ist; nach Enter
  // bleibt der Fokus im Feld. (Die Probe-Karte lebt nur bis zum Neuladen: geprüft wird mit „Bleiben“ in der Frage.)
  if (teil('G6')) {
    const { ctx, p } = await neu({ hash: '#/ordner/03' });
    await w(p, 1000);
    let gefragt = false;
    p.on('dialog', (d) => { gefragt = d.type() === 'beforeunload'; setTimeout(() => void d.dismiss(), 1000); });
    const feld = p.locator('.split-sidebar input').first();
    await feld.click(); await p.keyboard.press('Control+a'); await p.keyboard.type('Zappel NEU'); await w(p, 300);
    await p.reload({ timeout: 4000 }).catch(() => undefined);
    await w(p, 1000);
    ok(gefragt, 'G6: Neu laden mit getipptem Namen fragt nach');
    ok((await p.locator('.shelf-card', { hasText: 'Zappel NEU' }).count()) > 0, 'G6: der getippte Name ist dabei gespeichert');
    await feld.fill('Zappel ZWEI'); await p.keyboard.press('Enter'); await w(p, 1200);
    ok((await fokus(p)).startsWith('INPUT'), `G6: nach Enter bleibt der Fokus im Feld (${await fokus(p)})`);
    gefragt = false;
    await p.reload({ timeout: 4000 }).catch(() => undefined);
    await w(p, 800);
    ok(!gefragt, 'G6: ohne Getipptes fragt Neu laden nicht');
    await ctx.close();
  }

  // ---- G7: Enter in der Regal-Suche öffnet den ersten Treffer.
  if (teil('G7')) {
    const { ctx, p } = await neu();
    await p.keyboard.press('Control+f'); await w(p, 400);
    await p.keyboard.type('Zappel'); await w(p, 500);
    await p.keyboard.press('Enter'); await w(p, 900);
    ok(await p.locator('.split-sidebar input').first().isVisible().catch(() => false), `G7: Enter öffnet den Treffer (${await p.evaluate(() => location.hash)})`);
    await ctx.close();
  }

  // ---- G8, GG5: am Finger 44 px Tippfläche und 16 px Schrift in Feldern.
  if (teil('G8')) {
    // Am Finger-Gerät (Handy-Browser) gibt es keine SD-Karte: Seiten, die keine brauchen.
    // „Drucker einrichten“ hat seit GTK 0.4.56 nur noch Zahlenfelder; ein Text-Link ohne SD-Karte steht auf „Tasten beschriften“.
    const { ctx, p } = await neu({ w: 390, h: 844, touch: true, karte: false });
    await zeige(p, 'tastenzettel'); await w(p, 1200);
    const flaeche = await p.evaluate(() => {
      const b = [...document.querySelectorAll('.modal-content .btn-link, .nav-page .btn-link')].find((x) => x.getBoundingClientRect().width > 0);
      if (!b) return null;
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const trifft = (dy) => { const e = document.elementFromPoint(x, y + dy); return !!e && (e === b || b.contains(e)); };
      return { h: Math.round(r.height), oben: trifft(-21), unten: trifft(21) };
    });
    ok(flaeche && flaeche.oben && flaeche.unten, `G8: Text-Link im Dialog trifft auf 44 px Höhe (${JSON.stringify(flaeche)})`);
    await p.keyboard.press('Escape'); await w(p, 400);
    await zeige(p, 'tastenzettel'); await w(p, 1000);
    const fs = await p.locator('.nav-page .entry-row input').last().evaluate((i) => getComputedStyle(i).fontSize);
    ok(fs === '16px', `GG5: Feld in einer Zeile am Finger mit 16 px Schrift (${fs})`);
    await ctx.close();
  }

  // ---- G9, GG3: Entdecken am Handy: „Ansehen“ ohne Rollen, lange Wörter brechen um.
  if (teil('G9')) {
    for (const [b, h] of [[390, 844], [360, 640]]) {
      const { ctx, p } = await neu({ w: b, h, touch: true, karte: false });
      await zeige(p, 'entdecken'); await w(p, 3000);
      const l = (await lilaSichtbar(p)).filter((x) => x.t === 'Ansehen');
      ok(l.length === 1 && l[0].sichtbar, `G9: ${b}x${h} „Ansehen“ des Tipps ohne Rollen sichtbar (${JSON.stringify(l)})`);
      if (b === 390) {
        const zuBreit = await p.evaluate(() => [...document.querySelectorAll('.quelle-kachel-titel')].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent));
        ok(!zuBreit.length, `GG3: keine Kacheltitel breiter als die Kachel (${zuBreit.slice(0, 4).join(' | ')})`);
      }
      await ctx.close();
    }
  }

  // ---- G13: vier Reiter passen bei 320 px.
  if (teil('G13')) {
    const { ctx, p } = await neu({ w: 320, h: 568 });
    const raus = await p.evaluate(() => [...document.querySelectorAll('.view-switcher-bar .btn')].filter((b) => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect().right > innerWidth || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.innerText.trim()));
    ok(!raus.length, `G13: bei 320 px ragt kein Reiter hinaus (${raus.join(', ')})`);
    await ctx.close();
  }

  // ---- G14, G15: Fußzeile am Handy in einer Zeile; „Sticker anpassen“ quer ohne Rollen zur Vorschau.
  if (teil('G14')) {
    const { ctx, p } = await neu({ w: 390, h: 844 });
    await zeige(p, 'sitztes', 'streifen'); await w(p, 1500);
    const zeilen = await p.evaluate(() => new Set([...document.querySelectorAll('.modal-content:last-of-type .modal-footer .btn')].map((b) => Math.round(b.getBoundingClientRect().top))).size);
    ok(zeilen === 1, `G14: „Weißer Streifen“ öffnet einen Dialog mit Knöpfen in einer Zeile (${zeilen} Zeilen)`);
    await ctx.close();
  }
  if (teil('G15')) {
    const { ctx, p } = await neu({ w: 914, h: 412 });
    await zeige(p, 'stickerpapier', 'round-30'); await w(p, 800);
    await zeige(p, 'anpassen', '1'); await w(p, 2000);
    const r = await p.evaluate(() => { const b = document.querySelector('.modal-body').getBoundingClientRect(); const v = document.querySelector('.anpassen-vorschau canvas').getBoundingClientRect(); return { body: Math.round(b.bottom), bild: Math.round(v.bottom) }; });
    ok(r.bild <= r.body, `G15: Vorschau passt bei 914x412 in den Dialog (${JSON.stringify(r)})`);
    await ctx.close();
  }

  // ---- G16, GG4, GG6: Ring statt Fläche, weniger Bewegung, Kürzel des Blatts.
  if (teil('G16')) {
    for (const dunkel of [false, true]) {
      const { ctx, p } = await neu({ dunkel });
      await zeige(p, 'spezial', 'neu'); await w(p, 1500);
      const s = await p.locator('.form-check-input[type=radio]:not(:checked)').first().evaluate((i) => ({ bg: getComputedStyle(i).backgroundColor, ring: getComputedStyle(i).boxShadow }));
      ok(/inset/.test(s.ring) && /rgba\(0, 0, 0, 0\)|transparent/.test(s.bg), `G16: leerer Punkt ist ein Ring (${dunkel ? 'dunkel' : 'hell'}: ${JSON.stringify(s)})`);
      await ctx.close();
    }
  }
  if (teil('GG4')) {
    const { ctx, p } = await neu({ wenigBewegung: true });
    await zeige(p, 'kuerzel'); await w(p, 600);
    const anim = await p.evaluate(() => getComputedStyle(document.querySelector('.modal-dialog')).animationName);
    ok(anim === 'none', `GG4: Dialog ohne Bewegung bei „Bewegung reduzieren“ (${anim})`);
    const text = await p.locator('.modal-content').innerText();
    ok(/Sticker-Blatt\s[\s\S]*Sticker verschieben/.test(text) && /beim Verschieben ablegen/.test(text) && /Verschieben abbrechen/.test(text), 'GG6: Tastenkürzel nennen die Tasten des Sticker-Blatts');
    for (const [b, h] of [[1024, 768], [1366, 768], [1440, 900], [2000, 1250]]) {
      await p.setViewportSize({ width: b, height: h }); await w(p, 300);
      const r = await p.evaluate(() => { const m = document.querySelector('.modal-body'); return { rollt: m.scrollHeight - m.clientHeight, eng: [...m.querySelectorAll('.row-item')].filter((z) => { const g = document.createRange(); g.selectNodeContents(z.querySelector('.row-text')); return g.getBoundingClientRect().right > z.querySelector('.row-suffix').getBoundingClientRect().left; }).length }; });
      ok(r.rollt <= 0 && r.eng === 0, `Rest 11: Tastenkürzel bei ${b}x${h} ganz zu sehen (rollt ${r.rollt}, überlappt ${r.eng})`);
    }
    await ctx.close();
  }

  // ---- P7: der Start lädt Entdecken nicht mit; die Symbolschrift ist nicht im Build.
  if (teil('P7')) {
    const geladen = [];
    const { ctx, p } = await neu();
    p.on('request', (r) => geladen.push(r.url()));
    await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 1500);
    const js = await p.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\.js$/.test(n)));
    const eigen = readdirSync(new URL(`file://${dist}/assets/`)).some((f) => /^entdecken-[^/]*\.js$/.test(f));
    ok(eigen && !js.some((n) => /\/entdecken-[^/]*\.js$/.test(n)), `P7: Entdecken ist ein eigener Teil, der Start lädt ihn nicht (${js.map((n) => n.split('/').pop()).join(', ')})`);
    await zeige(p, 'entdecken'); await w(p, 2500);
    ok((await p.locator('.quelle-kachel').count()) > 0, 'P7: Entdecken lädt mit seinem Reiter');
    const woff = readdirSync(new URL(`file://${dist}/assets/`)).filter((f) => /bootstrap-icons.*\.woff2?$/.test(f));
    ok(!woff.length, `P7: keine Symbolschrift im Build (${woff.join(', ')})`);
    await ctx.close();
  }

  // ---- P8: ein neuer Klick gleich nach dem Schließen öffnet das Fach; der zweite eines Doppelklicks nicht.
  if (teil('P8')) {
    const { ctx, p } = await neu();
    const kachel = (n) => p.locator('.shelf-card').nth(n);
    await kachel(0).click(); await w(p, 900);
    await p.keyboard.press('Escape');
    await kachel(2).click();
    await w(p, 600);
    const offen = await p.evaluate(() => location.hash);
    const soll = await kachel(2).getAttribute('aria-label');
    ok(offen === `#/ordner/${soll?.slice(0, 2)}`, `P8: Klick gleich nach Escape öffnet das Fach (${offen}, erwartet ${soll?.slice(0, 2)})`);
    // Doppelklick auf eine Kachel: das Fach geht auf, der zweite Klick trifft nichts anderes.
    await p.keyboard.press('Escape'); await w(p, 900);
    const b = await kachel(5).boundingBox();
    await p.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2); await w(p, 900);
    const nach = await p.evaluate(() => location.hash);
    const ziel = (await kachel(5).getAttribute('aria-label'))?.slice(0, 2);
    ok(nach === `#/ordner/${ziel}`, `P8: Doppelklick öffnet nur das eine Fach (${nach}, erwartet ${ziel})`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close?.();
}
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
