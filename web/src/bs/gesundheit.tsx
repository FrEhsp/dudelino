// „SD-Karte prüfen“ wie gesundheit.ts der Linux-App: was mit der SD-Karte nicht stimmt,
// einzeln oder alles reparieren. Die Reparaturen selbst (planFix, runRepair, repairAll) sind die der App.
// Dazu „Gründlich prüfen“: jede MP3 einmal ganz lesen.
import { useEffect, useRef, useState } from 'preact/hooks';
import { card, catalogAfterRepair, CoverNamesError, healthContext, needCard, openCardKey, rescan, runRepair, saveAfterRepair, setCover, settings, updateCatalog, workOnCard } from '../../../src/app/state';
import type { CardKey } from '../../../src/app/cardkey';
import { canChangeCard } from '../../../src/app/pending';
import { formatBytes, plural } from '../../../src/app/format';
import { writeGuard } from '../../../src/app/writeguard';
import { folderChanges } from '../../../src/core/tonuino/catalog';
import { readTrackInfo } from '../../../src/core/library/tags';
import { knownTags, rowsWithTags, type TagInfo } from '../../../src/features/cards/trackTitles';
import { applyShownRows } from '../../../src/features/box/shownRows';
import { checkHealth, type Issue } from '../../../src/core/tonuino/health';
import { isAutoFixable, KEEP_WORDS_LINE, noteNewFolder, planFix, repairAll, touchedFolders, type RepairPlan, type StepFailure } from '../../../src/core/tonuino/repair';
import { folderName, type SdScan } from '../../../src/core/tonuino/sd';
import { issueTitle } from '../../../src/core/tonuino/todo';
import { byFolder, thoroughCheck, thoroughTargets, thoroughVerdict, type ThoroughFile, type ThoroughProgress, type ThoroughResult } from '../../../src/core/tonuino/thorough';
import { normalizeCover } from '../../../src/ui/image';
import { discoverFolder } from '../../../src/features/box/discover';
import { aendereMitRueckgaengig } from './ruecknahme';
import { kartenNeu } from './kartenneu';
import { cardsAfterRenames, type CardChange } from '../../../src/core/tonuino/movetracks';
import { dialog, fehlerText, folgeLink, meldung, nachladen, offenesFach, popZu, tab, meldeFehler } from './fenster';
import { AnhaltenKnopf, useKarte } from './fachdialoge';
import { useKey } from './kartenwechsel';
import { fotoModus } from './foto';
import { Aufklapp, Callout, Dialog, ExpanderRow, Group, Icon, Knopf, Progress, Row, StatusPage } from './ui';
import './entdecken.css';
// Erst bei Bedarf laden: ansagen.tsx zieht die Werkstatt-Werkzeuge mit.
// Like GTK gesundheit.ts: "Ansagen aufspielen" opens the dialog that does it, not the page with a second such button.
const ansagenAufspielen = () => void nachladen(() => import('./ansagen')).then((m) => m?.ansagenDialog());
import { karteAufbauen } from './aufbauen';
import { KartentestZeile } from './kartentest';
import { fachWechseln, titelAuf } from './kartenteil';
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

async function fillFromFiles(scan: SdScan, n: number, key: CardKey | undefined) {
  if (key) needCard(key);
  const s = card.value!;
  const name = folderName(n);
  const d = await discoverFolder(s.volume.root, scan, n);
  if (!d) throw new Error(`Keine Titel in Ordner ${name}.`);
  await updateCatalog((c) => {
    const known = c.folders[name];
    if (known?.tracks.length) return;
    c.folders[name] = known ? { ...d.entry, ...known, tracks: d.entry.tracks, updatedAt: Date.now() } : d.entry;
  }, { touchFolders: [n], key });
  return d.cover;
}
async function takeCover(scan: SdScan, take: { folder: number; file: string }, key: CardKey | undefined) {
  if (key) needCard(key);
  const s = card.value!;
  const name = folderName(take.folder);
  if (!s.catalog?.folders[name]) await fillFromFiles(scan, take.folder, key);
  const bytes = await (await s.volume.root.dir(name)).read(take.file);
  const img = await normalizeCover(bytes, /\.png$/i.test(take.file) ? 'image/png' : 'image/jpeg');
  await setCover(take.folder, img.data, img.mimeType, 'Datei', undefined, key);
  if (!card.value?.catalog?.folders[name]?.cover) throw new Error('Cover nicht im Katalog der SD-Karte gespeichert.');
}
async function completeNewFolder(scan: SdScan, n: number, key: CardKey | undefined) {
  try {
    const cover = await fillFromFiles(scan, n, key);
    if (cover && !card.value?.catalog?.folders[folderName(n)]?.cover) await setCover(n, cover.data, cover.mimeType, 'Datei', undefined, key);
  } catch { /* Titel kommen später von der Seite des Ordners */ }
}
function skippedHints(skipped: StepFailure[]) {
  if (!skipped.length) return [];
  const topLevelOnly = skipped.every((x) => x.step.op === 'delete' && x.step.path.length === 1);
  return [topLevelOnly ? 'Diese Dateien liegen außerhalb der Ordner der Box und stören meist nicht.' : 'Diese Dateien ließen sich nicht löschen.'];
}

/** Die Cover haben noch den Namen von vorher (CoverNamesError); zu sehen sind sie trotzdem. */
const coverZeile = (grund?: string) => (grund ? [`Die Cover ließen sich nicht neu ablegen: ${grund}`] : []);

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

function GesundheitDialog({ zu, fix, mehrere }: { zu: () => void; fix?: Issue; mehrere?: Issue[] }) {
  useKarte();
  const key = useKey();
  const s = card.value;
  const [m, setM] = useState<Modus>({ k: 'liste' });
  const packaged = s?.volume.access === 'snapshot';
  const back = () => (fix || mehrere ? zu() : setM({ k: 'liste' }));

  const startFix = (issue: Issue) => {
    const sc = card.peek();
    if (!issue.fix || !sc?.scan) return back();
    if (!canChangeCard()) return setM({ k: 'wartet' });
    if (issue.fix.kind === 'install-system-sounds') { zu(); ansagenAufspielen(); return; }
    if (issue.fix.kind === 'rebuild-card') { zu(); karteAufbauen('rebuild'); return; }
    if (issue.fix.kind === 'confirm-fat32') {
      void updateCatalog((c) => { c.formatChecked = Date.now(); }, { key }).then(() => meldung('Notiert.'), (e) => meldeFehler(`Speichern auf der SD-Karte nicht möglich: ${fehlerText(e)}`));
      return back();
    }
    try { setM({ k: 'plan', issue, plan: planFix(sc.scan, issue.fix, { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog }) }); }
    catch (e) { meldeFehler(`Reparatur gerade nicht möglich: ${fehlerText(e)}`); back(); }
  };
  /** „Viele Änderungen auf der SD-Karte“: die Zählung beginnt neu, der Hinweis kommt erst nach ebenso vielen Änderungen wieder. */
  const stueckeAusblenden = () => void updateCatalog((c) => { delete c.pieces; }, { key }).then(() => meldung('Hinweis ausgeblendet'), (e) => meldeFehler(`Speichern auf der SD-Karte nicht möglich: ${fehlerText(e)}`));
  useEffect(() => { if (fix) startFix(fix); else if (mehrere) setM(canChangeCard() ? { k: 'alle', issues: mehrere } : { k: 'wartet' }); }, []);

  const laufend = (titel: string, done: number, total: number) => setM({ k: 'laeuft', titel, done, total });
  const ergebnis = (titel: string, zeilen: Zeile[], ok: boolean) => setM({ k: 'ergebnis', titel, zeilen, ok });

  const runPlan = async (plan: RepairPlan) => {
    const sc = card.peek()!;
    if (plan.takeCover && sc.scan) {
      laufend(`${plan.takeCover.file} wird als Cover übernommen …`, 0, 1);
      try { await takeCover(sc.scan, plan.takeCover, key); }
      catch (e) { return ergebnis('Cover nicht übernommen', [fehlerText(e), 'Nichts gelöscht.'], false); }
    }
    laufend(plan.title, 0, plan.steps.length);
    try {
      const { result, done, scan, coverError, cards } = await runRepair(plan, { kind: 'repair', key, onProgress: (p) => laufend(plan.title, p.done, p.total), prepare: (c, sofar) => noteNewFolder(c, plan, sofar) });
      if (plan.newTitle && done.length && scan) await completeNewFolder(scan, plan.newTitle.folder, key);
      void kartenNeu(cards);
      const problems = [...result.skipped.map((x) => x.message), ...plan.leftovers, ...coverZeile(coverError)];
      if (result.error) ergebnis('Reparatur unterbrochen', [result.error.message, scan?.tempDirs.length ? HELPER_WAITING : 'Nichts verloren.'], false);
      else if (problems.length) ergebnis('Nicht alles hat geklappt', [...problems.map((p) => `• ${p}`), ...skippedHints(result.skipped)], false);
      else if (packaged) ergebnis(`${plan.title}: erledigt`, ['Die Änderung kommt mit dem nächsten Paket auf die SD-Karte.'], true);
      else { meldung(`${plan.title}: erledigt.`); back(); }
    } catch (e) { ergebnis('Reparatur unterbrochen', [fehlerText(e)], false); }
  };

  const runAll = async (issues: Issue[]) => {
    const sc = card.peek()!;
    // „Alle reparieren“ für einen Befund: nur, was in der Liste stand, nicht alles andere auf der SD-Karte mit.
    const gemeint = issues.length < (sc.report?.issues.filter(isAutoFixable).length ?? 0) ? new Set(issues.map((i) => i.id)) : null;
    const pruefe = (scan: SdScan) => { const r = checkHealth(scan, healthContext(card.value ?? sc)); return gemeint ? { ...r, issues: r.issues.filter((i) => gemeint.has(i.id)) } : r; };
    laufend('Alles reparieren', 0, 1);
    try {
      const touched = new Set<number>(), renamed: number[] = [];
      let cover = '';
      const karten: CardChange[] = [];
      const result = await writeGuard.during('repair', () =>
        workOnCard(key, (root) => repairAll(root, pruefe, {
          planOptions: { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog },
          onExecuted: async (_i, plan, done) => {
            let folgt: CardChange[] = [];
            await catalogAfterRepair(plan, done, (c) => { noteNewFolder(c, plan, done); folgt = cardsAfterRenames(c, done, done.length === plan.steps.length); }, key);
            karten.push(...folgt);
            for (const n of touchedFolders(done)) touched.add(n);
            if (plan.newTitle && done.length) renamed.push(plan.newTitle.folder);
          },
          onProgress: (p) => laufend(p.issue.title, p.done, p.total),
        })).then(async (r) => { const scan = await rescan(key).catch(() => undefined); await saveAfterRepair([...touched], scan, key).catch((e) => { if (e instanceof CoverNamesError) cover = e.message; }); return { ...r, fresh: scan }; }));
      if (result.fresh) for (const n of renamed) await completeNewFolder(result.fresh, n, key);
      const skipped = result.steps.flatMap((st) => st.skipped);
      // Named after the repair, not after the problem: "Lücken in Ordner 07 schließen: erledigt", not "✓ Titelnummern fehlen".
      const lines: Zeile[] = result.steps.map((st) => (st.error ? { text: `${st.plan.title}: ${st.error}`, ok: false } : st.skipped.length ? { text: `${st.plan.title}: nur zum Teil`, ok: false } : { text: `${st.plan.title}: erledigt`, ok: true }));
      for (const l of result.leftovers) lines.push(`• ${l}`);
      lines.push(...skippedHints(skipped), ...coverZeile(cover));
      if (result.error && result.scan.tempDirs.length) lines.push(HELPER_WAITING);
      const ok = !result.error && !skipped.length && !result.leftovers.length && !cover;
      ergebnis(ok ? 'Fertig repariert' : 'Nicht alles hat geklappt', lines, ok);
      void kartenNeu(karten);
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
        footer={plan.steps.length ? <><Knopf onClick={back}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => void runPlan(plan)}>Jetzt reparieren</Knopf></> : <Knopf onClick={back}>{fix ? 'Schließen' : 'Zurück'}</Knopf>}>
        {issue.fixWarning ? <Callout tone="warning">{issue.fixWarning}</Callout> : null}
        {/* Ohne Schritte passiert nichts: dann steht nur da, was sich nicht sicher lösen lässt. */}
        {plan.steps.length ? <Group title="Das passiert">{plan.summary.filter((l) => l && !(issue.fixWarning && l === KEEP_WORDS_LINE)).slice(0, 30).map((l, i) => <Row key={i} title={l} />)}</Group> : null}
        {plan.leftovers.length ? <Group title="Nicht sicher lösbar">{plan.leftovers.map((l, i) => <Row key={i} title={l} />)}</Group> : null}
      </Dialog>
    );
  }
  if (m.k === 'alle') {
    const warnungen = [...new Set(m.issues.map((i) => i.fixWarning).filter(Boolean))] as string[];
    return (
      <Dialog titel={mehrere ? 'Alle reparieren?' : 'Alles reparieren?'} zu={back} groesse="md"
        footer={<><Knopf onClick={back}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => void runAll(m.issues)}>Jetzt reparieren</Knopf></>}>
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
                <Aufklapp key={issue.id} title={<span class="d-inline-flex gap-2 align-items-baseline">{symbol(issue)}{issueTitle(issue)}</span>} subtitle={`${liste.length} Ordner`}
                  knopf={alle.length > 1 ? <Knopf onClick={() => alleFragen(alle)}>Alle reparieren</Knopf> : undefined}>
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
                {issue.fix?.kind === 'rebuild-card' ? <Row title="Die Box spielt alles" suffix={<Knopf onClick={stueckeAusblenden}>Hinweis ausblenden</Knopf>} /> : null}
                {hilfeZeile(issue)}
              </Aufklapp>
            );
          })}
        </Group>
      )}
      <Group title="Spielt die Box trotzdem nicht richtig?">
        <Row icon="arrow-repeat" title="SD-Karte neu aufbauen …" chevron onClick={() => { zu(); if (packaged) paket(); else karteAufbauen('rebuild'); }} />
        {s.scan ? <Row icon="search" title="Gründlich prüfen …" subtitle="Findet kaputte Dateien, eine schwache SD-Karte und doppelte Titel" chevron onClick={() => setM({ k: 'gruendlich' })} /> : null}
        <KartentestZeile vorher={zu} zurueck={() => gesundheit()} />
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
  const zumTitel = (n: number, file: string) => { zu(); if (!n) { ansagenAufspielen(); return; } popZu(); tab.value = 'box'; fachWechseln(n); if (offenesFach.peek() === n) titelAuf.value = { nr: n, file }; };
  const laeuft = st.k === 'laeuft';
  const Dateien = ({ titel, files }: { titel: string; files: ThoroughResult['damaged'] }) => files.length ? (
    <Group title={titel}>
      {byFolder(files).map((g) => <Row key={g.folderName} icon="folder2-open" title={`Ordner ${g.folderName}`} subtitle={`${g.files.slice(0, 6).join(', ')}${g.files.length > 6 ? ` und ${g.files.length - 6} weitere` : ''}`} chevron onClick={() => zumTitel(g.folder, g.files[0])} />)}
    </Group>
  ) : null;
  /** Titel, die mit genau demselben Klang mehrmals auf der SD-Karte liegen. Nur genannt: manche sollen in zwei Ordnern sein. */
  const doppelte = (gruppen: ThoroughResult['doubles']) => {
    const eintrag = (x: ThoroughFile) => s.catalog?.folders[x.folderName];
    const titel = (x: ThoroughFile) => eintrag(x)?.tracks.find((t) => t.file.toLowerCase() === x.file.toLowerCase())?.title?.trim();
    return (
      <Group title="Doppelte Titel" desc={`${plural(gruppen.length, 'Titel liegt', 'Titel liegen')} mehrmals auf der SD-Karte.`}>
        {gruppen.slice(0, 100).map((gr) => {
          const ordner = [...new Set(gr.map((x) => x.folderName))];
          return (
            <ExpanderRow key={`${gr[0].folderName}/${gr[0].file}`} title={gr.map(titel).find(Boolean) ?? gr[0].file} subtitle={`${gr.length}-mal, ${ordner.length === 1 ? 'Ordner' : 'in den Ordnern'} ${ordner.join(', ')}`}>
              {gr.map((x) => <Row key={`${x.folderName}/${x.file}`} title={`Ordner ${x.folderName}${eintrag(x)?.title ? `, ${eintrag(x)!.title}` : ''}`} subtitle={[titel(x), x.file].filter(Boolean).join(' · ')} chevron onClick={() => zumTitel(x.folder, x.file)} />)}
            </ExpanderRow>
          );
        })}
        {gruppen.length > 100 ? <Row title={`und ${gruppen.length - 100} weitere`} /> : null}
      </Group>
    );
  };
  return (
    <Dialog titel="Gründlich prüfen" zu={zu} fest={laeuft} groesse="md"
      footer={laeuft ? <AnhaltenKnopf icon="stop-fill" onClick={() => ab.current?.abort()} />
        : st.k === 'frage' ? <><Knopf onClick={zurueck}>Zurück</Knopf><Knopf art="suggested" disabled={!ziele.length} onClick={() => void start()}>Prüfen</Knopf></>
        : <><Knopf onClick={zurueck}>Zurück zur Prüfung</Knopf><Knopf art="suggested" onClick={zu}>Fertig</Knopf></>}>
      {st.k === 'frage' ? (
        <>
          <p>Jede MP3 wird einmal ganz gelesen. So zeigen sich kaputte Dateien, eine schwache SD-Karte und doppelte Titel.</p>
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
            {urteil === 'wearing' ? <Group><KartentestZeile vorher={zu} /></Group> : null}
            {r.damaged.length ? <Callout tone="warning">{plural(r.damaged.length, 'MP3 ist', 'MP3s sind')} innen kaputt oder nicht vollständig. Die Box stockt oder springt dort oder hört zu früh auf. Abhilfe: die Original-Datei noch einmal hinzufügen.</Callout> : null}
            {r.joined.length ? <Callout tone="warning">{plural(r.joined.length, 'MP3 ist', 'MP3s sind')} aus mehreren Teilen zusammengesetzt. Manche Boxen stocken an der Nahtstelle oder hören dort auf. Abhilfe: die Original-Datei noch einmal hinzufügen, dabei entsteht sie neu.</Callout> : null}
            {urteil !== 'fine' ? <p class="dim-label caption">{gelesen}</p> : null}
            <Dateien titel="Kaputt" files={r.damaged} />
            <Dateien titel="Zusammengesetzt" files={r.joined} />
            <Dateien titel="Nicht lesbar" files={r.unreadable} />
            {r.doubles.length ? doppelte(r.doubles) : null}
          </>
        );
      })() : null}
    </Dialog>
  );
}

/**
 * „Alle anpassen“ in „Noch zu tun“ (listenAnpassen in fach.ts der Linux-App): die Titellisten nehmen den Stand der SD-Karte
 * (fehlende Titel raus, neue dazu, ausgetauschte mit dem Namen der neuen Datei). An den Dateien ändert sich nichts.
 */
export async function listenAnpassen(nummern: readonly number[]): Promise<boolean> {
  const c = card.peek(), key = openCardKey();
  const neu: { n: number; name: string; zeilen: ReturnType<typeof rowsWithTags>; replaced: string[] }[] = [];
  try {
    for (const n of nummern) {
      const f = c?.scan?.folders.find((x) => x.number === n), e = f && c!.catalog?.folders[f.name];
      if (!f || !e) continue;
      const { added, replaced } = folderChanges(f, e);
      const dir = await c!.volume.root.dir(f.name), infos = new Map<string, TagInfo>();
      for (const t of f.tracks.filter((x) => added.includes(x.name) || replaced.includes(x.name))) {
        // Ohne lesbare Titel-Infos bleibt der Dateiname.
        const i = knownTags(c!.volume.id, f.name, t.name, t.size) ?? await dir.source(t.name).then((q) => readTrackInfo(q, { cover: false })).catch(() => undefined);
        if (i) infos.set(t.name.toLowerCase(), i);
      }
      neu.push({ n, name: f.name, zeilen: rowsWithTags(f, e, infos), replaced });
    }
    if (!neu.length || card.peek()?.volume.id !== c?.volume.id) return false;
    const rueck = await aendereMitRueckgaengig(neu.map((x) => x.n), (k) => { for (const x of neu) if (k.folders[x.name]?.tracks.length) applyShownRows(k, x.n, x.zeilen, { replaced: x.replaced }); }, { touchFolders: neu.map((x) => x.n), key });
    meldung(neu.length === 1 ? 'Titelliste angepasst' : `${neu.length} Titellisten angepasst`, rueck ?? undefined, rueck ? 10 : undefined);
    return true;
  } catch (e) { meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(e)}`); return false; }
}

/** Der Gesundheitscheck. `fix`: gleich diese eine Reparatur (aus „Noch zu tun“), danach zu. `mehrere`: gleich diese zusammen. */
export function gesundheit(fix?: Issue, mehrere?: Issue[]) {
  const s = card.peek();
  if (!s?.report) { meldung('Keine SD-Karte geöffnet.'); return; }
  if (fix?.fix?.kind === 'install-system-sounds') { ansagenAufspielen(); return; }
  // Ohne SD-Karte geht er zu (fenster.tsx); eine eingelesene Kopie (Firefox, Safari) bleibt auch ohne Karte offen.
  void dialog((zu) => <GesundheitDialog zu={() => zu()} fix={fix} mehrere={mehrere} />, { karte: s.volume.access !== 'snapshot' });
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
