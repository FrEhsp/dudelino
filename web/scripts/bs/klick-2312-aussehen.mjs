// Aussehen, Zugang und Texte (Prüfung 23.12.2026: zugang Z1, Z3, Z7 bis Z11, handy 1, 4, 7, einstieg B2, B4, 9, 12, 13) im
// FERTIGEN Bau. Nichts geht ins Netz.
//   DIST=/tmp/bs-x BENCH_CARD=mia BILDER=/tmp/bilder NUR=menue,halt node scripts/bs/klick-2312-aussehen.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const DIST = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const BILDER = process.env.BILDER, NUR = process.env.NUR?.split(',');
if (BILDER) mkdirSync(BILDER, { recursive: true });
const HANDY = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'; // sonst gilt der Finger als Handy ohne SD-Karte
const karte = await ensureCard();
const server = await serve(DIST, { card: karte.card, imp: karte.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; };
const w = (p, ms = 400) => p.waitForTimeout(ms);
const zeige = async (p, n, a = '') => { await p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]); await w(p, 900); };
const foto = (p, n) => (BILDER ? p.screenshot({ path: `${BILDER}/${n}.png` }) : undefined);

/** `mit`: mit SD-Karte; sonst die Startseite, mit `handy` wie am Android-Handy (kein Ordnerzugriff). */
async function neu({ b = 1366, h = 768, mit = true, handy = false, dunkel = false, forced = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: b, height: h }, hasTouch: handy || b < 900, colorScheme: dunkel ? 'dark' : 'light', forcedColors: forced ? 'active' : 'none', serviceWorkers: 'block', ...(handy ? { userAgent: HANDY, isMobile: true } : { userAgent: WINDOWS }) });
  await ctx.route((u) => !u.href.startsWith(server.url), (r) => r.abort());
  if (mit) await ctx.addInitScript(PROBE);
  if (handy) await ctx.addInitScript(() => { delete window.showSaveFilePicker; delete window.showDirectoryPicker; delete window.showOpenFilePicker; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (!/sandboxed|serviceWorker/.test(e.message)) ok(false, 'Fehler auf der Seite', e.message); });
  if (mit) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (mit) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await w(p, 700);
  return { ctx, p };
}
/** Im Browser: Farben wie gezeichnet (über alle Hintergründe darunter gelegt) und ihr Kontrast. */
const FARBE = () => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (f) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = f; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const ueber = (o, u) => [0, 1, 2].map((i) => o[i] * o[3] + u[i] * (1 - o[3])).concat(1);
  const grund = (el) => { const l = []; for (let e = el; e; e = e.parentElement) { const f = rgba(getComputedStyle(e).backgroundColor); l.push(f); if (f[3] > 0.99) break; } return l.reverse().reduce((u, o) => ueber(o, u), [255, 255, 255, 1]); };
  const hell = (f) => [0.2126, 0.7152, 0.0722].reduce((n, k, i) => { const v = f[i] / 255; return n + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const kontrast = (a, b) => { const [x, y] = [hell(a), hell(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
  window.__f = { rgba, ueber, grund, kontrast };
};
const texte = (p, muster) => p.evaluate((m) => document.body.innerText.match(new RegExp(m, 'g')) ?? [], muster);

const FAELLE = {
  // Z1: „Kontrastdesign“ in Windows: der Browser wirft Schatten und Hintergründe weg.
  kontrast: async () => {
    const { ctx, p } = await neu({ forced: true });
    await p.evaluate(FARBE);
    for (const s of ['regal', 'fach', 'sticker', 'werkstatt', 'einstellungen']) {
      await zeige(p, s, s === 'fach' ? '3' : '');
      const r = await p.evaluate(() => {
        const da = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height && b.bottom > 0 && b.top < innerHeight; };
        const symbole = [...document.querySelectorAll('.bi')].filter(da).filter((e) => { const b = getComputedStyle(e, '::before').backgroundColor; return b === 'rgba(0, 0, 0, 0)' || __f.kontrast(__f.rgba(b), __f.grund(e.parentElement)) < 3; });
        const knopf = [...document.querySelectorAll('.app-body button:not(:disabled), .nav-page button:not(:disabled)')].find((e) => da(e) && !e.closest('[hidden], [inert]'));
        return { symbole: symbole.length, von: [...document.querySelectorAll('.bi')].filter(da).length, knopf: !!knopf };
      });
      ok(r.von > 0 && !r.symbole, `Kontrastdesign, ${s}: alle ${r.von} Symbole zu sehen`, r);
      await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
      const u = await p.evaluate(() => { const e = document.activeElement, st = getComputedStyle(e); return { was: e.className, art: st.outlineStyle, breit: parseFloat(st.outlineWidth) }; });
      ok(u.art !== 'none' && u.breit >= 2, `Kontrastdesign, ${s}: Fokus als Umriss`, u);
      await foto(p, `kontrast-${s}`);
    }
    await zeige(p, 'karte', '3');
    const eng = await p.evaluate(() => [...document.querySelectorAll('select')].filter((s) => s.getBoundingClientRect().width).map((s) => { const k = s.cloneNode(false); k.append(s.selectedOptions[0].cloneNode(true)); k.style.cssText = 'position:absolute;visibility:hidden;width:auto'; s.parentElement.append(k); const zu = k.getBoundingClientRect().width - s.getBoundingClientRect().width; k.remove(); return { text: s.selectedOptions[0].text, zu: Math.round(zu) }; }).filter((x) => x.zu > 1));
    ok(!eng.length, 'Kontrastdesign: Auswahlfelder zeigen ihren ganzen Text', eng);
    await ctx.close();
  },
  // Z3, Z8: Ring, Schalter „aus“ und Platzhalter.
  farben: async () => {
    for (const dunkel of [false, true]) {
      const { ctx, p } = await neu({ dunkel }), n = dunkel ? 'dunkel' : 'hell';
      await p.evaluate(FARBE);
      await zeige(p, 'einstellungen');
      const r = await p.evaluate(() => {
        const { rgba, ueber, grund, kontrast } = window.__f;
        const s = [...document.querySelectorAll('.form-switch .form-check-input:not(:checked)')].find((e) => e.getBoundingClientRect().width);
        const unten = grund(s.parentElement), bahn = ueber(rgba(getComputedStyle(s).backgroundColor), unten);
        const probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--adw-focus)';
        const f = rgba(getComputedStyle(probe).color); probe.remove();
        const ring = (g) => kontrast(ueber(f, g), g);
        return { schalter: kontrast(bahn, unten), ring: ring(unten), ringLeiste: ring(grund(document.querySelector('.headerbar') ?? document.body)) };
      });
      ok(r.schalter >= 3, `${n}: Schalter „aus“ ${r.schalter} zu 1`);
      ok(Math.min(r.ring, r.ringLeiste) >= 3, `${n}: Fokusring ${r.ring} und ${r.ringLeiste} zu 1`);
      await zeige(p, 'sticker');
      const pl = await p.evaluate(() => { const { rgba, ueber, grund, kontrast } = window.__f; const i = [...document.querySelectorAll('input[placeholder]')].find((e) => e.getBoundingClientRect().width); const g = grund(i); return kontrast(ueber(rgba(getComputedStyle(i, '::placeholder').color), g), g); });
      ok(pl >= 4.5, `${n}: Platzhalter ${pl} zu 1`);
      await ctx.close();
    }
  },
  // Z7: „Entdecken“: ein Halt für Tab je Reihe, darin Pfeile.
  halt: async () => {
    const { ctx, p } = await neu();
    await p.getByRole('tab', { name: 'Entdecken' }).or(p.getByRole('button', { name: 'Entdecken' })).first().click();
    await p.locator('.quelle-reihe-band').first().waitFor({ timeout: 20000 }); await w(p, 600);
    const r = await p.evaluate(() => [...document.querySelectorAll('.quelle-reihe-band')].map((b) => [...b.children].filter((k) => k.tabIndex >= 0).length));
    ok(r.length > 3 && r.every((n) => n === 1), `Entdecken: ein Halt je Reihe (${r.length} Reihen)`, r);
    const wo = () => p.evaluate(() => { const b = document.querySelector('.quelle-reihe-band'); return [[...b.children].indexOf(document.activeElement), b.children.length, [...b.children].filter((k) => k.tabIndex >= 0).length]; });
    await p.locator('.quelle-reihe-band > *').first().focus();
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
    let x = await wo(); ok(x[0] === 2 && x[2] === 1, 'Entdecken: Pfeil rechts geht weiter', x);
    await p.keyboard.press('End'); x = await wo(); ok(x[0] === x[1] - 1, 'Entdecken: Ende springt zur letzten Kachel', x);
    await p.keyboard.press('Home'); x = await wo(); ok(x[0] === 0, 'Entdecken: Pos1 springt zur ersten', x);
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('Tab');
    x = await wo(); ok(x[0] === -1, 'Entdecken: Tab verlässt die Reihe', x);
    await p.keyboard.press('Shift+Tab'); x = await wo(); ok(x[0] === 1, 'Entdecken: zurück auf dieselbe Kachel', x);
    await ctx.close();
  },
  // Z9: Titel und Interpret im Regal auf breiten Fenstern lesbar.
  regal: async () => {
    const { ctx, p } = await neu({ b: 2560, h: 1440 });
    for (const [b, h] of [[1920, 1080], [2560, 1440]]) {
      await p.setViewportSize({ width: b, height: h }); await zeige(p, 'regal');
      const r = await p.evaluate(() => [...document.querySelectorAll('.shelf-card')].flatMap((k) => [...k.querySelectorAll('*')].filter((e) => !e.children.length && e.textContent.trim() && getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)));
      const eng = await p.evaluate(() => [...document.querySelectorAll('.shelf-card')].filter((k) => /Titel · .*Min\./.test(k.innerText)).map((k) => { const t = document.createTreeWalker(k, NodeFilter.SHOW_TEXT); const hoch = []; for (let n; (n = t.nextNode()); ) if (/Titel · /.test(n.data)) { const g = document.createRange(); g.selectNodeContents(n.parentElement); hoch.push(new Set([...g.getClientRects()].map((q) => Math.round(q.top))).size); } return Math.max(0, ...hoch); }).filter((n) => n > 1).length);
      ok(!r.length && !eng, `Regal ${b}: nichts abgeschnitten, „n Titel · Zeit“ in einer Zeile`, { r, eng });
      await foto(p, `regal-${b}`);
    }
    await ctx.close();
  },
  // Z10, einstieg 12: die drei Schritte der Startseite untereinander.
  start: async () => {
    const { ctx, p } = await neu({ mit: false });
    for (const [b, h] of [[390, 844], [1024, 768], [1366, 768], [1920, 1080], [2560, 1440]]) {
      await p.setViewportSize({ width: b, height: h }); await w(p, 300);
      const r = await p.evaluate(() => { const s = [...document.querySelectorAll('.start-links li')].map((e) => e.getBoundingClientRect()); const k = document.querySelector('.start-knoepfe .btn-primary').getBoundingClientRect(); return { zeilen: s.map((q) => Math.round(q.top)), links: new Set(s.map((q) => Math.round(q.left))).size, knopf: k.bottom <= innerHeight }; });
      ok(new Set(r.zeilen).size === 3 && r.links === 1 && r.knopf, `Startseite ${b}: drei Schritte untereinander, der Knopf im Bild`, r);
      await foto(p, `start-${b}`);
    }
    await ctx.close();
  },
  // Z11: das Logo nennt, was dort steht; Nummern der Sticker-Liste einmal.
  namen: async () => {
    const { ctx, p } = await neu();
    ok(await p.getByRole('button', { name: /^Dudelino für TonUINO/ }).count() === 1, 'Logo heißt für Vorleser wie zu sehen');
    ok(await p.getByRole('button', { name: 'Meine Box', exact: true }).or(p.getByRole('tab', { name: 'Meine Box', exact: true })).count() === 1, '„Meine Box“ heißt nur der Reiter');
    await zeige(p, 'sticker');
    const baum = await p.locator('body').ariaSnapshot();
    ok(!/(\d\d) ?\1 /.test(baum), 'Sticker-Liste: Nummer nur einmal vorgelesen', /.*(\d\d) ?\1 .*/.exec(baum)?.[0]);
    await ctx.close();
  },
  // handy 1: Menüs am Handy als Blatt von unten: alle Einträge ganz zu sehen und zu treffen.
  menue: async () => {
    const { ctx, p } = await neu({ b: 390, h: 844 });
    const lage = () => p.evaluate(() => { const m = document.querySelector('.dropdown-menu.show'); if (!m) return null; const e = [...m.querySelectorAll('.dropdown-item')]; return { von: e.length, da: e.filter((x) => { const b = x.getBoundingClientRect(); return [b.top + 3, b.bottom - 3].every((y) => m.contains(document.elementFromPoint(b.left + b.width / 2, y)) && y > 0 && y < innerHeight); }).length }; });
    for (const [b, h] of [[360, 640], [390, 844], [844, 390]]) {
      await p.setViewportSize({ width: b, height: h }); await zeige(p, 'fach', '3');
      const knoepfe = p.locator('.titel-zeile [aria-label^="Mehr zu"]'), n = await knoepfe.count(), schlecht = [];
      for (let i = 0; i < n; i += 3) {
        await knoepfe.nth(i).scrollIntoViewIfNeeded(); await knoepfe.nth(i).click(); await w(p, 200);
        const l = await lage();
        if (!l || l.da < l.von) schlecht.push({ zeile: i + 1, ...l });
        if (i === 0) await foto(p, `menue-${b}`);
        await p.keyboard.press('Escape'); await w(p, 100);
      }
      ok(n > 0 && !schlecht.length, `Menü am Titel bei ${b}x${h}: alle Einträge`, schlecht);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    for (const [s, a, wo] of [['regal', '', '[aria-label="Hauptmenü"]'], ['karte', '3', '.modal .dropdown > button'], ['fach', '3', '[aria-label="Mehr für diesen Ordner"]']]) {
      await zeige(p, s, a);
      const k = p.locator(wo).filter({ visible: true }).first();
      if (!(await k.count())) { ok(false, `${s}: kein Menüknopf ${wo}`); continue; }
      await k.click(); await w(p, 250);
      const l = await lage();
      ok(l && l.da === l.von, `Menü in „${s}“: alle Einträge`, l);
      await foto(p, `menue-${s}`);
      // Ein Tipp daneben schließt nur das Menü; was darunter liegt, bleibt unberührt.
      const vorher = await p.evaluate(() => { window.__klick = 0; if (!window.__hoert) window.__hoert = document.addEventListener('click', (e) => { if (!e.target.closest('.dropdown, .dropdown-menu')) window.__klick++; }, true) ?? true; return location.hash + document.querySelectorAll('.modal').length; });
      await p.mouse.click(200, 120); await w(p, 300);
      ok(!(await lage()) && await p.evaluate(() => window.__klick) === 0 && await p.evaluate(() => location.hash + document.querySelectorAll('.modal').length) === vorher, `Menü in „${s}“: ein Tipp daneben schließt nur das Menü`);
      ok(await k.evaluate((e) => document.activeElement === e), `Menü in „${s}“: der Fokus ist zurück am Knopf`);
      if (s === 'karte') { await p.keyboard.press('Escape'); await w(p, 700); }
    }
    // Ein Eintrag wirkt.
    await p.locator('[aria-label="Hauptmenü"]').filter({ visible: true }).first().click(); await w(p, 200);
    await p.locator('.dropdown-menu.show').getByText('Einstellungen', { exact: true }).click(); await w(p, 700);
    ok(!(await lage()) && await p.getByText('Darstellung', { exact: true }).filter({ visible: true }).count() > 0, 'Ein Eintrag im Blatt öffnet seine Seite');
    await ctx.close();
    // Am Computer bleibt es ein Menü am Knopf.
    const c = await neu();
    await c.p.locator('[aria-label="Hauptmenü"]').filter({ visible: true }).first().click(); await w(c.p, 200);
    ok(await c.p.evaluate(() => !document.querySelector('.dropdown-menu.show').matches('[popover]')), 'Am Computer klappt das Menü am Knopf auf');
    await c.ctx.close();
  },
  // handy 4, einstieg B2, B4: keine App für Android, für den Computer nur Linux.
  app: async () => {
    const { ctx, p } = await neu({ b: 360, h: 800, mit: false, handy: true });
    const VERBOTEN = 'Android-App|App für Android|APK|WebView2|AppImage|Dudelino für Windows|Windows und Linux';
    await zeige(p, 'einstellungen');
    let r = await texte(p, VERBOTEN); ok(!r.length, 'Einstellungen am Handy nennen keine Android-App', r);
    for (const h of ['browser', 'installieren', 'handy', 'datenschutz', 'bedienung']) {
      await zeige(p, 'hilfe', h);
      await p.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; })); await w(p, 200);
      r = await texte(p, VERBOTEN); ok(!r.length, `Hilfe „${h}“ nennt nur, was es gibt`, r);
      if (h === 'handy') {
        // handy 7: der Knopf zu F-Droid passt in die Zeile.
        const breit = await p.evaluate(() => [...document.querySelectorAll('.modal button, .nav-page button')].filter((b) => /F-Droid/.test(b.innerText) && b.getBoundingClientRect().width).map((b) => { const q = b.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right)]; }));
        ok(breit.length > 0 && breit.every(([a, z]) => a >= 0 && z <= 360), 'Hilfe: „TonUINO NFC Tools …“ ganz zu sehen', breit);
      }
    }
    await ctx.close();
  },
  // einstieg 9: ein Wort für die Plätze auf dem Blatt.
  etikett: async () => {
    const { ctx, p } = await neu();
    await zeige(p, 'sticker');
    await p.locator('.angefangen > button').click(); await w(p, 300);
    await p.locator('.angefangen input').fill('3'); await p.keyboard.press('Enter'); await w(p, 500);
    ok((await p.locator('.angefangen > button').innerText()).trim() === 'Ab Etikett 3', 'Knopf „Ab Etikett 3“', await p.locator('.angefangen > button').innerText());
    await p.locator('.angefangen > button').click(); await w(p, 300);
    const r = await texte(p, '[^\\n]*\\bFeld(?:er)?\\b[^\\n]*'); ok(!r.length, 'Sticker drucken: überall „Etikett“', r);
    await ctx.close();
  },
};
try {
  for (const [n, f] of Object.entries(FAELLE)) {
    if (NUR && !NUR.includes(n)) continue;
    console.log(`-- ${n}`);
    try { await f(); } catch (e) { ok(false, n, e.message.slice(0, 300)); }
  }
} finally { await browser.close(); await server.close(); }
console.log(fehler ? `${fehler} Fehler` : 'Alles in Ordnung');
process.exit(fehler ? 1 : 0);
