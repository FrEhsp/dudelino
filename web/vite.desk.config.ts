// Die Oberfläche der Windows-App (Fluent UI von Microsoft) und der Mac-App (Bausteine von macOS), für das Tauri-Fenster:
// Ohne DESK: das System, auf dem gebaut wird (npm run build:desk, so ruft es Tauri auf).
//   npm run build:desk                                       (fürs Paket, Lötpläne daneben in dist-desk/<os>-dateien)
//   DESK=win npx vite build --config vite.desk.config.ts     (zum Ansehen im Browser, nach dist-desk/win)
//   DESK=mac npx vite build --config vite.desk.config.ts     (nach dist-desk/mac)
//   DESK=win npx vite --config vite.desk.config.ts           (Vorschau im Browser, http://localhost:5175/bootstrap.html)
// Seiten und Abläufe sind die der Web-Version (src/bs). Ausgetauscht werden hier nur vier Module, siehe TAUSCH:
//   src/bs/main.tsx   → src/desk/main.tsx       Start mit der Tauri-Platform (im Browser: Web-Platform, zum Ansehen)
//   src/bs/ui.tsx     → src/desk/<win|mac>/ui.tsx   die Bausteine (Knopf, Zeile, Dialog, Menü …)
//   src/desk/stile.ts → src/desk/<win|mac>/stile.ts   die Stylesheets (statt bootstrap.css und adwaita.css)
//   src/desk/system.tsx → src/desk/<win|mac>/system.tsx   Hülle und Leiste des Fensters
// Eine Datei unter src/desk/ bekommt mit denselben Pfaden das Original (so baut ui.tsx darauf auf).
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { defineConfig, type Plugin, type UserConfig } from 'vite';

const DESK = (process.env.DESK ?? (process.platform === 'darwin' ? 'mac' : 'win')) === 'mac' ? 'mac' : 'win';
// Vor dem Laden der anderen Configs: vite.config.ts liest daraus, dass es die Desktop-App ist.
process.env.TAURI_ENV_PLATFORM ||= DESK === 'mac' ? 'darwin' : 'windows';
// Hier fragt die App nach neuen Fassungen; laden darf sie nur von dort (src-tauri/src/update.rs).
process.env.VITE_RELEASES_URL ??= 'https://api.github.com/repos/FrEhsp/dudelino/releases/latest';

const src = (p: string) => new URL(`./src/${p}`, import.meta.url).pathname;
const TAUSCH: Record<string, string> = {
  [src('bs/main.tsx')]: src('desk/main.tsx'),
  [src('bs/ui.tsx')]: src(`desk/${DESK}/ui.tsx`),
  [src('desk/stile.ts')]: src(`desk/${DESK}/stile.ts`),
  [src('desk/system.tsx')]: src(`desk/${DESK}/system.tsx`),
};

function tauschen(): Plugin {
  return {
    name: 'desk-tauschen',
    enforce: 'pre',
    async resolveId(quelle, von, opt) {
      if (!/(^|\/)(main|ui|system|stile)(\.tsx)?$/.test(quelle)) return null;
      if (von?.includes(`${sep}src${sep}desk${sep}`) && !/(system|stile)$/.test(quelle)) return null;
      const r = await this.resolve(quelle, von, { ...opt, skipSelf: true });
      return r && TAUSCH[r.id] ? { ...r, id: TAUSCH[r.id] } : null;
    },
  };
}

/** Die Lötpläne liegen als .svgz bei; die PNGs sind nur der Rückfall für alte Browser und machen 100 MB aus. teilen.png ist das Vorschaubild der Webseite. */
function ohnePngs(): Plugin {
  return {
    name: 'desk-ohne-pngs',
    writeBundle: { order: 'post', sequential: true, handler(o) { if (o.dir) for (const p of [join('bs-loetplan', 'gesamt', 'bilder'), 'teilen.png']) rmSync(join(o.dir, p), { recursive: true, force: true }); } },
  };
}

/** Fürs Paket (--mode paket): die Lötpläne aus der Oberfläche heraus nach dist-desk/<os>-dateien. Sie liegen als Dateien neben
 *  dem Programm (bundle.resources), src-tauri/src/loetplan.rs reicht sie der Seite. */
function plaeneDaneben(): Plugin {
  return {
    name: 'desk-plaene-daneben',
    writeBundle: { order: 'post', sequential: true, handler(o) {
      if (!o.dir) return;
      const ziel = `${o.dir}-dateien`;
      rmSync(ziel, { recursive: true, force: true });
      mkdirSync(ziel);
      renameSync(join(o.dir, 'bs-loetplan'), join(ziel, 'bs-loetplan'));
    } },
  };
}

/** Die Startseite ohne das, was nur im Netz gilt (Vorschau beim Teilen), und ohne die Kopfleiste der Web-Version: das Fenster
 *  steht leer da, bis die App zeichnet, auf dem Mac und in Windows 11 mit dem Material des Systems. */
function startseite(): Plugin {
  return {
    name: 'desk-startseite',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html
        .replace(/\s*<!-- Vorschau beim Teilen[\s\S]*?-->/, '')
        .replace(/\s*<meta (?:property="og:|name="twitter:)[^>]*>/g, '')
        .replace(/<title>[^<]*<\/title>/, '<title>Dudelino</title>')
        .replace('</style>', `  #start .kopf { display: none; }\n      ${DESK === 'mac' ? 'body, [data-bs-theme] body { background: transparent; }' : "body { background: #f5f5f5; }\n      [data-bs-theme='dark'] body { background: #141414; }\n      .mica body, .mica[data-bs-theme] body { background: transparent; }"}\n    </style>`),
    },
  };
}

export default defineConfig(async (env) => {
  const bs = (await import('./vite.bs.config.ts')).default as unknown as (e: typeof env) => Promise<UserConfig>;
  const c = await bs(env);
  const paket = env.mode === 'paket';
  // Kein Service Worker und kein Manifest: die App liegt im Programm.
  c.plugins = [tauschen(), ...(c.plugins ?? []).filter((p) => (p as Plugin | null)?.name !== 'tonuino-bs-pwa'), startseite(), ohnePngs(), ...(paket ? [plaeneDaneben()] : [])];
  c.server = { ...c.server, port: 5175, strictPort: true };
  c.build = { ...c.build, outDir: `dist-desk/${DESK}`, emptyOutDir: true };
  c.define = { ...c.define, __DESK__: JSON.stringify(DESK), __LOETPLAN__: JSON.stringify(!paket ? '' : DESK === 'win' ? 'http://loetplan.localhost/' : 'loetplan://localhost/') };
  return c;
});
