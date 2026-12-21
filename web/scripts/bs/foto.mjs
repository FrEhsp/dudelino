// Bildschirmfotos der Web-Version (src/bs) mit der erfundenen Karte „Mias Box“ (scripts/bench/card.mjs).
//   SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs-NAME   (nach jeder Änderung)
//   DIST=/tmp/bs-NAME (ohne Schrägstrich am Ende) sagt foto.mjs, welchen Build es zeigt; sonst dist-bs.
//   BENCH_CARD=mia node scripts/bs/foto.mjs OUT seite1,seite2:arg [2000x1250,1366x768,390x844] [hell|dunkel|beide]
// Eine Seite ist ein Foto-Modus, den ein Modul mit fotoModus('name', (arg) => …) anmeldet (src/bs/foto.ts).
// Ohne Karte: Seite mit „ohne-karte:“ davor (z. B. ohne-karte:regal).
// Schreibt OUT/<seite>-<BxH>-<hell|dunkel>.png und meldet Fehler aus der Konsole der Seite.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const [out = '/tmp/bs-fotos', seitenArg = 'regal', groessenArg = '2000x1250,1366x768,390x844', farbenArg = 'beide'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const farben = farbenArg === 'beide' ? ['hell', 'dunkel'] : [farbenArg];
let fehler = 0;
for (const groesse of groessenArg.split(',')) {
  const [w, h] = groesse.split('x').map(Number);
  for (const farbe of farben) {
    for (const seite of seitenArg.split(',')) {
      const ohneKarte = seite.startsWith('ohne-karte:');
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: farbe === 'dunkel' ? 'dark' : 'light' });
      if (!ohneKarte) await ctx.addInitScript(PROBE);
      const p = await ctx.newPage();
      p.on('pageerror', (e) => { fehler++; console.log(`FEHLER ${seite} ${groesse}: ${e.message}`); });
      p.on('console', (m) => { if (m.type() === 'error') console.log(`konsole ${seite}: ${m.text().slice(0, 300)}`); });
      if (!ohneKarte) {
        await p.goto(`${server.url}__bench/blank.html`);
        await p.evaluate(() => window.__bench.setupInto());
        await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
      }
      await p.goto(`${server.url}bootstrap.html`);
      await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
      if (!ohneKarte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 }).catch(() => console.log('Karte nicht bereit'));
      const [name, arg] = (ohneKarte ? seite.slice(11) : seite).split(':');
      const ok = await p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [name, arg ?? '']).catch((e) => String(e));
      if (ok !== true) console.log(`Foto-Modus ${name}: ${ok}`);
      await p.waitForTimeout(Number(process.env.FOTO_WARTEN ?? 1500));
      const datei = `${out}/${seite.replace(/[:/]/g, '_')}-${groesse}-${farbe}.png`;
      await p.screenshot({ path: datei });
      console.log(datei);
      await ctx.close();
    }
  }
}
await browser.close();
await server.close();
process.exit(fehler ? 1 : 0);
