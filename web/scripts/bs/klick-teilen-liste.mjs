// Klick-Test „An den Titeln teilen“ ohne Sackgasse (Frank 14.11.): eine lange MP3 „Benjamin Blümchen – Der Weihnachtstraum
// (Folge 52)“, 43:55, durchgehend Sprache mit Sprechpausen, keine deutlichen Pausen zwischen den Titeln. MusicBrainz kennt
// 9 Titel, das „Titellied“ fehlt in der Datei. Der Dialog teilt nach der Liste ohne „Titellied“ an Sprechpausen.
// DIST=/tmp/bs-st BENCH_CARD=mia node scripts/bs/klick-teilen-liste.mjs   (ffmpeg macht die Datei)
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const LAENGE = 43 * 60 + 55;
const imp = mkdtempSync(join(tmpdir(), 'klick-teilen-'));
const DATEI = 'Benjamin Blümchen - Der Weihnachtstraum (Folge 52).mp3';
// Rauschen mit einer halben Sekunde Stille alle 4,3 Sekunden: Sprache mit Sprechpausen.
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=d=${LAENGE}:c=pink:r=16000:a=0.3`, '-af', "volume='if(lt(mod(t,4.3),0.5),0,1)':eval=frame", '-ac', '1', '-b:a', '32k', '-y', join(imp, DATEI)]);

const TEILE = [330.2, 321.7, 335.9, 318.4, 329.1, 327.6, 333.0, 330.1];
const TITEL = [['Titellied', 61.4], ...TEILE.map((s, i) => [`Der Weihnachtstraum - Teil ${i + 1}`, s])];
const ID = '7d3e5f1a-2b4c-4d6e-8f9a-0b1c2d3e4f5a';
const kuenstler = [{ name: 'Benjamin Blümchen', joinphrase: '', artist: { id: '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e', name: 'Benjamin Blümchen', 'sort-name': 'Benjamin Blümchen' } }];
const gruppe = { id: '4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f', title: '052/Der Weihnachtstraum', 'primary-type': 'Album', 'secondary-types': ['Audio drama'] };
const SUCHE = { created: '2026-11-14T00:00:00Z', count: 1, offset: 0, releases: [{ id: ID, score: 100, title: '052/Der Weihnachtstraum', status: 'Official', 'artist-credit': kuenstler, 'release-group': gruppe, date: '2005-10-01', country: 'DE', 'track-count': 9, media: [{ format: 'CD', 'track-count': 9 }] }] };
const RELEASE = { id: ID, title: '052/Der Weihnachtstraum', status: 'Official', date: '2005-10-01', country: 'DE', 'artist-credit': kuenstler, 'release-group': gruppe, genres: [], media: [{ position: 1, format: 'CD', 'track-count': 9, tracks: TITEL.map(([t, s], i) => ({ id: `t${i + 1}`, position: i + 1, number: String(i + 1), title: t, length: Math.round(s * 1000), recording: { title: t, length: Math.round(s * 1000) } })) }] };

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const CORS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };

const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
await ctx.route('https://musicbrainz.org/**', (route) => {
  const u = route.request().url();
  route.fulfill({ headers: CORS, body: JSON.stringify(u.includes(`/release/${ID}`) ? RELEASE : u.includes('/release/?query=') ? SUCHE : { releases: [] }) });
});
await ctx.route('https://itunes.apple.com/**', (route) => route.fulfill({ headers: CORS, body: '{"resultCount":0,"results":[]}' }));
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
await p.waitForTimeout(1500);
const modal = () => p.locator('.modal.d-block').last();

await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
await modal().getByRole('button', { name: 'Dateien auswählen …' }).click();
const suchen = modal().getByRole('button', { name: 'Titel suchen' });
const gefunden = modal().getByText(/Sieht nach „.*Weihnachtstraum“/);
await Promise.race([suchen.waitFor({ timeout: 60000 }), gefunden.waitFor({ timeout: 60000 })]).catch(() => undefined);
if (await suchen.count()) await suchen.click();
await gefunden.waitFor({ timeout: 30000 }).catch(() => undefined);
const zeile = (await modal().innerText()).replace(/\s+/g, ' ');
ok(/9 Titel bei MusicBrainz, ohne „Titellied“/.test(zeile), `Zeile nennt 9 Titel ohne „Titellied“ (${zeile.match(/\d+ Titel bei[^.]*/)?.[0]})`);
await modal().getByRole('button', { name: 'Teilen …' }).click();
const teilen = p.getByRole('button', { name: 'So teilen' });
await p.waitForFunction(() => [...document.querySelectorAll('.modal.d-block button')].some((b) => /So teilen|An Sprechpausen teilen/.test(b.textContent ?? '') && !b.disabled), undefined, { timeout: 180000 });
const dlg = (await modal().innerText()).replace(/\s+/g, ' ');
ok(!/nicht sicher/.test(dlg), 'keine Sackgasse „nicht sicher gefunden“');
ok(await teilen.isEnabled().catch(() => false), '„So teilen“ ist da und geht');
ok(/„Titellied“ fehlt in der Datei/.test(dlg), `Hinweis auf das fehlende Titellied (${dlg.match(/„Titellied“[^.]*\./)?.[0]})`);
ok(/keine deutlichen Pausen/.test(dlg), 'sagt, dass die Schnitte nach den Längen an Sprechpausen liegen');
const zeilen = (dlg.match(/\d\d · ab \d+:\d\d,\d/g) ?? []).length;
const erster = await modal().locator('input').evaluateAll((l) => l.map((x) => x.value).find((v) => /Weihnachtstraum/.test(v)));
ok(zeilen === 8 && /Teil 1$/.test(erster ?? ''), `8 Titel, der erste ist Teil 1 (${zeilen}, ${erster})`);
const zeiten = [...dlg.matchAll(/ab (\d+):(\d\d),(\d)/g)].map((m) => +m[1] * 60 + +m[2] + +m[3] / 10);
let soll = 0;
const abweichung = TEILE.slice(0, -1).map((s, i) => { soll += s * (LAENGE / TEILE.reduce((a, b) => a + b, 0)); return Math.abs((zeiten[i + 1] ?? -99) - soll); });
ok(abweichung.every((d) => d < 9), `Schnitte nahe den erwarteten Zeiten (max. ${Math.max(...abweichung).toFixed(1)} s)`);
if (process.env.BILD) await p.screenshot({ path: process.env.BILD });
await teilen.click();
await p.waitForTimeout(800);
const danach = (await modal().innerText()).replace(/\s+/g, ' ');
ok(/8 Titel|Teil 8/.test(danach), 'nach „So teilen“ sind es 8 Titel');
await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
