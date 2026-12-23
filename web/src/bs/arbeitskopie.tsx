// Die Arbeitskopie (Frank 15.11.: „eine Sicherung auf dem PC, mit der man arbeitet und die man nutzt, solange nicht die
// SD Karte drin ist, dann später die SD Karte einfach aktualisiert, wenn sie wieder dran ist“), wie arbeitskopie.ts der
// GTK-App. Die ganze Karte liegt im Musikordner unter Dudelino/<Box>. Ohne Karte ist die Kopie offen, alles geht wie
// mit Karte. Mit Karte vergleicht Dudelino Ordner für Ordner: was nur auf der Karte neu ist, holt die Kopie von selbst;
// was nur auf dem Computer neu ist, kommt erst mit „Auf die SD-Karte“ hinüber; was auf beiden geändert ist oder Titel
// verlöre, wird je Ordner gefragt. Namen und Cover gehören zum Ordner. Verglichen, entschieden und geschrieben wird im
// Kern (core/tonuino/workcopy.ts); hier stehen Ablauf, Speicher und Fenster.
import { effect } from '@preact/signals';
import { useState } from 'preact/hooks';
import { guardDir, keyOf, type CardKey } from '../app/cardkey';
import { formatBytes } from '../app/format';
import { card, isBuiltInDrive, looksLikeCard, needCard, openVolume, remembered, startingUp, volumes, workOnCard, type CardState } from '../app/state';
import { writeGuard } from '../app/writeguard';
import { copyEntries } from '../core/tonuino/rebuild';
import { CATALOG_FILE, COVERS_FILE } from '../core/tonuino/sd';
import { carryOver, chooseCopy, compareWorkcopy, deletedUnits, firstBase, NoSpace, openInCopy, readSide, unitSigs, wholeCard, type Comparison, type Side, type WorkcopyRecord } from '../core/tonuino/workcopy';
import type { Dir, Platform, Volume } from '../platform/types';
import { dialog, dialoge, fachFragtErst, fehlerText, frage, meldeFehler, meldung, seiten } from './fenster';
import { arbeitskopie, kopieLaufwerk, kopieZeile } from './kopiezustand';
import { ComboRow, Dialog, Group, Knopf } from './ui';

const KEY = 'dudelo-arbeitskopie';

/** Dazu, was der Kern sich je Kopie merkt: den letzten gemeinsamen Stand (fehlt: noch nicht fertig angelegt), Angefangenes und Gewähltes. */
interface Eintrag extends WorkcopyRecord {
  /** Der Ordner der Kopie im Hauptordner. */
  ordner: string;
  name: string;
  stand: number;
}
interface Daten { an: boolean; kopien: Record<string, Eintrag>; zuletzt?: string }

function lade(): Daten {
  try { const d = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { an: !!d.an, kopien: d.kopien ?? {}, zuletzt: d.zuletzt }; } catch { return { an: false, kopien: {} }; }
}
function speichere(d: Daten) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* gilt dann nur bis zum Beenden */ }
}
/** Gemerktes zu einer Kopie ablegen, ohne den Rest des Eintrags anzufassen. */
function merke(id: string, e: Partial<Eintrag>) {
  const d = lade();
  d.kopien[id] = { ...d.kopien[id], ...e, stand: Date.now() };
  d.zuletzt = id;
  speichere(d);
}

let orte: NonNullable<Platform['volumes']['workcopy']>;
let plattform: Platform;
/** Was auf die Karte wartet, nach dem letzten Abgleich. */
let plan: { cmp: Comparison; id: string } | null = null;
let laeuft: AbortController | null = null;
/** Der Stand der Karte beim letzten Abgleich: erst eine Änderung vergleicht neu. */
let gesehen = '';
/** Von Hand abgebrochen: erst „Fortsetzen“ oder ein neues Einstecken macht weiter. */
let gestoppt = '';
/** Die Kopie bleibt trotz Karte offen, bis ihr Hilfsordner aufgeräumt ist („Arbeitskopie öffnen“). */
let bleibKopie = false;

/** Ein Ordnername, den Windows und macOS nehmen. */
export const ordnerName = (s: string) => {
  const n = s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/^[. ]+|[. ]+$/g, '') || 'TonUINO';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n) ? `Box ${n}` : n;
};
const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
const prozent = (p: { done: number; total: number }) => (p.total ? Math.floor((p.done / p.total) * 100) : 0);
const einheit = (u: string) => (({ 'box.name': 'Name der Box', 'box.firmware': 'Firmware der Box', 'box.extraCards': 'Weitere Karten' } as Record<string, string>)[u] ?? `Ordner ${u}`);
const grund = (x: unknown) => (x instanceof NoSpace ? `${x.to === 'card' ? 'Auf der SD-Karte' : 'Auf dem Computer'} fehlen ${formatBytes(x.missing)} Platz. Nichts geändert.` : fehlerText(x));

async function ordnerVon(id: string): Promise<Dir> {
  const d = await orte.folder(lade().kopien[id].ordner);
  if (!d) throw new Error('Der Ordner der Arbeitskopie fehlt.');
  return d;
}
const abbrechen = () => laeuft?.abort();
const zeige = (text: string) => { kopieZeile.value = { text, knopf: 'Abbrechen', tun: abbrechen }; };
const istWeg = (id: string) => card.peek()?.volume.id !== id;
/** Ein Ordner, der vor jedem Schritt auf „Abbrechen“ hört; mit `key` auch darauf, dass noch dieselbe Karte steckt. */
const bewacht = (d: Dir, signal: AbortSignal, key?: CardKey) => guardDir(d, () => { signal.throwIfAborted(); if (key) needCard(key); });

/** Erste Kopie der ganzen Karte; eine abgebrochene geht weiter, wo sie aufgehört hat. */
async function anlegen(s: CardState, id: string, vorher: Eintrag | undefined, signal: AbortSignal) {
  const name = s.catalog?.name ?? '';
  let ordner = vorher?.ordner ?? ordnerName(name);
  if (!vorher && (Object.values(lade().kopien).some((e) => e.ordner.toLowerCase() === ordner.toLowerCase()) || (await orte.folder(ordner)))) ordner += ` ${id.slice(0, 6)}`;
  // Schon vor dem Kopieren gemerkt: bricht es ab (Karte gezogen), geht es beim nächsten Mal im selben Ordner weiter.
  const d = lade();
  d.kopien[id] = { ordner, name, base: null, stand: Date.now() };
  speichere(d);
  const ziel = (await orte.folder(ordner, { create: true }))!;
  let liste = await wholeCard(s.volume.root, [CATALOG_FILE, COVERS_FILE]);
  if (vorher) {
    const da = await wholeCard(ziel, []);
    liste = liste.filter((x) => !x.dir || !da.some((y) => y.dir.toLowerCase() === x.dir.toLowerCase() && y.name === x.name && y.size === x.size));
  }
  const brauchen = liste.reduce((n, x) => n + x.size, 0);
  const frei = (await plattform.folderInfo?.(ziel).catch(() => null))?.freeBytes;
  if (frei !== undefined && brauchen > frei) throw new Error(`Auf dem Computer sind nur ${formatBytes(frei)} frei, die SD-Karte braucht ${formatBytes(brauchen)}.`);
  zeige('Arbeitskopie wird angelegt …');
  // Wechselt die SD-Karte im selben Laufwerk, liest hier nichts die nächste in diese Kopie.
  await workOnCard(keyOf(s), (root) => copyEntries(root, ziel, liste, { verify: true, signal, onProgress: (p) => zeige(`Arbeitskopie wird angelegt … ${prozent(p)} %`) }));
  merke(id, { base: firstBase(await readSide(bewacht(s.volume.root, signal, keyOf(s)), 'card'), await readSide(ziel, 'copy')) });
  kopieZeile.value = null;
  meldung(`Arbeitskopie angelegt: ${ziel.path ?? ordner}`);
}

async function vergleiche(s: CardState, id: string, signal: AbortSignal) {
  const ziel = await ordnerVon(id);
  const cmp = await compareWorkcopy(bewacht(s.volume.root, signal, keyOf(s)), bewacht(ziel, signal), lade().kopien[id]);
  if (!cmp.waiting && !cmp.copyGone) merke(id, { ...cmp.rec, name: s.catalog?.name || lade().kopien[id].name });
  return { cmp, ziel };
}

/** Ordner samt Namen und Covern auf die andere Seite. Bricht es ab, weiß der Kern beim nächsten Mal, wohin es ging. */
async function uebertragen(s: CardState, id: string, cmp: Comparison, ziel: Dir, wohin: Side, units: string[], signal: AbortSignal) {
  const platz = wohin === 'card' ? await plattform.volumes.info(s.volume).catch(() => s.info) : await plattform.folderInfo?.(ziel).catch(() => undefined);
  await workOnCard(keyOf(s), (root) => carryOver(cmp, { card: bewacht(root, signal), copy: bewacht(ziel, signal) }, wohin, units, {
    freeBytes: platz?.freeBytes,
    clusterSize: wohin === 'card' ? s.info.clusterSize : undefined,
    save: (rec) => merke(id, rec),
    onUnit: (u, i, n) => zeige(wohin === 'copy' ? `Arbeitskopie holt ${einheit(u)} von der SD-Karte (${i + 1} von ${n}) …`
      : cmp.copy.sigs[u] ? `${einheit(u)} kommt auf die SD-Karte (${i + 1} von ${n}) …` : `${einheit(u)} wird auf der SD-Karte gelöscht …`),
  }));
}

/** Karte und Kopie vergleichen; was nur auf der Karte neu ist, gleich in die Kopie. */
async function abgleichen(s: CardState, id: string, signal: AbortSignal) {
  let { cmp, ziel } = await vergleiche(s, id, signal);
  if (!cmp.copyGone && !cmp.waiting && cmp.plan.toCopy.length) {
    await uebertragen(s, id, cmp, ziel, 'copy', cmp.plan.toCopy, signal);
    ({ cmp } = await vergleiche(s, id, signal));
  }
  plan = { cmp, id };
  zeigePlan();
}

function zeigePlan() {
  if (!plan) { kopieZeile.value = null; return; }
  const { cmp, id } = plan;
  const n = cmp.plan.toCard.length, q = cmp.questions.length;
  // Der Ordner auf dem Computer ist leer geräumt: das soll nie die SD-Karte leeren. Die Kopie wird neu geholt.
  if (cmp.copyGone) kopieZeile.value = { text: 'Die Arbeitskopie auf dem Computer ist leer', knopf: 'Neu von der SD-Karte holen', tun: () => { merke(id, { base: null, zurKarte: undefined, zurKopie: undefined, unterwegs: undefined, wahl: undefined }); gesehen = ''; void takt(); } };
  else if (cmp.waiting === 'card') kopieZeile.value = { text: 'Abgleich wartet: Auf der SD-Karte liegen Dateien einer unterbrochenen Änderung' };
  else if (cmp.waiting) kopieZeile.value = { text: 'Abgleich wartet: In der Arbeitskopie liegen Dateien einer unterbrochenen Änderung', knopf: 'Arbeitskopie öffnen', tun: () => void kopieAufraeumen(id) };
  else if (q) {
    const text = cmp.questions.every((x) => !x.card && x.copy) ? `Auf der SD-Karte ${q === 1 ? 'fehlt' : 'fehlen'} ${anzahl(q, 'Ordner', 'Ordner')}`
      : cmp.questions.every((x) => x.card && !x.copy) ? `In der Arbeitskopie ${q === 1 ? 'fehlt' : 'fehlen'} ${anzahl(q, 'Ordner', 'Ordner')}`
      : `${anzahl(q, 'Unterschied', 'Unterschiede')} zwischen SD-Karte und Arbeitskopie`;
    kopieZeile.value = { text, knopf: 'Auswählen …', tun: () => void streit() };
  } else if (n) kopieZeile.value = { text: `${anzahl(n, 'Änderung', 'Änderungen')} aus der Arbeitskopie`, knopf: 'Auf die SD-Karte', tun: () => void aufDieKarte() };
  else kopieZeile.value = null;
}

/** Eine Arbeit an der Kopie, immer nur eine; solange fragt das Fenster beim Schließen. */
async function arbeite(art: 'workcopy' | 'tracks', tun: (signal: AbortSignal) => Promise<void>, schief: (e: unknown, abgebrochen: boolean) => void) {
  if (laeuft) return;
  const c = (laeuft = new AbortController());
  const frei = writeGuard.hold(art);
  try { await tun(c.signal); } catch (e) { console.warn('arbeitskopie', e); schief(e, c.signal.aborted); } finally { frei(); laeuft = null; }
}

/** Ordner, die es in der Kopie nicht mehr gibt, verschwinden auf der Karte erst nach einem Ja: hier oder schon beim Auswählen. */
async function loeschenFrage(s: CardState, cmp: Comparison): Promise<boolean> {
  const weg = deletedUnits(cmp, 'card').filter((u) => !(cmp.rec.wahl && u in cmp.rec.wahl));
  if (!weg.length) return true;
  return frage({
    titel: weg.length === 1 ? 'Ordner auch auf der SD-Karte löschen?' : `${weg.length} Ordner auch auf der SD-Karte löschen?`,
    text: <><p>Auf dem Computer gibt es sie nicht mehr:</p><ul class="mb-0">{weg.slice(0, 12).map((u) => <li key={u}>{[u, s.catalog?.folders[u]?.title].filter(Boolean).join(' · ')}</li>)}{weg.length > 12 ? <li>und {weg.length - 12} weitere</li> : null}</ul></>,
    ja: 'Löschen und übertragen', art: 'destructive',
  }, { karte: true });
}

/** „Auf die SD-Karte“: die Ordner vom Computer samt Namen und Covern. */
async function aufDieKarte() {
  if (fachFragtErst(() => void aufDieKarte())) return;
  const s = card.peek(), p = plan;
  if (!p || p.cmp.copyGone || !lade().kopien[p.id] || !s || s.status !== 'ready' || s.volume.id === kopieLaufwerk.peek()) return;
  if (!await loeschenFrage(s, p.cmp) || plan !== p || istWeg(s.volume.id)) return;
  let fertig = false;
  await arbeite('tracks', async (signal) => {
    // Neu vergleichen: Seit der Anzeige kann sich auf beiden Seiten etwas geändert haben. Neues Löschen oder neue Fragen zeigt erst die Zeile.
    const { cmp, ziel } = await vergleiche(s, p.id, signal);
    plan = { cmp, id: p.id };
    if (cmp.waiting || cmp.copyGone || cmp.questions.length || deletedUnits(cmp, 'card').join() !== deletedUnits(p.cmp, 'card').join()) {
      gesehen = '';
      zeigePlan();
      meldung('Seit dem Abgleich hat sich etwas geändert. Noch nichts übertragen.');
      return;
    }
    if (cmp.plan.toCard.length) await uebertragen(s, p.id, cmp, ziel, 'card', cmp.plan.toCard, signal);
    plan = null;
    kopieZeile.value = null;
    fertig = true;
  }, (x, ab) => {
    if (istWeg(s.volume.id)) return;
    if (!ab) meldeFehler(`Übertragen hat nicht geklappt: ${grund(x)}`);
    zeigePlan();
  });
  if (istWeg(s.volume.id)) return;
  // Auch nach einem Abbruch neu vergleichen: ein Teil kann schon drüben sein.
  gesehen = '';
  await openVolume(s.volume);
  if (fertig) meldung('Die SD-Karte ist auf dem Stand der Arbeitskopie.');
}

type Frage = Comparison['questions'][number];
/** Je Ordner, der auf beiden geändert ist oder auf einer Seite Titel verlöre: welche Fassung bleibt. */
function StreitDialog({ cmp, zu }: { cmp: Comparison; zu: (w?: Record<string, Side>) => void }) {
  // Vorgewählt ist die Seite, bei der nichts verloren geht.
  const [wahl, setWahl] = useState<Record<string, Side>>(() => Object.fromEntries(cmp.questions.map((q) => [q.unit, q.card > q.copy ? 'card' : 'copy'] as const)));
  const loescht = cmp.questions.some((q) => (wahl[q.unit] === 'card' ? !q.card && q.copy : !q.copy && q.card));
  const einseitig = cmp.questions.filter((q) => !!q.card !== !!q.copy), beide = cmp.questions.filter((q) => !!q.card === !!q.copy);
  const alle = (v: Side) => setWahl((w) => ({ ...w, ...Object.fromEntries(beide.map((q) => [q.unit, v])) }));
  const zeile = ({ unit: u, card: aufKarte, copy: aufPc }: Frage) => {
    const ordner = !u.startsWith('box.'), nummer = /^\d/.test(u);
    const zahl = (n: number) => (n ? anzahl(n, nummer ? 'Titel' : 'Datei', nummer ? 'Titel' : 'Dateien') : 'fehlt');
    const [tPc, tKarte] = [cmp.copy, cmp.card].map((x) => (u === 'box.name' ? x.catalog?.name : x.catalog?.folders[u]?.title));
    const zwei = !!tPc && !!tKarte && tPc !== tKarte, zahlen = ordner && aufKarte !== aufPc;
    const seite = (wo: string, t: string | undefined, n: number) => `${wo}: ${[zwei ? t : '', zahlen ? zahl(n) : ''].filter(Boolean).join(', ')}`;
    const worte = ordner && !aufKarte && aufPc ? ['Zurück auf die SD-Karte', 'Auch auf dem Computer löschen']
      : ordner && !aufPc && aufKarte ? ['Auch auf der SD-Karte löschen', 'Zurück auf den Computer'] : ['Vom Computer', 'Von der SD-Karte'];
    return (
      <ComboRow<Side> key={u} title={!zwei && (tPc ?? tKarte) ? `${einheit(u)}: ${tPc ?? tKarte}` : einheit(u)}
        subtitle={zwei || zahlen ? `${seite('Computer', tPc, aufPc)} · ${seite('SD-Karte', tKarte, aufKarte)}` : 'Auf beiden geändert'}
        value={wahl[u]} options={[{ value: 'copy', label: worte[0] }, { value: 'card', label: worte[1] }]} onChange={(v) => setWahl((w) => ({ ...w, [u]: v }))} />
    );
  };
  return (
    <Dialog titel="Welche Fassung bleibt?" zu={() => zu()} groesse="md"
      footer={<><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf art={loescht ? 'destructive' : 'suggested'} onClick={() => zu(wahl)}>{loescht ? 'Löschen und übernehmen' : 'Fassungen übernehmen'}</Knopf></>}>
      {einseitig.length ? <Group>{einseitig.map(zeile)}</Group> : null}
      {beide.length ? <Group>{beide.map(zeile)}</Group> : null}
      {beide.length > 3 ? <div class="d-flex gap-2 mt-2"><Knopf onClick={() => alle('copy')}>Alle vom Computer</Knopf><Knopf onClick={() => alle('card')}>Alle von der SD-Karte</Knopf></div> : null}
    </Dialog>
  );
}
async function streit() {
  const s = card.peek(), p = plan;
  if (!p?.cmp.questions.length || !s?.catalog) return;
  const gefragt = p.cmp.questions;
  const wahl = await dialog<Record<string, Side>>((zu) => <StreitDialog cmp={p.cmp} zu={zu} />, { karte: true });
  if (!wahl || istWeg(s.volume.id)) return;
  await arbeite('workcopy', async (signal) => {
    // Die Wahl gilt für den gezeigten Stand: Was sich seitdem geändert hat, wird noch einmal gefragt.
    merke(p.id, chooseCopy(p.cmp, gefragt.filter((q) => wahl[q.unit] !== 'card').map((q) => q.unit)));
    let { cmp, ziel } = await vergleiche(s, p.id, signal);
    const holt = gefragt.filter((q) => wahl[q.unit] === 'card' && cmp.questions.some((x) => x.unit === q.unit && x.card === q.card && x.copy === q.copy)).map((q) => q.unit);
    if (holt.length) {
      await uebertragen(s, p.id, cmp, ziel, 'copy', holt, signal);
      ({ cmp } = await vergleiche(s, p.id, signal));
    }
    plan = { cmp, id: p.id };
    zeigePlan();
  }, (x, ab) => { if (istWeg(s.volume.id)) return; if (!ab) meldeFehler(`Das ging nicht: ${grund(x)}`); gesehen = ''; zeigePlan(); });
}

/** Ohne Karte: was auf dem Computer noch nicht auf der Karte ist. */
async function offenOhneKarte(s: CardState) {
  const e = Object.values(lade().kopien).find((x) => x.ordner === s.volume.label);
  if (!e) return;
  const n = openInCopy(e, await unitSigs(s.volume.root), s.catalogOnCard && !s.unreadable?.length ? s.catalog ?? null : null, s.covers);
  if (istWeg(s.volume.id)) return;
  kopieZeile.value = { text: n ? `Arbeitskopie auf dem Computer · ${anzahl(n, 'Änderung', 'Änderungen')} noch nicht auf der SD-Karte` : 'Arbeitskopie auf dem Computer' };
}

/** Woran zu sehen ist, dass sich auf der offenen Karte etwas geändert hat. */
function kennzeichen(s: CardState): string {
  const ordner = s.scan?.folders ?? [];
  return [s.volume.id, s.scan?.scannedAt, ordner.length, ordner.reduce((n, x) => n + x.totalBytes, 0), s.scan?.tempDirs.length, s.catalog?.updatedAt, s.catalogOnCard].join('|');
}

/** Schreibt gerade jemand auf die offene Karte oder Kopie? Wartende Auswahl und Downloads schreiben noch nicht. */
const schreibt = () => writeGuard.running.peek().some((k) => k !== 'selection' && k !== 'downloads');

/** Der Takt: Karte da und geändert → abgleichen; keine Karte → die Kopie öffnen. Nie, solange sonst etwas schreibt. */
async function takt() {
  if (!lade().an || laeuft || startingUp.peek() || schreibt()) return;
  const s = card.peek();
  if (!s) {
    plan = null; gesehen = ''; gestoppt = ''; bleibKopie = false; kopieZeile.value = null; kopieLaufwerk.value = null;
    await kopieOeffnen();
    return;
  }
  if (s.status !== 'ready') return;
  const stand = kennzeichen(s);
  if (stand === gesehen) return;
  gesehen = stand;
  if (s.volume.id === kopieLaufwerk.peek()) {
    plan = null;
    await offenOhneKarte(s).catch(() => undefined);
    if (bleibKopie && !s.scan?.tempDirs.length) { bleibKopie = false; const v = volumes.peek().find(istKarte); if (v) zurKarte(v); }
    return;
  }
  // Nur Karten, die Dudelino kennt (Katalog mit Kennung), und die beschreibbar und lesbar sind.
  const id = s.catalogOnCard ? s.catalog?.id : undefined;
  if (!id || s.info.writable === false || s.info.readOnly || s.unreadable?.length) { plan = null; kopieZeile.value = null; return; }
  if (gestoppt === id) return;
  const e = lade().kopien[id];
  const da = !!e && !!(await orte.folder(e.ordner).catch(() => null));
  await arbeite('workcopy', (signal) => (e?.base && da ? abgleichen(s, id, signal) : anlegen(s, id, e, signal)), (x, ab) => {
    if (istWeg(s.volume.id)) { kopieZeile.value = null; return; }
    gestoppt = id;
    kopieZeile.value = { text: ab ? 'Arbeitskopie unvollständig' : `Arbeitskopie: ${grund(x)}`, knopf: ab ? 'Fortsetzen' : 'Noch einmal versuchen', tun: () => { gestoppt = ''; gesehen = ''; kopieZeile.value = null; void takt(); } };
  });
}

const istKarte = (v: Volume) => !isBuiltInDrive(v) && looksLikeCard(v) && v.canEject;

/** Die zuletzt benutzte Kopie öffnen, wenn keine Karte da ist und niemand gerade eine aussucht. */
async function kopieOeffnen() {
  if (remembered.peek() || dialoge.peek().length || seiten.peek().length || volumes.peek().some(istKarte)) return;
  const d = lade();
  const e = [d.kopien[d.zuletzt ?? ''], ...Object.values(d.kopien)].find((x) => x?.base);
  if (!e) return;
  const v = await orte.open(e.ordner).catch(() => null);
  if (!v || card.peek()) { if (v) void plattform.volumes.forget?.(v); return; }
  kopieLaufwerk.value = v.id;
  await openVolume(v);
}

/** Von der offenen Kopie zur Karte, sobald nichts mehr in die Kopie geht. */
function zurKarte(neu: Volume) {
  const c = card.peek();
  if (!c || c.volume.id !== kopieLaufwerk.peek()) return;
  if (!volumes.peek().some((v) => v.id === neu.id)) return;
  if (schreibt() || laeuft) { setTimeout(() => zurKarte(neu), 500); return; }
  if (fachFragtErst(() => zurKarte(neu))) return;
  void openVolume(neu);
  kopieLaufwerk.value = null;
  kopieZeile.value = null;
  void plattform.volumes.forget?.(c.volume);
}

/** „Arbeitskopie öffnen“: dort räumt „Dateien zurücklegen“ den Hilfsordner auf, danach geht es mit der Karte weiter. */
async function kopieAufraeumen(id: string) {
  const v = await orte.open(lade().kopien[id].ordner).catch(() => null);
  if (!v) { meldeFehler('Der Ordner der Arbeitskopie fehlt.'); return; }
  bleibKopie = true;
  kopieLaufwerk.value = v.id;
  await openVolume(v);
}

/** Eine SD-Karte kommt dazu, während die Kopie offen ist: dann die Karte. */
function karteStattKopie(): () => void {
  let bekannt = new Set<string>();
  return effect(() => {
    const liste = volumes.value;
    const neu = liste.find((v) => !bekannt.has(v.id) && istKarte(v));
    bekannt = new Set(liste.map((v) => v.id));
    if (neu) setTimeout(() => zurKarte(neu), 0);
  });
}

/** Einmal beim Start der Desktop-App (desktop.tsx). */
export function arbeitskopieStarten(p: Platform): () => void {
  if (!p.volumes.workcopy) return () => undefined;
  orte = p.volumes.workcopy;
  plattform = p;
  const setzen = (an: boolean) => {
    const d = lade();
    d.an = an;
    speichere(d);
    arbeitskopie.value = { ...arbeitskopie.peek()!, an };
    gesehen = ''; gestoppt = '';
    if (an) { void takt(); return; }
    laeuft?.abort();
    plan = null;
    kopieZeile.value = null;
  };
  arbeitskopie.value = { an: lade().an, ordner: '', setzen };
  void orte.home().then((ordner) => (arbeitskopie.value = { ...arbeitskopie.peek()!, ordner })).catch(() => undefined);
  const weg = karteStattKopie();
  const uhr = setInterval(() => void takt().catch((e) => console.warn('arbeitskopie', e)), 2000);
  return () => { weg(); clearInterval(uhr); };
}
