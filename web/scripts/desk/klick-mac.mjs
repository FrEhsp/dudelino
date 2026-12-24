// Nur Mac: Meldungen liegen nie über etwas (auch nicht über dem Ordner), die ausgeblendete Seitenleiste bleibt es nach dem
// Neustart, ⌘? öffnet die Hilfe, im Box-Menü steht nichts doppelt, die leere SD-Karte hat einen Aufklappknopf.
//   DIST=/tmp/desk-mac node scripts/desk/klick-mac.mjs
import { chromium } from 'playwright';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
if (SYSTEME.includes('macos')) {
  const browser = await chromium.launch();
  const f = await falschesTauri({ os: 'macos' });
  const { p, ctx } = await f.seite(browser);
  const zeige = async (m, a = '') => { await p.evaluate(([m, a]) => window.__bsFoto.zeige(m, a), [m, a]); await p.waitForTimeout(500); };
  /** Was unter der Meldung an Knöpfen und Feldern liegt, und ob sie in die Spalte des Ordners ragt. */
  const lage = (t) => p.evaluate((t) => {
    const el = [...document.querySelectorAll('.toast-adw')].find((x) => x.textContent.includes(t));
    if (!el) return ['keine Meldung'];
    const r = el.getBoundingClientRect(), ueber = (b) => b.width && b.left < r.right - 1 && b.right > r.left + 1 && b.top < r.bottom - 1 && b.bottom > r.top + 1;
    // Was in einer Rollfläche liegt, zählt nur, soweit sie es zeigt.
    const sicht = (x) => { const b = x.getBoundingClientRect(), s = x.closest('.scroller')?.getBoundingClientRect(); return s ? { left: b.left, right: b.right, width: b.width, top: Math.max(b.top, s.top), bottom: Math.min(b.bottom, s.bottom) } : b; };
    return [...document.querySelectorAll('.desk-inhalt :is(button, input, select, a), .mac-seitenleiste button, .split-sidebar')].filter((x) => x.checkVisibility() && !x.closest('[inert]') && ueber(sicht(x))).map((x) => x.getAttribute('aria-label') ?? x.textContent.slice(0, 30));
  }, t);
  const oben = () => p.evaluate(() => Math.round(document.querySelector('.app-body > :not([hidden]) :is(.regal-inhalt, .sticker-fuss, .werkstatt)')?.getBoundingClientRect().top));
  for (const [w, h] of [[900, 560], [1280, 800]]) {
    await p.setViewportSize({ width: w, height: h });
    for (const [seite, a] of [['fach', '3'], ['sticker', ''], ['werkstatt', ''], ['einstellungen', '']]) {
      if (seite === 'fach') await p.locator('.mac-punkt').first().click();
      await zeige(seite, a); await p.waitForTimeout(700);
      const vorher = await oben();
      for (const t of ['Gespeichert, Probe', 'Hat nicht geklappt: Probe']) {
        await zeige('probe-meldung', t);
        const l = await lage(t);
        ok(!l.length, `${w}x${h} ${seite}: „${t}“ liegt über nichts`, l);
        ok(await oben() === vorher, `${w}x${h} ${seite}: nichts hüpft`, [vorher, await oben()]);
        await p.locator('.toast-adw', { hasText: t }).getByRole('button', { name: 'Schließen' }).click();
      }
      ok(await p.locator('[data-mac-meldung]').count() === 0, `${w}x${h} ${seite}: der Platz ist wieder weg`);
    }
  }
  // Im kleinsten Fenster mit offenem Ordner endet die Zeile unter dem Namen der Box vor den Knöpfen.
  await p.setViewportSize({ width: 900, height: 560 });
  await p.locator('.mac-punkt').first().click(); await zeige('fach', '3');
  await p.locator('.regal-kopf .dim-label > span').first().waitFor({ timeout: 20000 }).catch(() => {}); // solange Cover gesucht werden, steht nur das da
  for (const v of ['macos-15', 'macos-26']) {
    const l = await p.evaluate((v) => {
      const h = document.documentElement, alt = h.className;
      h.classList.remove('macos-15', 'macos-26'); h.classList.add(v);
      const z = document.querySelector('.regal-kopf .flex-grow-1 > .dim-label > span').getBoundingClientRect(), k = document.querySelector('.regal-kopf .title-1 + .dropdown').getBoundingClientRect();
      h.className = alt;
      return [Math.round(z.width), Math.round(z.right), Math.round(k.left)];
    }, v);
    ok(l[0] > 20 && l[1] <= l[2], `900x560 ${v}: „47 Ordner …“ läuft nicht unter die Knöpfe`, l);
  }
  await p.locator('.mac-punkt').first().click(); await p.waitForTimeout(400);
  await p.locator('[aria-label="Mehr zur Box"]').click();
  const e = await p.locator('.dropdown-item').allInnerTexts();
  ok(e.includes('Karte einrichten …') && new Set(e).size === e.length, 'Box-Menü: nichts doppelt', e);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Meta+?'); await p.waitForTimeout(700);
  ok(await p.locator('.mac-punkt[aria-current]', { hasText: 'Hilfe' }).count() === 1 && !await p.locator('.modal').count(), '⌘? öffnet die Hilfe');
  await p.locator('.mac-punkt').first().click();
  await p.keyboard.press('Meta+Control+s'); await p.waitForTimeout(200);
  ok(!await p.locator('.mac-seitenleiste').isVisible(), '⌃⌘S blendet die Seitenleiste aus');
  await zeige('fach', '3'); await zeige('probe-meldung', 'Ohne Leiste');
  const l = await lage('Ohne Leiste');
  ok(!l.length, 'ohne Seitenleiste: die Meldung liegt über nichts', l);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  ok(!await p.locator('.mac-seitenleiste').isVisible(), 'nach dem Neustart bleibt sie ausgeblendet');
  await p.keyboard.press('Meta+Control+s'); await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  ok(await p.locator('.mac-seitenleiste').isVisible(), 'wieder eingeblendet bleibt sie es auch');
  await zeige('leer');
  await p.getByRole('button', { name: 'Anders einrichten …' }).click();
  ok((await p.locator('.dropdown-item').allInnerTexts()).join('|') === 'Ohne Ansagen einrichten|Eigene Ansagen wählen …|Sicherung zurückspielen …', 'Leere SD-Karte: die übrigen Wege im Menü');
  await p.keyboard.press('Escape');
  ok(!p.fehler.length, 'keine Fehler in der Seite', p.fehler);
  await ctx.close(); await f.ende(); await browser.close();
}
process.exit(ok.schluss() ? 1 : 0);
