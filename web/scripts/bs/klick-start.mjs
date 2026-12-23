// Startseite ohne SD-Karte (Bewertung 22.12.2026, Nr. 10 bis 15): was Dudelino ist, was ohne SD-Karte geht, „Beispiel
// ansehen“ (nichts bleibt gespeichert, Rückweg), Handy und Firefox, Startkarte nie leer, „Daten sparen“, Tastenkürzel.
//   LANG=C.UTF-8 DIST=/tmp/bs-NAME node scripts/bs/klick-start.mjs
// OHNE_FIREFOX=1, wo es keinen gibt.
import { chromium, firefox } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
let fehler = 0;
const ok = (b, t) => { console.log(`${b ? 'ok  ' : 'FEHL'} ${t}`); if (!b) fehler++; };
const HANDY = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' };
/** Alles, was der Browser behält: IndexedDB und localStorage. Die Bilder und die Liste von „Entdecken“ zählen nicht, die holt der Start selbst. */
const behalten = (p) => p.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open('tonuino-studio', 1); q.onsuccess = () => r(q.result); });
  const s = db.transaction('kv').objectStore('kv');
  const k = await new Promise((r) => { const q = s.getAllKeys(); q.onsuccess = () => r(q.result.map(String)); });
  const f = document.createElement('iframe');
  document.body.append(f);
  const ls = { ...f.contentWindow.localStorage };
  f.remove();
  return JSON.stringify([k.filter((x) => !/^source|cover:|https?:/.test(x)), ls]);
});
const browser = await chromium.launch();
const seite = async (o, init) => {
  const ctx = await browser.newContext(o);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`FEHLER ${e.message}`); });
  if (init) await p.addInitScript(init);
  return p;
};

// ---------- PC ----------
{
  const p = await seite({ viewport: { width: 1440, height: 900 } });
  await p.goto(`${server.url}bootstrap.html`);
  await p.locator('.startseite').waitFor();
  const t = await p.locator('.startseite').innerText();
  ok(/SD-Karte öffnen …/.test(t) && /Dudelino bringt/.test(t) && /Beispiel ansehen/.test(t), 'PC: Hauptaktion, ein Satz und das Beispiel stehen da');
  ok(await p.locator('.start-knoepfe .btn-primary').count() === 1, 'PC: ein lila Knopf');
  const hoehen = await p.locator('.start-rechts .row-item').evaluateAll((l) => l.map((e) => e.offsetHeight));
  ok(hoehen[0] > hoehen[1] && hoehen[1] > hoehen.at(-1), `PC: Zeilen verschieden groß (${hoehen.join(', ')})`);
  await p.locator('.start-rechts').getByRole('button', { name: /^Lötplan/ }).click();
  await p.locator('.nav-page').waitFor();
  ok(/#\/werkstatt\/loetplan/.test(p.url()), 'PC: Lötplan öffnet');
  await p.goBack(); await p.waitForTimeout(400);
  await p.waitForTimeout(3000);

  // ---------- Beispiel ----------
  const vorher = await behalten(p);
  // Jede Antwort zählt, auch wenn sie noch unterwegs ist (früher zählte nur, was rechtzeitig fertig war: 175 bis 850 kB).
  const antworten = [];
  const zaehle = (r) => { if (r.url().startsWith(server.url)) antworten.push(r.body().then((b) => b.length, () => 0)); };
  p.on('response', zaehle);
  await p.getByRole('button', { name: 'Beispiel ansehen' }).click();
  await p.locator('.shelf-card').first().waitFor();
  await p.waitForTimeout(500);
  const geladen = (await Promise.all(antworten.slice())).reduce((a, b) => a + b, 0);
  ok(await p.locator('.shelf-card').count() === 8, 'Beispiel: acht Ordner');
  ok(geladen < 300e3 && geladen > 50e3, `Beispiel: ${Math.round(geladen / 1000)} kB geladen, bis die Box dasteht`);
  ok(await p.locator('.beispiel-zeile').isVisible(), 'Beispiel: Marke über dem Regal');
  ok(!/noch zu tun|Systemansagen fehlen/.test(await p.locator('.app-body').innerText()), 'Beispiel: nichts zu tun');
  // Alles ändern, was sonst gespeichert würde: Name, Aussehen, Sticker, Einstellung.
  await p.locator('.shelf-card').first().click();
  const feld = p.locator('.split-sidebar').getByLabel('Name', { exact: true });
  await feld.fill('Kater am Steg'); await feld.press('Enter'); await p.waitForTimeout(700);
  ok(/Kater am Steg/.test(await p.locator('.shelf').innerText()), 'Beispiel: Name lässt sich ändern');
  await p.locator('.split-sidebar').getByRole('button', { name: /abspielen|anhören/i }).first().click(); await p.waitForTimeout(700);
  ok(await p.locator('.app-window').innerText().then((x) => !/nicht abspielen|nicht geklappt/.test(x)), 'Beispiel: Titel spielt ohne Fehler');
  await p.locator('.view-switcher').getByRole('button', { name: 'Sticker drucken' }).click();
  await p.locator('.sticker-fuss').waitFor(); await p.waitForTimeout(2500);
  ok(await p.locator('.beispiel-zeile').isVisible(), 'Beispiel: Marke auch über den Stickern');
  await p.keyboard.press('Control+,');
  await p.locator('.nav-page').getByRole('switch', { name: /Töne/ }).or(p.locator('.nav-page .form-switch input').first()).first().click();
  await p.waitForTimeout(300); await p.keyboard.press('Escape');
  await p.locator('.view-switcher').getByRole('button', { name: 'Werkstatt' }).click();
  await p.getByRole('button', { name: /Sichern und umziehen/ }).click();
  await p.locator('.nav-page .list-group button').first().waitFor(); await p.waitForTimeout(400);
  ok(await p.locator('.nav-page .list-group button:not(:disabled)').count() === 0, 'Beispiel: Sichern, Umziehen, Kopieren gesperrt');
  await p.keyboard.press('Escape'); await p.waitForTimeout(2500);
  const nachher = await behalten(p);
  ok(vorher === nachher, `Beispiel: nichts gespeichert${vorher === nachher ? '' : `\n  ${vorher}\n  ${nachher}`}`);
  await p.getByRole('button', { name: 'Beispiel schließen' }).click();
  await p.locator('.startseite').waitFor();
  ok(!(await p.locator('.beispiel-zeile').count()) && !/#/.test(p.url()), `Beispiel schließen: zurück zum Start (${p.url().split('/').pop()})`);
  await p.waitForTimeout(2500);
  ok(await behalten(p) === vorher, 'Danach ist alles wie vorher');

  // ---------- Tastenkürzel ----------
  await p.setViewportSize({ width: 1366, height: 600 });
  await p.keyboard.press('Control+?');
  const k = p.locator('.modal-body');
  await k.waitFor(); await p.waitForTimeout(300);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(500);
  ok(await k.evaluate((e) => e.scrollTop) > 0, 'Tastenkürzel rollen mit den Pfeiltasten');
  ok(await p.locator('.modal-content').evaluate((e) => e.offsetWidth) > 900, 'Tastenkürzel nutzen die Breite');
  await p.keyboard.press('Escape'); await k.waitFor({ state: 'detached' }); await p.waitForTimeout(400);

  // ---------- Entdecken: Weg auf die SD-Karte ----------
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(`${server.url}bootstrap.html#/entdecken/rbb-ohrenbaer`); await p.reload();
  await p.locator('.quelle-weg').waitFor();
  ok(await p.locator('.quelle-weg li').count() === 3, 'Entdecken: drei Schritte oben');
  ok(await p.locator('.quelle-seite .text-warning-adw, .lesbar .text-warning-adw').count() === 0, 'Entdecken: Stand der Liste ohne Warnzeichen');
  await p.locator('.quelle-weg button').click(); await p.waitForTimeout(900);
  const box = await p.locator('.quelle-ablage').boundingBox();
  ok(!!box && box.y > 0 && box.y < 900, 'Schritt 3 führt ohne SD-Karte zur Ablage, dort steht der Grund');
  await p.context().close();
}

// ---------- Startkarte: nie leer, höchstens zwei Versuche in 4 s, „Daten sparen“ ----------
{
  const p = await seite({ viewport: { width: 1200, height: 760 } });
  let fremd = 0;
  await p.route((u) => !u.href.startsWith(server.url) && !/^(blob|data):/.test(u.protocol), () => { fremd++; });
  await p.goto(`${server.url}bootstrap.html`);
  await p.locator('.startkarte').waitFor();
  ok(await p.locator('.startkarte .startcover-zeichen').isVisible(), 'Startkarte: das Dudelino-Zeichen steht sofort da');
  await p.waitForTimeout(6000);
  ok(fremd >= 1 && fremd <= 2, `Startkarte: höchstens zwei Versuche (${fremd})`);
  ok(await p.locator('.startkarte .startcover-zeichen').isVisible() && !(await p.locator('.startkarte image').count()), 'Startkarte: ohne Antwort bleibt das Zeichen');
  await p.context().close();
  const q = await seite({ viewport: { width: 1200, height: 760 } }, () => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  let mehr = 0;
  q.on('request', (r) => { if (!r.url().startsWith(server.url) && /^http/.test(r.url())) mehr++; });
  await q.goto(`${server.url}bootstrap.html`);
  await q.waitForTimeout(5000);
  ok(mehr === 0, `„Daten sparen“: kein fremdes Cover (${mehr} Anfragen)`);
  await q.context().close();
}

// ---------- Handy ----------
for (const [name, o] of [['Handy', HANDY], ['Handy quer', { ...HANDY, viewport: { width: 844, height: 390 } }]]) {
  const p = await seite(o);
  await p.goto(`${server.url}bootstrap.html`);
  await p.locator('.startseite').waitFor(); await p.waitForTimeout(800);
  const t = await p.locator('.startseite').innerText();
  ok(t.indexOf('Sticker drucken') < t.indexOf('nur am Computer') && !/nicht möglich/.test(t), `${name}: erst, was geht, dann der Computer`);
  ok(await p.locator('.scroller').first().evaluate((e) => e.scrollHeight <= e.clientHeight + 1), `${name}: alles ohne Rollen zu sehen`);
  await p.getByRole('button', { name: /^Beispiel ansehen/ }).tap();
  await p.locator('.shelf-card').first().waitFor();
  // Quer steht die Marke in der Kopfleiste und kostet keine Zeile.
  const marke = p.locator(name === 'Handy quer' ? '.headerbar .beispiel-marke' : '.beispiel-zeile');
  const z = await marke.boundingBox();
  ok(z.height <= 56 && (name !== 'Handy quer' || (z.y < 50 && !(await p.locator('.beispiel-zeile').count()))), `${name}: Marke einzeilig (${Math.round(z.height)} px)`);
  await (name === 'Handy quer' ? marke : marke.getByRole('button')).tap();
  await p.locator('.startseite').waitFor();
  ok(true, `${name}: zurück zum Start`);
  await p.context().close();
}
await browser.close();

// ---------- Firefox ----------
if (!process.env.OHNE_FIREFOX) {
  const ff = await firefox.launch({ firefoxUserPrefs: { 'network.proxy.type': 0 } });
  const p = await (await ff.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`FEHLER Firefox ${e.message}`); });
  await p.goto(`${server.url}bootstrap.html`);
  await p.locator('.startseite').waitFor();
  const t = await p.locator('.startseite').innerText();
  ok(/SD-Karte einlesen …/.test(t) && /Paket zum Entpacken/.test(t), 'Firefox: einlesen und Paket');
  await p.getByRole('button', { name: 'Beispiel ansehen' }).click();
  await p.locator('.shelf-card').first().waitFor();
  ok(!/Paket/.test(await p.locator('.app-body').innerText()), 'Firefox: Beispiel ohne Paket');
  await p.getByRole('button', { name: 'Beispiel schließen' }).click();
  await p.locator('.startseite').waitFor();
  ok(true, 'Firefox: zurück zum Start');
  await ff.close();
}
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
