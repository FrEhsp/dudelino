// Klick-Test „Am Klang erkennen“ (Frank 24.12.2026): beim Hinzufügen, im Ordner (alle Titel, ein Titel), mit der Anmeldung,
// die AcoustID ab 2027 verlangt, und wenn AcoustID nicht antwortet.
//   BENCH_CARD=mia DIST=/tmp/bs node scripts/bs/klick-klang.mjs [OUTDIR]
// ECHT=<Ordner mit MP3s>: echte Lieder, echtes AcoustID (Netz über HTTPS_PROXY), zeigt nur, was erkannt wurde.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const out = process.argv[2] ?? '/tmp/klick-klang';
const ECHT = process.env.ECHT;
const NAMEN = ['O Tannenbaum', 'Stille Nacht', 'Kling Glöckchen'];
const lieder = ECHT ?? mkdtempSync(join(tmpdir(), 'klick-klang-'));
if (!ECHT) NAMEN.forEach((_, i) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc=0.4*sin(2*PI*t*(300+${i * 90}+200*sin(t))):d=${31 + i}:s=22050`, '-ac', '1', '-b:a', '32k', '-y', join(lieder, `Track 0${i + 1}.mp3`)]));

const c = await ensureCard();
const browser = await chromium.launch(ECHT && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } } : {});
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 350) => p.waitForTimeout(ms);

/** Ein nachgemachtes AcoustID: `jahr` 2027 verlangt den Schlüssel der Person. Die Titel kommen nach der Länge. */
function acoustid(jahr) {
  const s = { fragen: [], nachgefragt: 0, tot: false };
  s.antwort = (url, body) => {
    const p = new URLSearchParams(body);
    s.fragen.push([url.split('/v2')[1], p]);
    if (url.endsWith('/request_link')) return { status: 'ok', user: { apikey: 'PERSON', link: { code: 'AB12-CD34', url: 'https://acoustid.org/link?code=AB12-CD34', expires: new Date(Date.now() + 9e5).toISOString() } } };
    if (url.endsWith('/link_status')) return { status: 'ok', key: { state: ++s.nachgefragt > 1 ? 'approved' : 'pending' } };
    if (jahr >= 2027 && p.get('user') !== 'PERSON') return { status: 'error', error: { code: 21, message: 'user_key_required' } };
    const name = NAMEN[(Number(p.get('duration')) - 31) % 3] ?? NAMEN[0];
    return { status: 'ok', results: [{ id: 'x', score: 0.97, recordings: [{ id: 'y', title: name, sources: 9, duration: Number(p.get('duration')), artists: [{ name: 'Der Kinderchor' }] }] }] };
  };
  return s;
}

async function neu(dienst, groesse, dunkel) {
  const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: lieder });
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, colorScheme: dunkel ? 'dark' : 'light', serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  if (!ECHT) await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => {
    const q = r.request();
    if (!q.url().startsWith('https://api.acoustid.org/') || dienst.tot) return q.url().startsWith('https://acoustid.org/') ? r.fulfill({ body: 'AcoustID' }) : r.abort();
    const a = dienst.antwort(q.url(), q.postData() ?? '');
    return r.fulfill({ status: a.status === 'ok' ? 200 : 400, json: a, headers: { 'access-control-allow-origin': '*' } });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  p.on('console', (m) => { if (/Security Policy|Chromaprint|Fingerabdruck/.test(m.text())) { fehler++; console.log(`KONSOLE ${m.text()}`); } });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  await warte(p, 1000);
  return { p, ctx, zu: async () => { await ctx.close(); await server.close(); } };
}
const modal = (p) => p.locator('.modal.d-block').last();
const knopf = (p, name) => modal(p).getByRole('button', { name });
const text = async (p) => (await modal(p).innerText()).replace(/\s+/g, ' ');
const erkannt = (p) => modal(p).getByRole('button', { name: /^Übernehmen/ }).waitFor({ timeout: 60000 });
const auf = async (p) => {
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(p);
  await knopf(p, 'Ganzen Ordner auswählen …').click(); await modal(p).locator('.hinzu-ziel').waitFor({ timeout: 60000 }); await warte(p, 900);
  await modal(p).getByRole('button', { name: 'Suchen', exact: true }).first().click();
};

if (ECHT) {
  const { p, zu } = await neu(null, [1366, 768], false);
  await auf(p); await erkannt(p); await warte(p);
  console.log(await modal(p).innerText());
  await p.screenshot({ path: `${out}-echt.png` });
  await zu(); await browser.close(); process.exit(fehler ? 1 : 0);
}

const groessen = [[[1366, 768], false, 'hell'], [[1000, 700], true, 'dunkel'], [[390, 844], false, 'handy']].filter(([, , n]) => !process.env.DESK || n !== 'handy');
await Promise.all(groessen.map(async ([g, dunkel, name]) => {
  const dienst = acoustid(2027);
  const { p, ctx, zu } = await neu(dienst, g, dunkel);
  await auf(p);
  const link = modal(p).getByRole('link', { name: 'Öffnen' });
  await link.waitFor({ timeout: 60000 });
  ok(/Einmal bei AcoustID anmelden.*AB12-CD34/.test(await text(p)), `${name}: Anmeldung mit Code`);
  await p.screenshot({ path: `${out}-${name}-anmelden.png` });
  const seite = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await link.click();
  ok((await seite)?.url().startsWith('https://acoustid.org/link'), `${name}: der Browser öffnet die Seite von AcoustID`);
  await p.bringToFront();
  await erkannt(p); await warte(p);
  const t = await text(p);
  ok(NAMEN.every((n) => t.includes(n)) && /Übernehmen \(3\)/.test(t), `${name}: drei Vorschläge, alle angehakt`);
  const gefragt = dienst.fragen.filter(([w]) => w === '/lookup').at(-1)[1];
  ok(gefragt.get('fingerprint').length > 100 && ![...gefragt.values()].some((v) => /Track/.test(v)), `${name}: verschickt werden Fingerabdruck und Länge, kein Name`);
  await p.screenshot({ path: `${out}-${name}-treffer.png` });
  await erkannt(p); await knopf(p, /^Übernehmen/).click(); await warte(p, 700);
  const l = await modal(p).locator('.titel-zeile .row-title').allInnerTexts();
  ok(l.join() === NAMEN.join(), `${name}: die Titel heißen so (${l.join(', ')})`);
  ok(await modal(p).locator('input').evaluateAll((e) => e.some((i) => i.value === 'Der Kinderchor')), `${name}: der Interpret steht im Album`);
  await zu();
}));

// Im Ordner: „Titel-Infos bearbeiten“, der eine Titel und alle; ohne Antwort von AcoustID.
{
  const dienst = acoustid(2026);
  const { p, zu } = await neu(dienst, [1366, 768], false);
  await p.evaluate(() => window.__bsFoto.zeige('dlg', 'infos.3')); await warte(p, 1500);
  await knopf(p, 'Am Klang erkennen').click(); await erkannt(p);
  ok(/Treffer .*Der Kinderchor.*Jetzt:/.test(await text(p)), 'Ordner: ein Titel, ohne Anmeldung bis Ende 2026');
  await p.screenshot({ path: `${out}-einer.png` });
  await knopf(p, 'Übernehmen').click(); await warte(p, 500);
  ok(await knopf(p, 'Speichern').isEnabled(), 'Ordner: der Name steht im Feld, „Speichern“ geht');
  dienst.tot = true;
  await knopf(p, 'Im Internet suchen').click();
  await knopf(p, 'Erneut versuchen').waitFor({ timeout: 60000 });
  ok(/AcoustID antwortet nicht/.test(await text(p)), 'ohne Netz: Meldung mit den Adressen');
  dienst.tot = false;
  await knopf(p, 'Erneut versuchen').click();
  await p.waitForFunction(() => /Vorschl|Nichts zu ändern/.test([...document.querySelectorAll('.modal.d-block')].at(-1)?.innerText ?? ''), null, { timeout: 60000 });
  ok(true, 'danach geht es weiter');
  await p.screenshot({ path: `${out}-alle.png` });
  await zu();
}
await browser.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
