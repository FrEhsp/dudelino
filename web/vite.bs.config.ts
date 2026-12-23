// Die Web-Version mit Bootstrap (src/bs/): gleiche App, eigene Oberfläche.
//   npx vite --config vite.bs.config.ts            (dann http://localhost:5174/bootstrap.html)
//   npx vite build --config vite.bs.config.ts      (nach dist-bs/)
// Nur dieser Build bekommt:
//   - die Lötplan-Gesamtpläne (Liste, Fritzing-Dateien, je Plan eine Schichten-Datei mit allen Schritten und das
//     Haupt-PNG als Rückfall, rund 140 MB), beim Bauen kopiert von LOETPLAN_GESAMT (Vorgabe: das Netzlaufwerk,
//     loetplan-fritzing/gesamt/) nach bs-loetplan/gesamt/; nicht im Git. Zwischenspeicher: LOETPLAN_CACHE.
//     LOETPLAN_GESAMT=off baut ohne (dann zeigt der Lötplan die Einzelbilder). Liegt ein Ordner public-bs/ da, kommt
//     er dazu (für Dateien, die nur die Web-Version braucht).
//   - die Liste für „Entdecken“ unter quellen/index-v1.json (dort fragt die App zuerst nach): aus QUELLEN (ein Ordner mit
//     index-v1.json, z. B. von npm run sources:build), sonst die mitgelieferte Liste sources/snapshot/index-v1.json.
//     QUELLEN=off legt keine hin (dann gibt es beim Öffnen von „Entdecken“ eine 404 und die App nimmt die mitgelieferte).
//   - Service Worker und Manifest für bootstrap.html (scripts/bs/pwa.ts): installierbar, startet ohne Netz.
//   - die benutzten Symbole als Bilder in der CSS, die übrigen gar nicht (symboleAlsBilder); die des Starts zuerst.
//   - die Schriften der Sticker als woff2 statt ttf (src/bs/fonts/: dieselben Zeichen, ein Drittel so groß). Gezeichnet
//     wird immer auf Canvas, auch fürs PDF: eine ttf braucht keine Stelle.
// Schalter: BS_PROBEN=on|off (Foto-Modi und window.__bsFoto; an mit SOURCES_RELEASE_CHECK=off, sonst aus),
//   BS_MAPS=on (Source-Maps, ohne Verweis in den Skripten; sonst keine).
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import base from './vite.config';
import { bsPwaPlugin } from './scripts/bs/pwa.ts';
import { lautsprecherDraehte } from './scripts/bs/lautsprecher.ts';

const GESAMT = process.env.LOETPLAN_GESAMT ?? new URL('../gtk/paket/usr/lib/dudelino/bilder/loetplan/gesamt/', import.meta.url).pathname;
const NUR_BS = new URL('./public-bs/', import.meta.url).pathname;
// Newer layer files of the Lötplan thread with data-grund for the base-plan text steps (26.11.2026), laid over GESAMT
// (same names) until they are in gesamt/schichten themselves. LOETPLAN_SCHRITTE=off: without.
const SCHRITTE = process.env.LOETPLAN_SCHRITTE ?? 'off';
const schritteDa = () => SCHRITTE !== 'off' && existsSync(join(SCHRITTE, 'schichten'));
// Own cache folder for the layer files (the old one, bs-loetplan-gesamt, held the step pictures).
const ZWISCHEN = process.env.LOETPLAN_CACHE ?? new URL('./node_modules/.cache/bs-loetplan-schichten/', import.meta.url).pathname;
const TYPEN: Record<string, string> = { '.json': 'application/json', '.png': 'image/png', '.fzz': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };

const LP_BS = join(NUR_BS, 'bs-loetplan');
/**
 * bs-loetplan/lautsprecher.json: je Plan-Bild (Pfad unter bs-loetplan/, wie die Seite ihn lädt) die partIDs der direkten
 * Lautsprecher-Drähte. Hängt der Lautsprecher an einem Extra, blendet der ganze Plan sie aus (wie GTK, lsDraehte).
 * `von`: Ordner mit gesamtplaene.json und fritzing/ (der Zwischenspeicher), sonst nur die Grundpläne.
 */
function lautsprecherListe(von: string | null): Record<string, string[]> {
  const aus: Record<string, string[]> = {};
  if (existsSync(LP_BS)) {
    for (const f of readdirSync(LP_BS).filter((x) => x.endsWith('.fzz'))) {
      const ids = lautsprecherDraehte(join(LP_BS, f));
      if (ids.length) aus[f.replace(/\.fzz$/, '.svgz')] = ids;
    }
  }
  if (von && existsSync(join(von, 'gesamtplaene.json'))) {
    for (const e of Object.values(JSON.parse(readFileSync(join(von, 'gesamtplaene.json'), 'utf8')) as Record<string, { bild?: string; fritzing?: string }>)) {
      if (!e.bild || !e.fritzing || !existsSync(join(von, e.fritzing))) continue;
      const ids = lautsprecherDraehte(join(von, e.fritzing));
      if (ids.length) aus[`gesamt/schichten/${e.bild.split('/').pop()!.replace(/\.png$/, '.svgz')}`] = ids;
    }
  }
  return aus;
}

/** Die Gesamtpläne des Lötplans und public-bs/ in den Build (nach dem Schreiben, über die Kopie von public/). */
function loetplanDaten(): Plugin {
  const gesamt = GESAMT !== 'off' && existsSync(join(GESAMT, 'gesamtplaene.json'));
  let lsDev: string | null = null;
  return {
    name: 'bs-loetplan-gesamt',
    configResolved(c) {
      if (GESAMT === 'off') c.logger.info('Lötplan: ohne Gesamtpläne (LOETPLAN_GESAMT=off).');
      else if (!gesamt) c.logger.warn(`Lötplan: keine Gesamtpläne unter ${GESAMT} (LOETPLAN_GESAMT setzen). Der Lötplan zeigt dann nur die Einzelbilder.`);
    },
    // Entwicklungsserver: dieselben Pfade, direkt aus dem Ordner.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0]);
        if (url === '/bs-loetplan/lautsprecher.json') {
          lsDev ??= JSON.stringify(lautsprecherListe(gesamt ? GESAMT : null));
          res.setHeader('content-type', 'application/json');
          res.end(lsDev);
          return;
        }
        const rest = url.slice('/bs-loetplan/gesamt/'.length);
        const ueber = gesamt && url.startsWith('/bs-loetplan/gesamt/schichten/') && schritteDa() && existsSync(join(SCHRITTE, rest));
        const von = ueber ? [SCHRITTE, rest] : gesamt && url.startsWith('/bs-loetplan/gesamt/') ? [GESAMT, rest] : existsSync(NUR_BS) ? [NUR_BS, url.slice(1)] : null;
        if (!von) return next();
        const datei = normalize(join(von[0], von[1]));
        if (!datei.startsWith(normalize(von[0])) || !existsSync(datei) || !statSync(datei).isFile()) return next();
        res.setHeader('content-type', TYPEN[extname(datei)] ?? 'application/octet-stream');
        createReadStream(datei).pipe(res);
      });
    },
    writeBundle(options) {
      const out = options.dir;
      if (!out) return;
      if (existsSync(NUR_BS)) cpSync(NUR_BS, out, { recursive: true });
      const lsZiel = join(out, 'bs-loetplan', 'lautsprecher.json');
      if (!gesamt) { writeFileSync(lsZiel, JSON.stringify(lautsprecherListe(null))); return; }
      // From the network drive the copy takes minutes: once into a cache (node_modules/.cache, or LOETPLAN_CACHE), then
      // from there while gesamtplaene.json and the number of layer files stay the same. Delete the cache to force a copy.
      const json = readFileSync(join(GESAMT, 'gesamtplaene.json'));
      const fertig = join(ZWISCHEN, '.vollstaendig');
      const anzahl = `${existsSync(join(GESAMT, 'schichten')) ? readdirSync(join(GESAMT, 'schichten')).length : 0}+${schritteDa() ? readdirSync(join(SCHRITTE, 'schichten')).length : 0}`;
      const stand = existsSync(fertig) ? readFileSync(fertig, 'utf8').split('\n')[1] : undefined;
      if (!(existsSync(fertig) && stand === anzahl && readFileSync(join(ZWISCHEN, 'gesamtplaene.json')).equals(json))) {
        rmSync(ZWISCHEN, { recursive: true, force: true });
        for (const teil of ['gesamtplaene.json', 'fritzing', 'schichten']) {
          if (existsSync(join(GESAMT, teil))) cpSync(join(GESAMT, teil), join(ZWISCHEN, teil), { recursive: true });
        }
        if (schritteDa()) cpSync(join(SCHRITTE, 'schichten'), join(ZWISCHEN, 'schichten'), { recursive: true });
        // Of the pictures only the main PNG of each plan (fallback without DecompressionStream): the steps come from the
        // layer file (schichten/), the step PNGs and the .svgz of bilder/ stay out (13.11.: package 420 MB -> ~140 MB).
        for (const e of Object.values(JSON.parse(json.toString('utf8')) as Record<string, { bild?: string }>)) {
          if (e.bild && existsSync(join(GESAMT, e.bild))) cpSync(join(GESAMT, e.bild), join(ZWISCHEN, e.bild));
        }
        writeFileSync(fertig, `${new Date().toISOString()}\n${anzahl}`);
      }
      // The list of speaker wires, once per copy (882 plans take a few seconds).
      const lsCache = join(ZWISCHEN, 'lautsprecher.json');
      if (!existsSync(lsCache) || statSync(lsCache).mtimeMs < statSync(fertig).mtimeMs) writeFileSync(lsCache, JSON.stringify(lautsprecherListe(ZWISCHEN)));
      cpSync(lsCache, lsZiel);
      const ziel = join(out, 'bs-loetplan', 'gesamt');
      for (const teil of ['fritzing', 'schichten', 'bilder']) {
        if (existsSync(join(ZWISCHEN, teil))) cpSync(join(ZWISCHEN, teil), join(ziel, teil), { recursive: true });
      }
      // The list without the step pictures (they are not in the package): each step keeps its title.
      const liste = JSON.parse(readFileSync(join(ZWISCHEN, 'gesamtplaene.json'), 'utf8')) as Record<string, { schritte?: { titel: string; bild?: string }[] }>;
      for (const e of Object.values(liste)) if (e.schritte) e.schritte = e.schritte.map((s) => ({ titel: s.titel }));
      writeFileSync(join(ziel, 'gesamtplaene.json'), JSON.stringify(liste));
    },
  };
}

/** quellen/index-v1.json neben bootstrap.html, damit „Entdecken“ seine Liste vom eigenen Server bekommt (Audit 1, Nr. 41). */
function quellenListe(): Plugin {
  const q = process.env.QUELLEN;
  const datei = q === 'off' ? null : q ? join(q, 'index-v1.json') : process.env.SOURCES_SNAPSHOT === 'off' ? null : new URL('./sources/snapshot/index-v1.json', import.meta.url).pathname;
  return {
    name: 'bs-quellen',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!datei || !existsSync(datei) || (req.url ?? '').split('?')[0] !== '/quellen/index-v1.json') return next();
        res.setHeader('content-type', 'application/json');
        createReadStream(datei).pipe(res);
      });
    },
    writeBundle(options) {
      if (!options.dir || !datei) return;
      if (!existsSync(datei)) { this.warn(`Entdecken: keine Liste unter ${datei} (QUELLEN setzen).`); return; }
      cpSync(datei, join(options.dir, 'quellen', 'index-v1.json'));
    },
  };
}

/**
 * Bootstrap Icons: die Symbole, die src/bs/ nennt, als kleine Bilder in der CSS (Maske in der Textfarbe) statt aus der
 * Schrift mit allen 2078 Symbolen; die Regeln der übrigen fallen weg. Gefunden wird jeder Name in Anführungszeichen und
 * jedes „bi-name“. Die Schrift selbst kommt nicht in den Build: keine Seite lädt sie, der Service Worker kopierte sie
 * aber im Hintergrund (134 kB, Audit-Schleife Runde 1, P7).
 * Mit dem Start kommen nur die Symbole der Startdateien; die übrigen lädt main.tsx gleich danach (SYMBOLE_REST), sonst
 * wären sie ein Drittel der Stile, auf die das erste Bild wartet (messung-web.md, M5).
 */
const START_DATEIEN = ['app.tsx', 'fenster.tsx', 'kartenteil.tsx', 'regal.tsx', 'regalextras.tsx', 'regalsuche.ts', 'regalwahl.tsx', 'startcover.tsx', 'ui.tsx'];
const SYMBOLE_REST = 'virtual:bs-symbole-rest.css', REST_DATEI = '/virtual/symbole-rest.css';
function symboleAlsBilder(): Plugin {
  const pkg = new URL('./node_modules/bootstrap-icons/', import.meta.url).pathname;
  const benutzt = (nurStart: boolean) => {
    const alle = new Set(Object.keys(JSON.parse(readFileSync(join(pkg, 'font/bootstrap-icons.json'), 'utf8'))));
    const namen = new Set<string>();
    const dir = new URL('./src/bs/', import.meta.url).pathname;
    for (const f of readdirSync(dir)) {
      if (nurStart ? !START_DATEIEN.includes(f) : !/\.(tsx?|css)$/.test(f)) continue;
      const t = readFileSync(join(dir, f), 'utf8');
      for (const m of t.matchAll(/['"`]([a-z0-9]+(?:-[a-z0-9]+)*)['"`]|bi-([a-z0-9]+(?:-[a-z0-9]+)*)|([a-z0-9]+(?:-[a-z0-9]+)*)\$\{/g)) {
        const n = m[1] ?? m[2] ?? m[3];
        for (const k of [n, `${n}-fill`]) if (alle.has(k)) namen.add(k);
      }
    }
    return namen;
  };
  const bild = (n: string) => {
    const svg = readFileSync(join(pkg, 'icons', `${n}.svg`), 'utf8');
    const innen = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s*\n\s*/g, '').replace(/"/g, "'");
    const voll = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>${innen}</svg>`;
    return `url("data:image/svg+xml,${voll.replace(/[%#<>"]/g, (c) => encodeURIComponent(c))}")`;
  };
  const regeln = (namen: string[]) => namen.map((n) => `.bi-${n}::before{--bi:${bild(n)}}`).join('')
    + (namen.length ? `${namen.map((n) => `.bi-${n}::before`).join(',')}{content:"";font-family:inherit!important;width:1em;height:1em;background-color:currentColor;-webkit-mask:var(--bi) center/contain no-repeat;mask:var(--bi) center/contain no-repeat}` : '');
  return {
    name: 'bs-symbole',
    enforce: 'pre',
    resolveId: (id) => (id === SYMBOLE_REST ? REST_DATEI : null),
    load(id) {
      if (id !== REST_DATEI) return null;
      const start = benutzt(true);
      return regeln([...benutzt(false)].filter((n) => !start.has(n)).sort());
    },
    transform(code, id) {
      if (!/bootstrap-icons[\\/]font[\\/]bootstrap-icons(\.min)?\.css/.test(id)) return;
      // Jedes Bild einmal (als --bi), eine gemeinsame Regel für alle mit der Maske; die Schrift-Regeln der übrigen
      // Symbole fallen weg (Audit 2, Nr. 65: vorher stand jedes Bild doppelt da, dazu 1861 Regeln für nie benutzte).
      // Die Schrift selbst fällt weg (@font-face): sonst käme die Datei in den Build und in die Kopien des Workers.
      let css = code.replace(/@font-face\s*\{[^}]*bootstrap-icons[^}]*\}/, '');
      css = css.replace(/\.bi-[a-z0-9-]+::before\{content:"[^"]*"\}/g, '');
      return css + regeln([...benutzt(true)].sort());
    },
  };
}

/**
 * Die Schriften der Sticker als woff2 (src/bs/fonts/) statt der ttf aus dem Paket. Das Paket bleibt im Bau genannt,
 * (als eigenes Modul mit Inhalt), sonst fehlte seine Lizenz in lizenzen.json (scripts/licenses.ts).
 */
function schriftenKlein(): Plugin {
  return {
    name: 'bs-schriften',
    enforce: 'pre',
    load(id) {
      const m = /@expo-google-fonts\/.*\/(\w+)\.ttf\?url$/.exec(id);
      return m ? `import datei from ${JSON.stringify(`${new URL('./src/bs/fonts/', import.meta.url).pathname}${m[1]}.woff2?url`)};\nconst adresse = datei;\nexport default adresse;` : null;
    },
  };
}

/**
 * Probe-Code (Foto-Modi, window.__bsFoto, Probe-Dialoge; src/bs/foto.ts) nur im Test-Build (Audit 2, Nr. 63): an mit
 * SOURCES_RELEASE_CHECK=off (so bauen die Prüfungen) oder BS_PROBEN=on, aus mit BS_PROBEN=off und im Build für die
 * Auslieferung. Source-Maps nur mit BS_MAPS=on, dann ohne Verweis in den Skripten (Nr. 67).
 */
const PROBEN = process.env.BS_PROBEN === 'on' || (process.env.BS_PROBEN !== 'off' && process.env.SOURCES_RELEASE_CHECK === 'off');
const MAPS = process.env.BS_MAPS === 'on' ? 'hidden' : false;

export default defineConfig(async (env) => {
  // Der Link „Desktop-App für Linux herunterladen“ in der Hilfe (src/features/help/desktopapp.ts).
  process.env.VITE_DESKTOP_DOWNLOAD_URL ??= 'https://github.com/FrEhsp/dudelino/releases/latest';
  const c = (await (base as any)(env)) as UserConfig;
  const flat = (c.plugins ?? []).flat(Infinity as 1) as any[];
  // Nicht der Service Worker der alten App (der hängt an index.html) und keine zweite Startseite: nur bootstrap.html.
  c.plugins = [...flat.filter((p) => p && !/pwa|first-screen|firstScreen/i.test(p.name ?? '')), symboleAlsBilder(), schriftenKlein(), loetplanDaten(), quellenListe(), bsPwaPlugin(env.mode !== 'test')];
  c.server = { ...c.server, port: 5174, strictPort: true };
  c.build = { ...c.build, outDir: 'dist-bs', sourcemap: MAPS, rolldownOptions: { ...(c.build as any)?.rolldownOptions, input: 'bootstrap.html' } } as any;
  c.define = { ...c.define, __DESK__: JSON.stringify(''), __LOETPLAN__: JSON.stringify(''), __BS_PROBEN__: JSON.stringify(env.command !== 'build' || PROBEN) };
  return c;
});
