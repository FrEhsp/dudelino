// Das Fenster als Programm: Kürzel und Rechtsklick des Browsers sind weg, Links gehen in den Browser des Computers,
// Schließen speichert einen getippten Namen und fragt nach einer neuen Reihenfolge, schreibgeschützte Karte, Neuladen.
//   DIST=/tmp/desk-win node scripts/desk/klick-fenster.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
for (const os of SYSTEME) {
  const strg = os === 'macos' ? 'Meta' : 'Control';
  {
    const f = await falschesTauri({ os });
    const { p, ctx } = await f.seite(browser);
    // Tasten, die ein Browserfenster selbst nähme.
    await p.evaluate(() => { window.__nochda = true; window.__durch = []; window.addEventListener('keydown', (e) => setTimeout(() => { if (!e.defaultPrevented) window.__durch.push(e.key); }, 0)); });
    for (const k of ['F5', `${strg}+r`, `${strg}+g`, 'F3']) await p.keyboard.press(k);
    await p.waitForTimeout(300);
    ok(await p.evaluate(() => window.__nochda && !window.__durch.some((k) => ['F5', 'r', 'g', 'F3'].includes(k))), `${os}: F5 und Neu laden tun nichts`, await p.evaluate(() => window.__durch));
    await p.keyboard.press(`${strg}+f`); await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.activeElement?.tagName === 'INPUT'), `${os}: Suchen geht in das Suchfeld der App`);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.keyboard.press(`${strg}+p`); await p.waitForTimeout(800);
    ok(!(await p.evaluate(() => window.__gedruckt)), `${os}: Strg+P druckt nicht das Fenster`);
    for (let k = 0; k < 3; k++) await p.keyboard.press('Escape');
    // Rechtsklick: kein Menü des Browsers auf der Fläche, aber in Textfeldern.
    const menue = await p.evaluate(() => {
      const an = (el) => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }); el.dispatchEvent(e); return !e.defaultPrevented; };
      const i = document.createElement('input'); document.body.append(i); const feld = an(i); i.remove();
      return { flaeche: an(document.body), feld };
    });
    ok(!menue.flaeche && menue.feld, `${os}: Rechtsklick ohne Browser-Menü, in Textfeldern mit`, menue);
    // Links nach draußen.
    await p.evaluate(() => { const a = document.createElement('a'); a.href = 'https://www.tonuino.de/'; a.target = '_blank'; a.textContent = 'x'; document.body.append(a); a.click(); a.remove(); });
    await p.waitForTimeout(300);
    ok(f.rufe('open_external').at(-1)?.args.url === 'https://www.tonuino.de/' && !p.fenster.length, `${os}: Link öffnet der Browser des Computers`);

    // Ein halb getippter Name wird beim Schließen noch gespeichert.
    await p.evaluate(() => window.__bsFoto.zeige('regal', ''));
    await p.getByText('Meine Box', { exact: true }).first().click();
    await p.evaluate(() => window.__bsFoto.zeige('fach', '3'));
    await p.waitForTimeout(700);
    const feld = p.locator('.split-sidebar input:not([type=checkbox], [type=radio], [type=search])').first();
    if (ok(await feld.count() === 1, `${os}: Name des Ordners steht als Feld da`)) {
      await feld.fill('Beim Schließen getippt');
      await f.fensterZu();
      await p.waitForTimeout(2500);
      const d = JSON.parse(readFileSync(join(f.laufwerke[0].ordner, 'tonuino-studio.json'), 'utf8'));
      ok(f.zu, `${os}: Fenster ist zu`, (await text(p)).slice(-300));
      ok(JSON.stringify(d).includes('Beim Schließen getippt'), `${os}: der getippte Name liegt auf der Karte`);
    }
    ok(!p.fehler.length && !f.unbekannt.size, `${os}: keine Fehler in der Seite`, [...p.fehler, ...f.unbekannt]);
    await ctx.close(); await f.ende();
  }
  { // Schreibgeschützt: Karte ist zu sehen, ein Satz sagt es, nichts wird geschrieben.
    const f = await falschesTauri({ os, karte: false });
    const v = await f.einstecken();
    f.nurLesen.add(v.mountPath);
    const { p, ctx } = await f.seite(browser);
    await p.waitForTimeout(800);
    const t = await text(p);
    ok(/schreibgeschützt/i.test(t), `${os} Schreibschutz: steht über dem Regal`, t.slice(0, 500));
    ok(!/Dateimanager|Laufwerke“|sudo/.test(t), `${os} Schreibschutz: kein Rat für ein anderes System`, t.slice(0, 500));
    ok(await p.locator('.shelf-card').count() > 5, `${os} Schreibschutz: das Regal ist da`);
    await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
    ok(await p.locator('.shelf-card').count() > 5, `${os}: nach dem Neuladen findet sie die Karte wieder`);
    ok(!p.fehler.length, `${os} Schreibschutz: keine Fehler in der Seite`, p.fehler);
    await ctx.close(); await f.ende();
  }
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
