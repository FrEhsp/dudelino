// „SD-Karte prüfen“ wie gesundheit.ts der GTK-App und HealthDialog.tsx in 0.7.4: was mit der SD-Karte nicht stimmt,
// einzeln oder alles reparieren. Die Reparaturen selbst (planFix, runRepair, repairAll) sind die der App.
// Dazu „Gründlich prüfen“ wie ThoroughDialog.tsx: jede MP3 einmal ganz lesen.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { card, catalogAfterRepair, healthContext, rescan, runRepair, saveAfterRepair, setCover, settings, updateCatalog } from '../app/state';
import { canChangeCard } from '../app/pending';
import { formatBytes, plural } from '../app/format';
import { writeGuard } from '../app/writeguard';
import { checkHealth, type Issue } from '../core/tonuino/health';
import { isAutoFixable, KEEP_WORDS_LINE, noteNewFolder, planFix, repairAll, touchedFolders, type RepairPlan, type StepFailure } from '../core/tonuino/repair';
import { folderName, type SdScan } from '../core/tonuino/sd';
import { byFolder, thoroughCheck, thoroughTargets, thoroughVerdict, type ThoroughProgress, type ThoroughResult } from '../core/tonuino/thorough';
import { normalizeCover } from '../ui/image';
import { discoverFolder } from '../features/box/discover';
import { dialog, fehlerText, folgeLink, meldung, nachladen, popZu, tab, zeigeFach, meldeFehler } from './fenster';
import { AnhaltenKnopf, useKarte } from './fachdialoge';
import { fotoModus } from './foto';
import { Callout, Dialog, Group, Icon, Knopf, Progress, Row, StatusPage } from './ui';
import './entdecken.css';
// Erst bei Bedarf laden: ansagen.tsx zieht die Werkstatt-Werkzeuge mit (Audit 1, Nr. 77).
// Like GTK gesundheit.ts: "Ansagen aufspielen" opens the dialog that does it, not the page with a second such button.
const ansagenAufspielen = () => void nachladen(() => import('./ansagen')).then((m) => m?.ansagenDialog());
import { karteAufbauen } from './aufbauen';
import { paket, paketWartet } from './paket';
// Meldet den Foto-Modus „inhaltsliste“ an, bis das Box-Menü sie selbst lädt.
import './inhaltsliste';

const ICON = { error: ['exclamation-octagon', 'danger'], warning: ['exclamation-triangle', 'warning'], info: ['info-circle', 'accent'] } as const;
const HELPER_WAITING = 'Nichts verloren. Ein Teil der Dateien wartet im Hilfsordner der App.';
const WARTET = 'Das Paket für die SD-Karte wartet noch.';

function itemsLabel(items: string[], total = items.length) {
  const folders = items.filter((x) => x.endsWith('/')).length;
  const n = Math.max(total, items.length);
  const label = folders === items.length ? `${n} ${n === 1 ? 'betroffener Ordner' : 'betroffene Ordner'}` : `${n} betroffene ${folders ? 'Dateien und Ordner' : n === 1 ? 'Datei' : 'Dateien'}`;
  return n > items.length ? `${label}, hier die ersten ${items.length}` : label;
}

async function fillFromFiles(scan: SdScan, n: number) {
  const s = card.value!;
  const name = folderName(n);
  const d = await discoverFolder(s.volume.root, scan, n);
  if (!d) throw new Error(`Keine Titel in Ordner ${name}.`);
  await updateCatalog((c) => {
    const known = c.folders[name];
    if (known?.tracks.length) return;
    c.folders[name] = known ? { ...d.entry, ...known, tracks: d.entry.tracks, updatedAt: Date.now() } : d.entry;
  }, { touchFolders: [n] });
  return d.cover;
}
async function takeCover(scan: SdScan, take: { folder: number; file: string }) {
  const s = card.value!;
  const name = folderName(take.folder);
  if (!s.catalog?.folders[name]) await fillFromFiles(scan, take.folder);
  const bytes = await (await s.volume.root.dir(name)).read(take.file);
  const img = await normalizeCover(bytes, /\.png$/i.test(take.file) ? 'image/png' : 'image/jpeg');
  await setCover(take.folder, img.data, img.mimeType, 'Datei');
  if (!card.value?.catalog?.folders[name]?.cover) throw new Error('Cover nicht im Katalog der SD-Karte gespeichert.');
}
async function completeNewFolder(scan: SdScan, n: number) {
  try {
    const cover = await fillFromFiles(scan, n);
    if (cover && !card.value?.catalog?.folders[folderName(n)]?.cover) await setCover(n, cover.data, cover.mimeType, 'Datei');
  } catch { /* Titel kommen später von der Seite des Ordners */ }
}
function skippedHints(skipped: StepFailure[]) {
  if (!skipped.length) return [];
  const topLevelOnly = skipped.every((x) => x.step.op === 'delete' && x.step.path.length === 1);
  return [topLevelOnly ? 'Diese Dateien liegen außerhalb der Ordner der Box und stören meist nicht.' : 'Diese Dateien ließen sich nicht löschen.'];
}

/** A line of the result; with `ok` it gets a symbol, as the GTK app's rows do. */
type Zeile = string | { text: string; ok: boolean };

type Modus =
  | { k: 'liste' }
  | { k: 'plan'; issue: Issue; plan: RepairPlan }
  | { k: 'alle'; issues: Issue[] }
  | { k: 'laeuft'; titel: string; done: number; total: number }
  | { k: 'ergebnis'; titel: string; zeilen: Zeile[]; ok: boolean }
  | { k: 'wartet' }
  | { k: 'gruendlich' };

/** Eine Aufklappzeile mit Knopf daneben (kein Knopf im Knopf); wird es eng, rutscht der Knopf unter den Titel. */
function Aufklapp({ title, subtitle, knopf, children }: { title: ComponentChildren; subtitle?: ComponentChildren; knopf?: ComponentChildren; children: ComponentChildren }) {
  const [offen, setOffen] = useState(false);
  return (
    <>
      <div class="list-group-item row-item gesund-zeile">
        <button type="button" class="gesund-auf" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          <span class="row-text"><span class="row-title">{title}</span>{subtitle ? <span class="row-sub">{subtitle}</span> : null}</span>
          <Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" />
        </button>
        {knopf ? <span class="gesund-knopf">{knopf}</span> : null}
      </div>
      {offen ? <div class="list-group-item p-0 expander-body"><div class="list-group list-group-flush">{children}</div></div> : null}
    </>
  );
}

function GesundheitDialog({ zu, fix }: { zu: () => void; fix?: Issue }) {
  useKarte();
  const s = card.value;
  const [m, setM] = useState<Modus>({ k: 'liste' });
  const packaged = s?.volume.access === 'snapshot';
  const back = () => (fix ? zu() : setM({ k: 'liste' }));

  const startFix = (issue: Issue) => {
    const sc = card.peek();
    if (!issue.fix || !sc?.scan) return back();
    if (!canChangeCard()) return setM({ k: 'wartet' });
    if (issue.fix.kind === 'install-system-sounds') { zu(); ansagenAufspielen(); return; }
    if (issue.fix.kind === 'confirm-fat32') {
      void updateCatalog((c) => { c.formatChecked = Date.now(); }).then(() => meldung('Notiert.'), (e) => meldeFehler(`Speichern auf der SD-Karte nicht möglich: ${fehlerText(e)}`));
      return back();
    }
    try { setM({ k: 'plan', issue, plan: planFix(sc.scan, issue.fix, { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog }) }); }
    catch (e) { meldeFehler(`Reparatur gerade nicht möglich: ${fehlerText(e)}`); back(); }
  };
  useEffect(() => { if (fix) startFix(fix); }, []);

  const laufend = (titel: string, done: number, total: number) => setM({ k: 'laeuft', titel, done, total });
  const ergebnis = (titel: string, zeilen: Zeile[], ok: boolean) => setM({ k: 'ergebnis', titel, zeilen, ok });

  const runPlan = async (plan: RepairPlan) => {
    const sc = card.peek()!;
    if (plan.takeCover && sc.scan) {
      laufend(`${plan.takeCover.file} wird als Cover übernommen …`, 0, 1);
      try { await takeCover(sc.scan, plan.takeCover); }
      catch (e) { return ergebnis('Cover nicht übernommen', [fehlerText(e), 'Nichts gelöscht.'], false); }
    }
    laufend(plan.title, 0, plan.steps.length);
    try {
      const { result, done, scan } = await runRepair(plan, { kind: 'repair', onProgress: (p) => laufend(plan.title, p.done, p.total), prepare: (c, sofar) => noteNewFolder(c, plan, sofar) });
      if (plan.newTitle && done.length && scan) await completeNewFolder(scan, plan.newTitle.folder);
      const problems = [...result.skipped.map((x) => x.message), ...plan.leftovers];
      if (result.error) ergebnis('Reparatur unterbrochen', [result.error.message, scan?.tempDirs.length ? HELPER_WAITING : 'Nichts verloren.'], false);
      else if (problems.length) ergebnis('Nicht alles hat geklappt', [...problems.map((p) => `• ${p}`), ...skippedHints(result.skipped)], false);
      else if (packaged) ergebnis(`${plan.title}: erledigt`, ['Die Änderung kommt mit dem nächsten Paket auf die SD-Karte.'], true);
      else { meldung(`${plan.title}: erledigt.`); back(); }
    } catch (e) { ergebnis('Reparatur unterbrochen', [fehlerText(e)], false); }
  };

  const runAll = async () => {
    const sc = card.peek()!;
    laufend('Alles reparieren', 0, 1);
    try {
      const touched = new Set<number>(), renamed: number[] = [];
      const result = await writeGuard.during('repair', () =>
        repairAll(sc.volume.root, (scan) => checkHealth(scan, healthContext(card.value ?? sc)), {
          planOptions: { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog },
          onExecuted: async (_i, plan, done) => {
            await catalogAfterRepair(plan, done, (c) => noteNewFolder(c, plan, done));
            for (const n of touchedFolders(done)) touched.add(n);
            if (plan.newTitle && done.length) renamed.push(plan.newTitle.folder);
          },
          onProgress: (p) => laufend(p.issue.title, p.done, p.total),
        }).then(async (r) => { const scan = await rescan().catch(() => undefined); await saveAfterRepair([...touched], scan).catch(() => undefined); return { ...r, fresh: scan }; }));
      if (result.fresh) for (const n of renamed) await completeNewFolder(result.fresh, n);
      const skipped = result.steps.flatMap((st) => st.skipped);
      // Named after the repair, not after the problem: "Lücken in Ordner 07 schließen: erledigt", not "✓ Titelnummern fehlen".
      const lines: Zeile[] = result.steps.map((st) => (st.error ? { text: `${st.plan.title}: ${st.error}`, ok: false } : st.skipped.length ? { text: `${st.plan.title}: nur zum Teil`, ok: false } : { text: `${st.plan.title}: erledigt`, ok: true }));
      for (const l of result.leftovers) lines.push(`• ${l}`);
      lines.push(...skippedHints(skipped));
      if (result.error && result.scan.tempDirs.length) lines.push(HELPER_WAITING);
      const ok = !result.error && !skipped.length && !result.leftovers.length;
      ergebnis(ok ? 'Fertig repariert' : 'Nicht alles hat geklappt', lines, ok);
    } catch (e) { ergebnis('Reparatur unterbrochen', [fehlerText(e)], false); }
  };

  if (!s?.report) return null;
  const report = s.report;
  const fixable = report.issues.filter(isAutoFixable);

  if (m.k === 'gruendlich') return <Gruendlich zu={zu} zurueck={back} />;
  if (m.k === 'wartet') {
    return (
      <Dialog titel="Erst das Paket auf die SD-Karte" zu={back} groesse="sm" footer={<><Knopf onClick={back}>Zurück</Knopf><Knopf art="suggested" onClick={() => { zu(); paketWartet(); }}>Zum Paket</Knopf></>}>
        <p class="mb-0">{WARTET}</p>
      </Dialog>
    );
  }
  if (m.k === 'laeuft') {
    return (
      <Dialog titel="SD-Karte wird repariert …" zu={() => undefined} fest groesse="md">
        <div class="d-flex flex-column gap-3 py-3">
          <div class="dim-label">{m.titel}</div>
          <Progress wert={m.total ? m.done / m.total : undefined} label={m.titel} />
          <Callout tone="warning">SD-Karte nicht herausziehen und Dudelino nicht schließen, bis alles fertig ist.</Callout>
        </div>
      </Dialog>
    );
  }
  if (m.k === 'ergebnis') {
    return (
      <Dialog titel={m.titel} zu={back} groesse="md"
        footer={packaged && m.ok ? <><Knopf onClick={back}>Weiter</Knopf><Knopf art="suggested" icon="download" onClick={() => { zu(); paket(); }}>Paket herunterladen</Knopf></> : <Knopf art="suggested" onClick={back}>Weiter</Knopf>}>
        <div class="list-group boxed">{m.zeilen.map((z, i) => typeof z === 'string' ? <Row key={i} title={z} />
          : <Row key={i} icon={z.ok ? 'check-circle' : 'x-circle'} iconTone={z.ok ? 'success' : 'danger'} title={z.text} />)}</div>
      </Dialog>
    );
  }
  if (m.k === 'plan') {
    const { issue, plan } = m;
    return (
      <Dialog titel={plan.title} zu={back} groesse="md"
        footer={<><Knopf onClick={back}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => (plan.steps.length ? void runPlan(plan) : back())}>{plan.steps.length ? 'Jetzt reparieren' : 'Nichts zu tun'}</Knopf></>}>
        {issue.fixWarning ? <Callout tone="warning">{issue.fixWarning}</Callout> : null}
        <Group title="Das passiert">{plan.summary.filter((l) => l && !(issue.fixWarning && l === KEEP_WORDS_LINE)).slice(0, 30).map((l, i) => <Row key={i} title={l} />)}</Group>
        {plan.leftovers.length ? <Group title="Bleibt übrig (nicht sicher lösbar)">{plan.leftovers.map((l, i) => <Row key={i} title={l} />)}</Group> : null}
      </Dialog>
    );
  }
  if (m.k === 'alle') {
    const warnungen = [...new Set(m.issues.map((i) => i.fixWarning).filter(Boolean))] as string[];
    return (
      <Dialog titel="Alles reparieren?" zu={back} groesse="md"
        footer={<><Knopf onClick={back}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => void runAll()}>Jetzt reparieren</Knopf></>}>
        <Group title="Wird nacheinander behoben">{m.issues.map((i) => <Row key={i.id} title={i.title} />)}</Group>
        <p class="dim-label">Titel werden dabei nur umbenannt oder verschoben, nie gelöscht. Versteckte Systemdateien werden entfernt.</p>
        {warnungen[0] ? <Callout tone="warning">{warnungen[0]}</Callout> : null}
      </Dialog>
    );
  }

  // Die Liste
  const okTitel = report.issues.some((i) => i.id === 'fs-unknown' || i.id === 'not-a-card') ? 'Ordner und Dateien sind in Ordnung' : 'Die SD-Karte ist in Ordnung';
  const alleFragen = (issues: Issue[]) => setM(canChangeCard() ? { k: 'alle', issues } : { k: 'wartet' });
  const gruppen = new Map<string, Issue[]>();
  for (const issue of report.issues) {
    const k = issue.folder !== undefined ? issue.id.split(':')[0] : issue.id;
    gruppen.set(k, [...(gruppen.get(k) ?? []), issue]);
  }
  const fixKnopf = (issue: Issue) => (
    <Knopf art={issue.severity === 'error' && !fixable.length ? 'suggested' : 'default'} onClick={() => startFix(issue)}>
      {(issue.fix?.kind === 'install-system-sounds' ? 'Ansagen aufspielen' : issue.fixLabel) ?? 'Beheben'}
    </Knopf>
  );
  const hilfeZeile = (issue: Issue) => issue.help ? <Row title="Mehr dazu in der Hilfe" icon="question-circle" chevron onClick={() => { zu(); folgeLink(issue.help!); }} /> : null;
  const symbol = (i: Issue) => <Icon name={ICON[i.severity][0]} class={`text-${ICON[i.severity][1] === 'accent' ? 'accent' : ICON[i.severity][1] + '-adw'}`} />;
  return (
    <Dialog titel={report.status === 'ok' ? okTitel : 'SD-Karte prüfen'} zu={zu} groesse="lg"
      footer={fixable.length ? <Knopf art="suggested" icon="wrench" onClick={() => alleFragen(fixable)}>Alles reparieren</Knopf> : undefined}>
      {!report.issues.length ? (
        <StatusPage compact icon="check-circle" title={okTitel} desc="Keine Probleme gefunden." />
      ) : (
        <Group>
          {[...gruppen.values()].map((liste) => {
            const issue = liste[0];
            if (liste.length > 1) {
              const alle = liste.filter(isAutoFixable);
              return (
                <Aufklapp key={issue.id} title={<span class="d-inline-flex gap-2 align-items-baseline">{symbol(issue)}{issue.title.replace(/^[^:]+:\s*/, '')}</span>} subtitle={`${liste.length} Ordner`}
                  knopf={alle.length > 1 ? <Knopf onClick={() => alleFragen(alle)}>Alle beheben</Knopf> : undefined}>
                  {issue.detail ? <Row title={<span class="dim-label">{issue.detail}</span>} /> : null}
                  {liste.map((x) => { const n = folderName(x.folder!); return <Row key={x.id} title={`${n}  ${s.catalog?.folders[n]?.title ?? ''}`.trim()} suffix={x.fix ? fixKnopf(x) : undefined} />; })}
                  {hilfeZeile(issue)}
                </Aufklapp>
              );
            }
            const auf = !!(issue.detail || issue.items?.length || issue.help);
            if (!auf) return <Row key={issue.id} prefix={symbol(issue)} title={issue.title} suffix={issue.fix ? fixKnopf(issue) : undefined} />;
            return (
              <Aufklapp key={issue.id} title={<span class="d-inline-flex gap-2 align-items-baseline">{symbol(issue)}{issue.title}</span>}
                knopf={issue.fix ? fixKnopf(issue) : undefined}>
                {issue.detail ? <Row title={<span class="dim-label">{issue.detail}</span>} /> : null}
                {issue.items?.length ? <Row title={<span class="dim-label">{itemsLabel(issue.items, issue.itemsTotal)}</span>} /> : null}
                {issue.items?.map((x) => <Row key={x} title={<code class="text-break">{x}</code>} />)}
                {hilfeZeile(issue)}
              </Aufklapp>
            );
          })}
        </Group>
      )}
      <Group title="Spielt die Box trotzdem nicht richtig?">
        <Row icon="arrow-repeat" title="SD-Karte neu aufbauen …" chevron onClick={() => { zu(); if (packaged) paket(); else karteAufbauen('rebuild'); }} />
        {s.scan ? <Row icon="search" title="Gründlich prüfen …" subtitle="Liest jede MP3 einmal ganz." chevron onClick={() => setM({ k: 'gruendlich' })} /> : null}
      </Group>
    </Dialog>
  );
}

// ---------- Gründlich prüfen ----------
type GStand = { k: 'frage' } | { k: 'laeuft'; p: ThoroughProgress } | { k: 'fertig'; r: ThoroughResult };

function Gruendlich({ zu, zurueck }: { zu: () => void; zurueck: () => void }) {
  const s = useKarte();
  const scan = s.scan!;
  const ziele = thoroughTargets(scan);
  const bytes = ziele.reduce((n, t) => n + t.size, 0);
  const [st, setSt] = useState<GStand>({ k: 'frage' });
  const ab = useRef<AbortController | null>(null);
  useEffect(() => () => ab.current?.abort(), []);
  const packaged = s.volume.access === 'snapshot';
  const start = async () => {
    const c = new AbortController();
    ab.current = c;
    setSt({ k: 'laeuft', p: { done: 0, total: ziele.length, bytesDone: 0, bytesTotal: bytes } });
    const r = await thoroughCheck(s.volume.root, scan, { signal: c.signal, onProgress: (p) => setSt({ k: 'laeuft', p }) });
    if (ab.current === c) setSt({ k: 'fertig', r });
  };
  const neuAufbauen = (umziehen: boolean) => { zu(); if (packaged) paket(); else karteAufbauen(umziehen ? 'move' : 'rebuild'); };
  const zumOrdner = (n: number) => { zu(); popZu(); tab.value = 'box'; zeigeFach(n); };
  const laeuft = st.k === 'laeuft';
  const Dateien = ({ titel, files }: { titel: string; files: ThoroughResult['damaged'] }) => files.length ? (
    <Group title={titel}>
      {byFolder(files).map((g) => <Row key={g.folder} icon="folder2-open" title={`Ordner ${g.folderName}`} subtitle={`${g.files.slice(0, 6).join(', ')}${g.files.length > 6 ? ` und ${g.files.length - 6} weitere` : ''}`} chevron onClick={() => zumOrdner(g.folder)} />)}
    </Group>
  ) : null;
  return (
    <Dialog titel="Gründlich prüfen" zu={zu} fest={laeuft} groesse="md"
      footer={laeuft ? <AnhaltenKnopf icon="stop-fill" onClick={() => ab.current?.abort()} />
        : st.k === 'frage' ? <><Knopf onClick={zurueck}>Zurück</Knopf><Knopf art="suggested" disabled={!ziele.length} onClick={() => void start()}>Prüfen</Knopf></>
        : <><Knopf onClick={zurueck}>Zurück zur Prüfung</Knopf><Knopf art="suggested" onClick={zu}>Fertig</Knopf></>}>
      {st.k === 'frage' ? (
        <>
          <p>Jede MP3 wird einmal ganz gelesen. So zeigen sich kaputte Dateien und eine schwache SD-Karte.</p>
          <p class="dim-label mb-0">{plural(ziele.length, 'Datei', 'Dateien')}, {formatBytes(bytes)}. Dauert eine Weile. Nichts wird geändert.</p>
        </>
      ) : null}
      {st.k === 'laeuft' ? (
        <div class="d-flex flex-column gap-2 py-3">
          <Progress wert={st.p.bytesTotal ? st.p.bytesDone / st.p.bytesTotal : 0} label="Gründlich prüfen" />
          <span class="dim-label caption">{st.p.done} von {st.p.total} Dateien{st.p.current ? ` · Ordner ${st.p.current.folderName}, ${st.p.current.file}` : ''}</span>
        </div>
      ) : null}
      {st.k === 'fertig' ? (() => {
        const r = st.r;
        const urteil = thoroughVerdict(r);
        const gelesen = `${plural(r.checked, 'Datei', 'Dateien')} gelesen${r.stopped ? ', dann angehalten' : ''}.`;
        return (
          <>
            {urteil === 'fine' ? <Callout tone="success">{r.stopped ? 'Bis hierher ist alles in Ordnung.' : 'Alle MP3s in Ordnung, ohne Lesefehler.'} {gelesen}</Callout> : null}
            {urteil === 'wearing' ? (
              <Callout tone="danger">
                <strong class="d-block">Die SD-Karte geht vermutlich kaputt.</strong>
                {plural(r.unreadable.length, 'Datei ließ', 'Dateien ließen')} sich nicht lesen.
                <div class="d-flex flex-wrap gap-2 mt-2"><Knopf onClick={() => neuAufbauen(true)}>Auf eine neue SD-Karte umziehen …</Knopf><Knopf onClick={() => neuAufbauen(false)}>SD-Karte neu aufbauen …</Knopf></div>
              </Callout>
            ) : null}
            {r.damaged.length ? <Callout tone="warning">{plural(r.damaged.length, 'MP3 ist', 'MP3s sind')} innen kaputt. Die Box stockt oder springt dort.</Callout> : null}
            {urteil !== 'fine' ? <p class="dim-label caption">{gelesen}</p> : null}
            <Dateien titel="Kaputt" files={r.damaged} />
            <Dateien titel="Nicht lesbar" files={r.unreadable} />
          </>
        );
      })() : null}
    </Dialog>
  );
}

/** Der Gesundheitscheck. `fix`: gleich diese eine Reparatur (aus „Noch zu tun“), danach zu. */
export function gesundheit(fix?: Issue) {
  const s = card.peek();
  if (!s?.report) { meldung('Keine SD-Karte geöffnet.'); return; }
  if (fix?.fix?.kind === 'install-system-sounds') { ansagenAufspielen(); return; }
  // Ohne SD-Karte geht er zu (fenster.tsx); eine eingelesene Kopie (Firefox, Safari) bleibt auch ohne Karte offen.
  void dialog((zu) => <GesundheitDialog zu={() => zu()} fix={fix} />, { karte: s.volume.access !== 'snapshot' });
}

/** „Gründlich prüfen“ allein (z. B. aus „Für Bastler“). */
export function gruendlichPruefen() {
  if (!card.peek()?.scan) { meldung('Keine SD-Karte geöffnet.'); return; }
  void dialog((zu) => <Gruendlich zu={() => zu()} zurueck={() => { zu(); gesundheit(); }} />, { karte: card.peek()?.volume.access !== 'snapshot' });
}

fotoModus('pruefen', (a) => {
  if (a === 'gruendlich') return gruendlichPruefen();
  gesundheit();
  if (a === 'auf') setTimeout(() => document.querySelector<HTMLElement>('.modal .list-group-item[aria-expanded]')?.click(), 100);
});
