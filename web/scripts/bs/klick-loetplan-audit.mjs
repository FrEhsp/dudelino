// Lötplan after the audit (echt-1): extras without a full plan are named beside the picture with their plan (L1), they
// get a step of their own (L7) and a sheet of their own in print and PDF; the base wires an extra replaces leave the
// wire list and the speaker step (LG1, TG1); the extra's step has the same wires and levels as the list (L2, LG2, LG3);
// Ctrl+P prints what is on top (L3); the single plan says what to check (L4); print from the vector file (L5); a
// chosen set that does not go together (L6, LG4); arrows while zoomed (L20); sources readable without a mouse (T5, L12);
// the switch without legs (L8); with full plans (DIST built with them): steps from the layer file.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-loetplan-audit.mjs [Fotoordner]
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const fotos = process.argv[2];
const mitGesamt = existsSync(join(dist, 'bs-loetplan/gesamt/gesamtplaene.json'));
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const fehl = (w) => { fehler++; console.log(`FEHL ${w}`); };
const ok = (b, w) => (b ? console.log(`ok   ${w}`) : fehl(w));

async function neu(groesse = [1366, 768]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, acceptDownloads: true });
  await ctx.addInitScript(PROBE);
  await ctx.addInitScript(() => {
    window.__drucke = [];
    window.print = () => {
      const st = document.getElementById('sticker-print-style')?.textContent ?? '';
      const imgs = [...document.querySelectorAll('#sticker-print-root img')].map((i) => [i.naturalWidth, i.naturalHeight]);
      window.__drucke.push({ size: /@page \{ size: ([^;]+);/.exec(st)?.[1] ?? '', imgs });
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => fehl(`Seitenfehler: ${e.message}`));
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  return { p, ctx };
}
const zeige = (p, a) => p.evaluate((a) => window.__bsFoto.zeige('loetplan', a), a);
const w = (p, ms = 400) => p.waitForTimeout(ms);
const baender = (p) => p.locator('.lp-bild .banner-adw').allInnerTexts().then((l) => l.map((t) => t.replace(/\s+/g, ' ')));
const draehte = async (p) => {
  const e = p.locator('.lp-links').getByRole('button', { name: /^Alle Drähte/ });
  if ((await e.getAttribute('aria-expanded')) !== 'true') await e.click();
  await w(p, 200);
  return p.locator('.lp-links .expander-body').last().locator('.row-item').allInnerTexts().then((l) => l.map((t) => t.replace(/\s+/g, ' ')));
};
const schritte = async (p) => {
  await p.getByRole('radio', { name: 'Schritt für Schritt' }).click(); await w(p);
  const out = [];
  for (let i = 0; i < 12; i++) {
    const titel = await p.locator('.lp-schritt .heading').innerText();
    const kasten = await p.locator('.lp-kasten').innerText().catch(() => '');
    const warn = await p.locator('.lp-kasten .lp-draht:not(.frei) .text-warning-adw').count();
    const bild = await p.locator('.lp-plan').getAttribute('data-bild');
    out.push({ titel, kasten, warn, bild });
    const vor = p.getByRole('button', { name: 'Nächster Schritt' });
    if (await vor.isDisabled()) break;
    await vor.click(); await w(p, 250);
  }
  await p.getByRole('radio', { name: 'Ganzer Plan' }).click(); await w(p);
  return out;
};

{ // L1, LG1, L7, C: „Kein Knacken“ without a full plan
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-keine|lsaus'); await w(p, 1200);
  const b = await baender(p);
  ok(b.some((t) => /^Der Lautsprecher hängt am Bauteil gegen das Knacken, siehe Schritt \d+\./.test(t)), `L1: Band „Lautsprecher hängt am Bauteil“ (${b.join(' | ')})`);
  ok(await p.locator('.lp-bild .banner-adw').getByRole('button', { name: 'Plan zeigen' }).count() === 1, 'L1: „Plan zeigen“ am Band');
  const d = await draehte(p);
  ok(!d.some((t) => /^Platine − → Lautsprecher .*Grundplan/.test(t)), 'LG1: „Platine − → Lautsprecher“ des Grundplans fällt weg');
  ok(!d.some((t) => /^Platine \+ → Lautsprecher .*Grundplan/.test(t)), 'LG1: „Platine + → Lautsprecher“ nicht doppelt');
  ok(d.some((t) => /MOSFET 2, Drain .* → Lautsprecher/.test(t)), 'LG1: der Weg über die MOSFETs steht da');
  ok(!d.some((t) => /Franks|\.hpp|\.cpp/.test(t)) && d.every((t) => /·/.test(t)), 'T5/L12: Quelle je Draht sichtbar, ohne Namen und Dateinamen');
  ok(await p.locator('.lp-links .row-item', { hasText: /^Kein Knacken beim Ein- und Ausschalten: Braucht eine selbst gebaute Firmware mit SPKONOFF/ }).count() === 1, 'Hinweis 17.11.: „Kein Knacken“ nennt die Firmware');
  const st = await schritte(p);
  console.log(`     Schritte: ${st.map((s) => s.titel.replace(/^Schritt \d+ von \d+: /, '')).join(' / ')}`);
  const ls = st.find((s) => /: Lautsprecher$/.test(s.titel));
  ok(ls && !/(^|\n)\s*[+−] → Lautsprecher/.test(ls.kasten), `L1: Schritt „Lautsprecher“ ohne direkt angelöteten Lautsprecher (${ls?.kasten.replace(/\n/g, ' | ')})`);
  const ex = st.find((s) => /Kein Knacken/.test(s.titel));
  ok(ex && /extras\/TonUINO-Extra-lsaus-classic-3Tasten/.test(ex.bild ?? ''), `L7: Schritt „Kein Knacken“ zeigt den Einzelplan (${ex?.bild})`);
  ok(ex && /MOSFET 1, Drain/.test(ex.kasten), 'L2: Schritt nimmt die Drähte aus derselben Liste');
  // Print: two sheets (the plan and the single plan), drawn from the vector file (L5).
  await p.evaluate(() => (window.__drucke = []));
  await p.getByRole('button', { name: 'Mehr', exact: true }).click();
  await p.getByText('Drucken …').click();
  await p.waitForFunction(() => window.__drucke.length > 0, null, { timeout: 20000 }).catch(() => {});
  const dr = await p.evaluate(() => window.__drucke[0]);
  ok(dr?.imgs?.length === 2, `L1: Druck mit Einzelplan als zweitem Blatt (${dr?.imgs?.length} Blätter)`);
  ok((dr?.imgs?.[0]?.[0] ?? 0) >= 3000, `L5: Blatt in rund 300 dpi (${dr?.imgs?.[0]?.join('x')})`);
  if (fotos) await p.screenshot({ path: `${fotos}/lsaus-1366.png` });
  // L3: Ctrl+P on the single plan prints the single plan, its menu has print and picture.
  await p.locator('.lp-bild .banner-adw').getByRole('button', { name: 'Plan zeigen' }).click(); await w(p, 1000);
  const anfragen = [];
  p.on('request', (r) => anfragen.push(r.url()));
  await p.evaluate(() => (window.__drucke = []));
  await p.keyboard.press('Control+p');
  await p.waitForFunction(() => window.__drucke.length > 0, null, { timeout: 20000 }).catch(() => {});
  const geholt = anfragen.filter((u) => /bs-loetplan\//.test(u)).map((u) => u.split('/').pop());
  ok(geholt.length > 0 && geholt.every((u) => /TonUINO-Extra-lsaus/.test(u)), `L3: Strg+P druckt den Einzelplan (${geholt.join(', ')})`);
  await p.getByRole('button', { name: 'Mehr zum Plan' }).click();
  const punkte = await p.locator('.dropdown-menu.show .dropdown-item').allInnerTexts();
  ok(['Drucken …', 'Als PDF speichern …', 'Bild speichern …', 'Fritzing-Datei speichern …'].every((x) => punkte.some((y) => y.trim() === x)), `L3: Menü des Einzelplans (${punkte.join(', ')})`);
  await p.keyboard.press('Escape'); await w(p);
  await ctx.close();
}

{ // L2, L4, LG3: „Kein Knacken“ (bis 17.11. „Kopfhörer erkennen“, das ist vorerst raus): step with the list's levels, single plan with the band
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-keine|lsaus'); await w(p, 1200);
  ok(await p.locator('.lp-links .row-item', { hasText: /^Kopfhörer erkennen/ }).count() === 0, '17.11.: „Kopfhörer erkennen“ nicht mehr angeboten');
  const d = await draehte(p);
  const nachsehen = d.filter((t) => /Kein Knacken.* · vor dem Löten nachsehen/.test(t)).length;
  const st = await schritte(p);
  const hp = st.find((s) => /Kein Knacken/.test(s.titel));
  ok(hp && hp.warn === nachsehen, `L2: Schritt markiert ${hp?.warn} Drähte, Liste ${nachsehen}`);
  ok(hp && /MOSFET 2, Drain/.test(hp.kasten) && /Widerstand 330 Ω/.test(hp.kasten), 'L2: alle Drähte des Extras im Schritt');
  await p.locator('.lp-bild .banner-adw').getByRole('button', { name: 'Plan zeigen' }).click(); await w(p, 1000);
  const band = (await p.locator('.lp-einzel .banner-adw').allInnerTexts()).join(' ');
  ok(nachsehen === 0 || new RegExp(nachsehen === 1 ? 'Eine Stelle' : `${nachsehen} Stellen`).test(band), `L4: Einzelplan sagt, was nachzusehen ist (${band.replace(/\n/g, ' ')})`);
  await p.keyboard.press('Escape'); await w(p);
  // L3: Box testen on top: Ctrl+P does not print the Lötplan.
  await p.locator('.lp-links').getByText('Box testen', { exact: true }).click(); await w(p, 800);
  await p.evaluate(() => (window.__drucke = []));
  const anfragen = [];
  p.on('request', (r) => anfragen.push(r.url()));
  await p.keyboard.press('Control+p'); await w(p, 1500);
  ok(!anfragen.some((u) => /bs-loetplan\//.test(u)) && (await p.evaluate(() => window.__drucke.length)) === 0, 'L3: Strg+P auf „Box testen“ druckt nicht den Lötplan');
  await ctx.close();
}

{ // TG1: USB-C socket: no USB cable into the Nano as „geprüft“
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-keine|usbc'); await w(p, 1200);
  const d = await draehte(p);
  ok(!d.some((t) => /USB-Kabel: Netzteil oder Powerbank → USB-Buchse/.test(t)), 'TG1: kein USB-Kabel in den Nano mit USB-C-Buchse');
  await zeige(p, 'frei-5-keine-every|usbc'); await w(p, 1200);
  ok(!(await draehte(p)).some((t) => /USB-Kabel: Netzteil oder Powerbank → USB-Buchse/.test(t)), 'TG1: kein USB-Kabel in den Nano Every mit USB-C-Buchse');
  ok(await p.locator('.lp-links .row-item', { hasText: /^USB-C-Buchse: Die 5 V gehen in den 5V-Pin des Nano Every/ }).count() === 1, 'Hinweis 17.11.: USB-C am Nano Every');
  ok(await p.locator('.lp-links .row-item', { hasText: /^Akku/ }).count() === 0, '17.11.: kein Akku am Nano Every');
  await zeige(p, 'classic-3-keine|'); await w(p, 1200);
  ok((await draehte(p)).some((t) => /USB-Kabel: Netzteil oder Powerbank → USB-Buchse/.test(t)), 'TG1: ohne Extra bleibt das USB-Kabel');
  await ctx.close();
}

{ // L6, LG4: a set that does not go together, and an extra the plan does not show
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-keine|ledtasten+lsaus'); await w(p, 1200);
  const an = await p.locator('.lp-links input[role=switch]:checked').count();
  const lsaus = (await p.locator('.lp-links .row-item', { hasText: 'Kein Knacken' }).first().innerText()).replace(/\n/g, ' ');
  ok(an === 1 && /Nicht zusammen mit: Tasten mit LED/.test(lsaus), `L6: nur was zusammen geht ist an (${an} an; ${lsaus})`);
  ok(await p.locator('.lp-links .row-item', { hasText: /^Nicht im Plan: Kein Knacken/ }).count() === 1, 'L6: ein Satz nennt, was der Plan nicht zeigt');
  await zeige(p, 'classic-3-keine|wecker'); await w(p, 1000);
  ok(await p.locator('.lp-links .row-item', { hasText: /^Nicht im Plan: Wecker-Start/ }).count() === 1, 'LG4: „Nicht im Plan: Wecker-Start“');
  await ctx.close();
}

{ // L8: the switch before the answer: no plan, no sources; „Auswählen“ goes after the answer
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-platine|schalter'); await w(p, 1200);
  await p.evaluate(() => { const w = JSON.parse(localStorage.getItem('tonuino-studio:loetplan')); delete w.schalter; localStorage.setItem('tonuino-studio:loetplan', JSON.stringify(w)); });
  await p.keyboard.press('Escape'); await w(p);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.evaluate(() => window.__bsFoto.zeige('loetplan', '')); await w(p, 1200);
  const teil = p.locator('.lp-links').getByRole('button', { name: /^Ein\/Aus-Schalter/ });
  await teil.click(); await w(p);
  ok(await p.getByRole('button', { name: 'Plan zeigen' }).count() === 0, 'L8: kein „Plan zeigen“ ohne Beinchen');
  const quellen = await p.locator('.lp-links .pref-group-title').allInnerTexts();
  ok(!quellen.some((q) => /Quellen: Ein\/Aus-Schalter/.test(q)), 'L8: keine Quellen für den Schalter ohne Beinchen');
  const wahl = p.locator('.lp-links select').last();
  await wahl.selectOption({ label: '3 Beinchen' }); await w(p, 600);
  const optionen = await p.locator('.lp-links select').last().locator('option').allInnerTexts();
  ok(!optionen.includes('Auswählen'), `L8: „Auswählen“ nach der Antwort weg (${optionen.join(', ')})`);
  await ctx.close();
}

{ // L20 and the phone: arrows while zoomed move the picture; the X of „Auswahl“ at the edge; step title whole
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'classic-3-platine|'); await w(p, 1200);
  await p.getByRole('button', { name: 'Auswahl zeigen' }).click(); await w(p);
  const x = await p.locator('.lp-links .headerbar').getByRole('button', { name: 'Schließen' }).boundingBox();
  ok(x && x.x + x.width > 390 - 20, `L20: X der Auswahl am Rand (${Math.round(x?.x ?? 0)}–${Math.round((x?.x ?? 0) + (x?.width ?? 0))})`);
  await p.keyboard.press('Escape'); await w(p);
  await p.getByRole('radio', { name: 'Schritt für Schritt' }).click(); await w(p);
  for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: 'Nächster Schritt' }).click(); await w(p, 200); }
  const kopf = p.locator('.lp-schritt .heading');
  const breit = await kopf.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis');
  ok(breit, `L10: Schritt-Titel ganz lesbar (${await kopf.innerText()})`);
  const vorher = await kopf.innerText();
  await p.locator('.lp-plan').getByRole('button', { name: 'Größer' }).click(); await w(p, 200);
  await p.locator('.lp-plan .zoom-flaeche').focus();
  await p.keyboard.press('ArrowRight'); await w(p, 300);
  ok(await kopf.innerText() === vorher, 'L20: Pfeil rechts im vergrößerten Bild wechselt den Schritt nicht');
  if (fotos) await p.screenshot({ path: `${fotos}/handy-schritt.png` });
  await ctx.close();
}

if (mitGesamt) { // with full plans: steps from the layer file, and the extra without a full plan as the last step (L7)
  const { p, ctx } = await neu();
  await zeige(p, 'classic-3-keine|ring+lsaus'); await w(p, 1500);
  const st = await schritte(p);
  console.log(`     Schritte: ${st.map((s) => `${s.titel.replace(/^Schritt \d+ von \d+: /, '')} [${s.bild}]`).join(' / ')}`);
  ok(st.length >= 3 && /Kein Knacken/.test(st.at(-1).titel), 'L7: Extra ohne Gesamtplan hat seinen Schritt');
  ok(st.some((s) => /schichten\/.*\.svgz#2$/.test(s.bild ?? '')), 'A: Schritt aus der Schichten-Datei');
  await p.getByRole('radio', { name: 'Schritt für Schritt' }).click(); await w(p);
  await p.getByRole('button', { name: 'Nächster Schritt' }).click(); await w(p, 800);
  const img = await p.locator('.lp-plan .zoom-flaeche img').evaluate((i) => ({ src: i.src.slice(0, 5), w: i.naturalWidth }));
  ok(img.src === 'blob:' && img.w > 0, `A: Schritt 2 als Vektorbild (${JSON.stringify(img)})`);
  if (fotos) await p.screenshot({ path: `${fotos}/schicht-schritt2.png` });
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
