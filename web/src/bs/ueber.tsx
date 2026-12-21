// „Über TonUINO Studio“ wie Adw.AboutDialog der GTK-App (main.ts ueber()): Logo, Name, wer es macht, Version,
// Webseite und die Lizenz. Unter „Lizenz“ die Lizenzen aller Teile aus lizenzen.json, wie LicenseDialog.tsx in 0.7.4.
import { useEffect, useState } from 'preact/hooks';
import { plat, platform } from '../app/state';
import { APP_VERSION, runsAs } from '../app/version';
import { filterNotices, LICENSE_FILE_NAME, loadLicenseFile, type LicenseFileResult, type NoticeEntry } from '../features/help/licensefile';
import { licenseLabel, licenseUrl, licenseWords } from '../features/help/notices';
import { Logo } from './app';
import { dialog, zeigeHilfe } from './fenster';
import { fotoModus } from './foto';
import { Callout, Dialog, Group, Icon, Knopf, Row, Spinner } from './ui';
import './entdecken.css';

const WEBSITE = 'https://www.voss.earth/tonuino/';
const GPL = 'https://www.gnu.org/licenses/gpl-3.0.html';
const oeffne = (url: string) => void plat().openExternal(url);

/** Ein Paket: aufgeklappt seine Lizenztexte (erst dann auf der Seite, zusammen sind es Megabytes). */
function Paket({ e, texte }: { e: NoticeEntry; texte: string[] }) {
  const [offen, setOffen] = useState(false);
  const woerter = e.license ? licenseWords(e.license) : [];
  return (
    <>
      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <span class="row-text">
          <span class="row-title">{e.name} <span class="dim-label caption numeric">{e.version}</span></span>
          <span class="row-sub">{e.license ? licenseLabel(e.license) : 'Lizenz nicht angegeben'}</span>
        </span>
        <span class="row-suffix"><Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {offen ? (
        <div class="list-group-item">
          {e.authors ? <div class="caption dim-label">Von {e.authors}</div> : null}
          {e.url ? <div class="caption"><a href={e.url} target="_blank" rel="noreferrer" onClick={(ev) => { ev.preventDefault(); oeffne(e.url!); }}>{e.url}</a></div> : null}
          {e.texts.length ? e.texts.map((i) => <pre key={i} class="ueber-lizenztext caption mt-2 mb-0">{texte[i]}</pre>) : (
            <p class="caption dim-label mt-2 mb-0">
              Das Paket bringt keinen eigenen Lizenztext mit.{' '}
              {woerter.length ? <>Es steht unter {woerter.map((w, i) => { const href = w.licence ? licenseUrl(w.text) : undefined; return href ? <a key={i} href={href} target="_blank" rel="noreferrer" onClick={(ev) => { ev.preventDefault(); oeffne(href); }}>{w.text}</a> : w.text; })}.</> : null}
            </p>
          )}
        </div>
      ) : null}
    </>
  );
}

function Lizenzen() {
  const [r, setR] = useState<LicenseFileResult | null>(null);
  const [suche, setSuche] = useState('');
  useEffect(() => {
    let lebt = true;
    void loadLicenseFile((url, init) => fetch(url, init), new URL(LICENSE_FILE_NAME, document.baseURI).href).then((x) => { if (lebt) setR(x); });
    return () => { lebt = false; };
  }, []);
  if (!r) return <div class="d-flex gap-2 align-items-center dim-label"><Spinner /> Lizenztexte werden geladen …</div>;
  if (r.kind === 'missing') return <Callout>Lizenztexte fehlen in dieser Vorschau.</Callout>;
  if (r.kind === 'error') return <Callout tone="danger">{r.message}</Callout>;
  // Die Rust-Pakete stecken nur in der Desktop-App.
  const desktop = platform.value?.kind === 'desktop';
  const npm = filterNotices(r.file.npm, suche);
  const rust = desktop ? filterNotices(r.file.rust, suche) : [];
  return (
    <>
      <div class="search-entry mb-3">
        <Icon name="search" />
        <input class="form-control" type="search" value={suche} placeholder="Paket suchen, zum Beispiel preact" aria-label="Paket suchen" autocomplete="off" onInput={(e) => setSuche(e.currentTarget.value)} />
      </div>
      {npm.length ? <Group title={`Programmteile und Schriften (${npm.length === r.file.npm.length ? npm.length : `${npm.length} von ${r.file.npm.length}`})`}>{npm.map((e) => <Paket key={`${e.name}@${e.version}`} e={e} texte={r.file.texts} />)}</Group> : null}
      {rust.length ? <Group title={`Rust-Pakete der Desktop-App (${rust.length})`}>{rust.map((e) => <Paket key={`${e.name}@${e.version}`} e={e} texte={r.file.texts} />)}</Group> : null}
      {!npm.length && !rust.length ? <p class="dim-label">Kein Paket passt zu „{suche.trim()}“.</p> : null}
    </>
  );
}

function UeberDialog({ zu }: { zu: () => void }) {
  const [seite, setSeite] = useState<'start' | 'lizenz'>('start');
  const zurueck = seite !== 'start' ? <Knopf art="flat" circular icon="chevron-left" label="Zurück" onClick={() => setSeite('start')} /> : undefined;
  if (seite === 'lizenz') {
    return (
      <Dialog titel="Lizenz" zu={zu} groesse="lg" start={zurueck}>
        <p>Dudelino ist freie Software unter der GNU General Public License, Version 3 oder später (GPL-3.0-or-later). Nutzen, Weitergeben und Verändern erlaubt, Veränderungen unter derselben Lizenz. Ohne Gewähr.</p>
        <div class="list-group boxed mb-4"><Row icon="file-text" title="Text der GPL 3.0" extern onClick={() => oeffne(GPL)} /></div>
        <h2 class="heading fs-6 mb-1">Bausteine anderer Projekte</h2>
        <Lizenzen />
      </Dialog>
    );
  }
  return (
    <Dialog titel="" ariaLabel="Über Dudelino" zu={zu} groesse="sm">
      <div class="text-center pt-1 pb-3">
        <Logo hoehe={48} />
        <h1 class="title-1 mt-3 mb-1">Dudelino</h1>
        <div>Frank und Claude</div>
        <span class="badge rounded-pill text-bg-primary bg-opacity-10 text-accent mt-2 px-3 py-2 fs-6 numeric">{APP_VERSION}</span>
        <p class="dim-label mt-3 mb-0">Titel, Karten und Sticker für die TonUINO-Box.</p>
        <p class="dim-label caption mb-0">{runsAs(platform.value)} · Ein unabhängiges Projekt, nicht das offizielle TonUINO-Projekt.</p>
      </div>
      <div class="list-group boxed mb-3">
        <Row title="Webseite" extern onClick={() => oeffne(WEBSITE)} />
        <Row title="Danke und Kontakt" chevron onClick={() => { zu(); zeigeHilfe('ueber'); }} />
      </div>
      <div class="list-group boxed">
        <Row title="Lizenz" subtitle="GPL-3.0-or-later und die Lizenzen der Teile" chevron onClick={() => setSeite('lizenz')} />
      </div>
    </Dialog>
  );
}

export function ueber() {
  void dialog((zu) => <UeberDialog zu={() => zu()} />);
}

fotoModus('ueber', (a) => {
  ueber();
  if (a === 'lizenz') setTimeout(() => [...document.querySelectorAll<HTMLElement>('.modal .row-item')].find((b) => b.textContent?.startsWith('Lizenz'))?.click(), 100);
});
