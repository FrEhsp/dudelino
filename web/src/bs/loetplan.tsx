// Lötplan (loetplan.ts der GTK-App 0.4.9): fertige Fritzing-Bilder (Steckplatinen-Ansicht), Grundplan plus Extras, ganz
// oder Schritt für Schritt. Keine eigenen Zeichnungen (Frank). Zweigeteilt: links die Wahl, was vor dem Löten
// nachzusehen ist, die Teile und die Drähte; rechts der Plan, so groß wie Platz ist, mit Zoom. Unter 820 px zuerst der
// Plan, die Auswahl hinter „Auswahl zeigen“.
// Die Grundpläne liegen unter public-bs/bs-loetplan/, die Gesamtpläne (Grundplan plus Extras) kopiert erst der Build
// der Web-Version nach bs-loetplan/gesamt/ (vite.bs.config.ts): je Plan eine Schichten-Datei mit allen Schritten
// (schichten/*.svgz, loetplanBlatt.ts) und das Haupt-PNG als Rückfall. Ohne sie gibt es nur die Grundpläne.
// Die Drähte und ihre Belege kommen aus 0.7.4 (loetplanVerdrahtung, loetplanBelege): Unbelegtes steht nie als sicher da.
// Extras, die das Bild nicht enthält, nennt die Seite beim Bild („Nicht im Bild“), sie haben ihren Einzelplan, einen
// eigenen Schritt und ein eigenes Blatt im Druck; Drähte des Grundplans, die ein Extra ersetzt, fallen aus Liste und
// Schritt (loetplanErsetzt.ts).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { plat } from '../app/state';
import { aufbau, bereinige, loetplanWahl, waehle, EXTRAS as ALLE_EXTRAS, SCHLIESST_AUS, type ExtraId, type Kopfhoerer, type LoetplanWahl, type SchalterPins } from '../features/workshop/loetplan';
import { extras as alleExtras, schema, type ExtraPlan } from '../features/workshop/loetplanVerdrahtung';
import { WOZU } from '../features/workshop/loetplanWozu';
import { BELEGE, quelleKurz, quelleVon, stufeVon, STUFE_TEXT, type BelegId } from '../features/workshop/loetplanBelege';
import { bild as bildVon, listeVon, CHIP_NAMEN, type Bild } from '../features/workshop/loetplanBild';
import { ersetztDurch, grundZeileErsetzt, zeilenVonExtra, type Zeile } from '../features/workshop/loetplanErsetzt';
import { ALARM_TEXT } from '../core/firmware/baukasten';
import { beiDrucken, fehlerText, meldeFehler, meldung, push, schmal, seiten, useSchliesser } from './fenster';
import { fotoModus } from './foto';
import { Banner, ComboRow, ExpanderRow, Group, HeaderBar, Icon, Knopf, Menu, Page, Row, Spinner, SwitchRow, ZoomBild } from './ui';
import { Umschalter, druckDialog } from './druck';
import { bastler } from './bastler';
import { boxTesten } from './boxpruefen';
import { blaetter, blaetterPdf, planPng, useLautsprecherDraehte, useSchichtBild, type Blatt, type BildQuelle, type BlattZeile } from './loetplanBlatt';
import './bastler.css';

const BASIS = `${import.meta.env.BASE_URL}bs-loetplan/`;

type PlatineId = 'frei-nano' | 'frei-every' | 'classic' | 'aio' | 'aioplus';
const PLATINEN: [PlatineId, string][] = [
  ['frei-nano', 'Ohne Platine (Nano)'],
  ['frei-every', 'Ohne Platine (Nano Every)'],
  ['classic', 'Classic-Platine v1.7'],
  ['aio', 'All-in-One'],
  ['aioplus', 'All-in-One Plus'],
];
type TonId = 'Lautsprecher' | 'Kopfhoererplatine' | 'Buchse';
const TON: [TonId, string][] = [['Lautsprecher', 'Lautsprecher'], ['Kopfhoererplatine', 'Kopfhörerplatine'], ['Buchse', 'Kopfhörerbuchse']];
/** Extras, die in Gesamtplänen vorkommen, falls gesamtplaene.json nicht geladen ist (ohne Netz). Sonst gilt, was die
 *  Schlüssel der Datei für die gewählte Box sagen. */
const MIT_PLAN: ExtraId[] = ['drehgeber', 'poti', 'ring', 'ledtasten', 'pololu', 'dauerled', 'akku', 'usbc'];
/** Wie ein Beitrag zum Plan steht (quellen.json, art). A plain source needs no word (Audit L15). */
const ART: Record<string, string> = { gegenprobe: 'Gegenprobe', vergleich: 'Gleicher Aufbau im Forum', 'vergleich-tng': 'Schaltplan im TNG-Quelltext' };
/** Schlüssel eines Gesamtplans aus einer Menge Extras, unabhängig von der Reihenfolge. */
const menge = (l: readonly string[]) => [...l].sort().join('+');
const KH: Record<TonId, Kopfhoerer> = { Lautsprecher: 'keine', Kopfhoererplatine: 'platine', Buchse: 'buchse' };
const TON_VON: Record<Kopfhoerer, TonId> = { keine: 'Lautsprecher', platine: 'Kopfhoererplatine', buchse: 'Buchse' };
const dateiName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

interface Gesamtplan { bild: string; fritzing?: string; schritte?: { titel: string }[] }
/** The layer file of a plan: same name as its picture (schichten/<name>.svgz). */
const schichtenVon = (e: Gesamtplan) => `gesamt/schichten/${e.bild.split('/').pop()!.replace(/\.png$/, '.svgz')}`;

/** Die Gesamtpläne, falls der Build sie mitbringt. Fehlt die Datei (404), gibt es nur die Grundpläne; geht das Netz
 *  nicht, antwortet der Server mit einem Fehler oder mit etwas anderem als JSON (etwa die Anmeldeseite eines WLANs),
 *  sagt die Seite es, und das nächste Öffnen fragt neu (Audit 2, Nr. 37). */
interface Quelle { url: string; titel: string; art: string; hinweis?: string }
type Daten = { gesamt: Record<string, Gesamtplan>; einzel: Record<string, string>; quellen: Record<string, Quelle[]>; belege: Record<string, string[]>; fehler?: string };
let daten: Promise<Daten> | null = null;
function ladeDaten(): Promise<Daten> {
  return (daten ??= (async (): Promise<Daten> => {
    // The three lists at the same time (Audit P6): einzel plans per extra, sources per plan, the full plans.
    const einzelP = fetch(`${BASIS}extras/zuordnung.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Promise<Record<string, string>>;
    const quellenP = fetch(`${BASIS}quellen.json`).then((r) => (r.ok ? r.json() : {})).then((j: { plaene?: Record<string, Quelle[]>; belege?: Record<string, string[]> }) => ({ plaene: j?.plaene ?? {}, belege: j?.belege ?? {} })).catch(() => ({ plaene: {}, belege: {} })) as Promise<{ plaene: Record<string, Quelle[]>; belege: Record<string, string[]> }>;
    const gesamtP = (async (): Promise<{ gesamt: Record<string, Gesamtplan>; fehler?: string }> => {
      try {
        const r = await fetch(`${BASIS}gesamt/gesamtplaene.json`);
        if (r.status === 404) return { gesamt: {} };
        if (!r.ok) throw new Error(`Server meldet Fehler ${r.status}.`);
        const j = await r.json().catch(() => { throw new Error('Antwort des Servers ist kein Lötplan.'); });
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Antwort des Servers ist kein Lötplan.');
        return { gesamt: j as Record<string, Gesamtplan> };
      } catch (e) {
        return { gesamt: {}, fehler: navigator.onLine === false ? 'ohne Netz' : fehlerText(e) };
      }
    })();
    const [einzel, quellen, g] = await Promise.all([einzelP, quellenP, gesamtP]);
    if (g.fehler) daten = null;
    return { gesamt: g.gesamt, einzel, quellen: quellen.plaene, belege: quellen.belege, ...(g.fehler ? { fehler: g.fehler } : {}) };
  })());
}

function grundSchluessel(p: PlatineId, t: string, ton: TonId): string {
  if (p === 'frei-nano' || p === 'frei-every') return `frei-${t}-${KH[ton]}-${p === 'frei-nano' ? 'nano' : 'every'}`;
  if (p === 'classic') return `classic-${t}-${KH[ton]}`;
  return `${p}-${t}`;
}
function grundplan(p: PlatineId, tasten: string, ton: TonId): string {
  if (p === 'frei-nano' || p === 'frei-every') return `TonUINO-Classic-${tasten}Tasten-${ton}-${p === 'frei-nano' ? 'Nano' : 'NanoEvery'}`;
  if (p === 'classic') return `TonUINO-Classic-Platine-${tasten}Tasten-${ton}`;
  return `TonUINO-${p === 'aio' ? 'AiO' : 'AiOplus'}-${tasten}Tasten`;
}
const platineVon = (w: LoetplanWahl): PlatineId => (w.platine === 'frei' ? (w.nano === 'every' ? 'frei-every' : 'frei-nano') : w.platine);
const istAio = (p: PlatineId) => p === 'aio' || p === 'aioplus';
/** Die Wahl dieser Seite als LoetplanWahl von 0.7.4 (die anderen Werkzeuge lesen sie, z. B. Box testen). */
function wahlVon(p: PlatineId, t: '3' | '5', ton: TonId, extras: ExtraId[], schalter?: SchalterPins): LoetplanWahl {
  return { platine: p === 'frei-nano' || p === 'frei-every' ? 'frei' : p, tasten: t === '5' ? 5 : 3, kh: KH[ton], ansicht: 'oben', nano: p === 'frei-every' ? 'every' : 'nano', extras, ...(schalter ? { schalter } : {}) };
}

/** Unter 820 px klappt die Auswahl ein (wie der Breakpoint der GTK-Seite). */
function useEingeklappt() {
  const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 820px)') : null;
  const [eng, setEng] = useState(!!mq?.matches);
  useEffect(() => {
    if (!mq) return;
    const f = () => setEng(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return eng;
}

/** A4, quer bei breitem Bild, 10 mm Rand, das Bild so groß wie es passt (wie die GTK-App). */
export function seiteFuer(w: number, h: number) {
  const quer = h < w;
  const W = quer ? 297 : 210, H = quer ? 210 : 297, rand = 10;
  let bw = W - 2 * rand, bh = (bw * h) / w;
  if (bh > H - 2 * rand) { bh = H - 2 * rand; bw = (bh * w) / h; }
  return { W, H, x: (W - bw) / 2, y: (H - bh) / 2, bw, bh, quer };
}
/** Das Blatt, auf das der Plan gedruckt wird: quer bei breitem Plan (wie loetplan.ts:322 der GTK-App). Fest hoch
 *  druckte der Browser nur die linke Hälfte des Querblatts, vergrößert (Audit 2, Nr. 2). */
export function druckSeite(w: number, h: number): { widthMm: number; heightMm: number } {
  const s = seiteFuer(w, h);
  return { widthMm: s.W, heightMm: s.H };
}

/** Print, PDF and picture of what the page shows (one job: name and sheets). Shared by the plan and the single plans. */
interface Auftrag { name: string; blaetter: () => Blatt[]; bild: BildQuelle; fzz?: { pfad: string; datei: string } }
function useAuftrag(a: Auftrag) {
  const [laed, setLaed] = useState(false);
  const jetzt = useRef(a);
  jetzt.current = a;
  const lauf = async (f: () => Promise<void>, fehler: string) => {
    if (laed) return;
    setLaed(true);
    try { await f(); } catch (e) { meldeFehler(`${fehler}: ${navigator.onLine === false ? 'Keine Verbindung zum Internet.' : fehlerText(e)}`); }
    setLaed(false);
  };
  const sichern = async (datei: string, blob: Blob) => { if (await plat().files.save(datei, blob)) meldung(`Gespeichert: „${datei}“`); };
  const pdf = () => lauf(async () => { const a = jetzt.current; await sichern(`${a.name}.pdf`, await blaetterPdf(await blaetter(a.blaetter()))); }, 'PDF nicht erstellt');
  const bild = () => lauf(async () => { const a = jetzt.current; await sichern(`${a.name}.png`, await planPng(a.bild)); }, 'Bild nicht gespeichert');
  const fzz = () => lauf(async () => {
    const f = jetzt.current.fzz!;
    const r = await fetch(BASIS + f.pfad);
    if (!r.ok) throw new Error(r.status === 404 ? 'Datei nicht gefunden.' : `Datei nicht geladen (${r.status}).`);
    await sichern(f.datei, new Blob([await r.arrayBuffer()], { type: 'application/octet-stream' }));
  }, 'Nicht gespeichert');
  // The sheets first: whether the plan is wide decides the sheet in the print dialog.
  const druck = async () => {
    if (laed) return;
    const a = jetzt.current;
    setLaed(true);
    let b: Awaited<ReturnType<typeof blaetter>>;
    try { b = await blaetter(a.blaetter()); } catch (e) { setLaed(false); meldeFehler(`Drucken hat nicht geklappt: ${navigator.onLine === false ? 'Keine Verbindung zum Internet.' : fehlerText(e)}`); return; }
    setLaed(false);
    await druckDialog({ name: a.name, page: b.quer ? { widthMm: 297, heightMm: 210 } : { widthMm: 210, heightMm: 297 }, pages: b.bilder.length, pdf: () => blaetterPdf(b), bilder: async () => b.bilder, ohneDrucker: () => void pdf() });
  };
  const items = (bereit = true) => [
    { label: 'Drucken …', icon: 'printer', onClick: () => void druck(), disabled: laed || !bereit },
    { label: 'Als PDF speichern …', icon: 'file-earmark-pdf', onClick: () => void pdf(), disabled: laed || !bereit },
    { label: 'Bild speichern …', icon: 'image', onClick: () => void bild(), disabled: laed || !bereit },
    // Der Browser kann Fritzing nicht starten: die Datei speichern, dann in Fritzing öffnen.
    ...(a.fzz ? [{ label: 'Fritzing-Datei speichern …', icon: 'box-arrow-down', onClick: () => void fzz(), disabled: laed || !bereit }] : []),
  ];
  return { druck, items, laed };
}

/** Strg+P prints what is on screen: only the page on top registers its print (Audit L3). */
function useDruckOben(tag: string, druck: () => void) {
  const oben = seiten.value.at(-1)?.tag === tag;
  const f = useRef(druck);
  f.current = druck;
  useEffect(() => (oben ? beiDrucken(() => f.current()) : undefined), [oben]);
}

/** Solange die Auswahl über dem Plan liegt (unter 820 px): Escape und Zurück schließen erst sie, nicht den ganzen
 *  Lötplan (Audit 2, Nr. 35). Als eigene Komponente, damit sie nur dann oben auf der Ebene steht. */
function AuswahlSchliesser({ zu }: { zu: () => void }) {
  useSchliesser(zu);
  return null;
}

/** Farbe eines Drahts als Punkt vor der Zeile (wie ● in der GTK-App), mit Rand: Schwarz im Dunklen, Weiß im Hellen (L13). */
const Punkt = ({ farbe }: { farbe?: string | null }) => <span class={`lp-punkt${farbe ? '' : ' leer'}`} style={farbe ? { background: farbe } : undefined} aria-hidden="true" />;

/** The lines of a step's box (or a single plan): colour, from → to, the level, the source when not proven (L12). */
function Kasten({ kopf, zeilen, achtung }: { kopf?: string; zeilen: Zeile[]; achtung?: string }) {
  return (
    <div class="card lp-kasten">
      {kopf ? <div class="heading">{kopf}</div> : null}
      {zeilen.map((z, i) => (
        <div key={i} class={`lp-draht${z.frei ? ' frei' : ''}`}>
          <Punkt farbe={z.farbe} /><span>{z.text}</span>
          {z.stufe !== 'geprueft' ? <span class="text-warning-adw caption" title={quelleVon(z.belege)}><Icon name="exclamation-triangle" class="me-1" />{STUFE_TEXT[z.stufe]}: {quelleKurz(z.belege)}</span> : null}
        </div>
      ))}
      {achtung ? <div><span class="fw-bold">Achtung:</span> {achtung}</div> : null}
    </div>
  );
}

/** A line for print and PDF from a wire line. */
const blattZeile = (z: Zeile): BlattZeile => ({ farbe: z.farbe, text: z.stufe === 'geprueft' ? z.text : `${z.text} (${STUFE_TEXT[z.stufe]})` });
// Nur die Tatsache, kurz (Frank 15.11.: „Das oben find ich kaum verständlich“; Wortlaut wie GTK 0.4.52).
const stellenText = (n: number) => (n === 1 ? 'Eine Stelle ist nicht sicher belegt.' : `${n} Stellen sind nicht sicher belegt.`);
/** Where the speaker hangs when an extra takes it (Kein Knacken, Kopfhörer erkennen). */
const lsAn = (id: string) => (id === 'hperkennung' ? 'an der Kopfhörer-Erkennung' : 'am Bauteil gegen das Knacken');

/** Einzelplan eines Extras (Fritzing, bs-loetplan/extras/), als eigene Seite mit Zoom. */
interface Einzel { titel: string; kurz: string; name: string; zeilen: Zeile[]; dateiName: string }
function einzelplan(e: Einzel) {
  push(e.kurz, () => <EinzelplanSeite e={e} />, `einzelplan-${e.name}`);
}
function EinzelplanSeite({ e }: { e: Einzel }) {
  const url = `${BASIS}extras/${e.name}.png`;
  const offen = e.zeilen.filter((z) => z.stufe !== 'geprueft' && !z.frei);
  const [zeigen, setZeigen] = useState(false);
  const bild: BildQuelle = { vektor: url.replace(/\.png$/, '.svgz'), png: url };
  const a = useAuftrag({
    name: e.dateiName,
    bild,
    blaetter: () => [{ bild, titel: e.titel, zeilen: offen.length ? [{ text: stellenText(offen.length), warn: true }, ...offen.map(blattZeile)] : [] }],
    fzz: { pfad: `extras/${e.name}.fzz`, datei: `${e.dateiName}.fzz` },
  });
  useDruckOben(`einzelplan-${e.name}`, () => void a.druck());
  return (
    <Page titel={e.kurz} voll ohneScroll end={<Menu label="Mehr zum Plan" items={a.items()} />}>
      <div class="lp-einzel lp-bild d-flex flex-column flex-grow-1" style={{ minHeight: 0 }}>
        {offen.length ? <Banner knopf={<Knopf onClick={() => setZeigen(!zeigen)} aria-expanded={zeigen}>{zeigen ? 'Ausblenden' : 'Zeigen'}</Knopf>}><span class="lp-band-lang">{stellenText(offen.length)}</span><span class="lp-band-kurz">{offen.length === 1 ? 'Eine Stelle nachsehen' : `${offen.length} Stellen nachsehen`}</span></Banner> : null}
        {zeigen ? <Kasten zeilen={offen} /> : null}
        <div class="lp-plan" data-bild={`extras/${e.name}`}>
          <ZoomBild blatt behalten src={url} vektor={bild.vektor} alt={`Lötplan ${e.titel}`} />
        </div>
      </div>
    </Page>
  );
}

interface Start { p?: PlatineId; t?: '3' | '5'; extras?: ExtraId[]; schritt?: number; /** opened without a plan given: the view from before comes back */ wieder?: boolean }

// "Schritt für Schritt" and the step survive a reload of the tab (K13), for the same choice of box and extras only.
const ANSICHT = 'tonuino-studio:loetplan-ansicht';
function gemerkteAnsicht(): number | undefined {
  try {
    const a = JSON.parse(sessionStorage.getItem(ANSICHT) ?? 'null');
    return a && a.wahl === JSON.stringify(loetplanWahl.peek()) && typeof a.schritt === 'number' ? a.schritt : undefined;
  } catch { return undefined; }
}
function merkeAnsicht(schritt: number | undefined) {
  try { sessionStorage.setItem(ANSICHT, JSON.stringify({ wahl: JSON.stringify(loetplanWahl.peek()), schritt })); } catch { /* no storage */ }
}

/** One step of "Schritt für Schritt". */
type LpSchritt =
  /** A layer of the full plan (1 = base plan); the base plan in words beside its layer (GTK 0.4.67). */
  /** `grund`: the key of the base-plan text step; the picture then shows only what is built so far (GTK 0.4.97). */
  | { art: 'schicht'; titel: string; k: number; kopf?: string; zeilen?: Zeile[]; achtung?: string; grund?: string }
  /** A step in words beside the picture of the whole plan (from 0.7.4); with `grund` only what is built so far. */
  | { art: 'text'; titel: string; kopf: string; zeilen: Zeile[]; achtung?: string; grund?: string }
  /** An extra the picture does not have: its own plan and its wires (Audit L7). */
  | { art: 'einzel'; titel: string; x: ExtraPlan; name?: string; zeilen: Zeile[] }
  /** The whole plan (the board without the extras of the next steps). */
  | { art: 'grund'; titel: string };

function LoetplanSeite({ start }: { start: Start }) {
  const [d, setD] = useState<Daten | null>(null);
  const laden = () => { setD(null); void ladeDaten().then(setD); };
  useEffect(laden, []);
  const lw = loetplanWahl.value;
  const p = platineVon(lw), t: '3' | '5' = lw.tasten === 5 ? '5' : '3', ton = TON_VON[lw.kh] ?? 'Kopfhoererplatine', pins = lw.schalter;
  const [erster] = useState(() => start.schritt ?? (start.wieder ? gemerkteAnsicht() : undefined));
  const [ganz, setGanz] = useState(!erster);
  const [schritt, setSchritt] = useState(Math.max(0, (erster ?? 1) - 1));
  useEffect(() => merkeAnsicht(ganz ? undefined : schritt + 1), [ganz, schritt, lw]);
  const eingeklappt = useEingeklappt();
  const eng = schmal.value;
  const [auswahlOffen, setAuswahlOffen] = useState(false);

  const setze = (patch: { p?: PlatineId; t?: '3' | '5'; ton?: TonId; extras?: ExtraId[]; schalter?: SchalterPins | null }) => {
    const np = patch.p ?? p, nt = patch.t ?? t, nton = patch.ton ?? ton;
    setSchritt(0);
    const sch = patch.schalter === null ? undefined : patch.schalter ?? pins;
    waehle({ ...wahlVon(np, nt, nton, patch.extras ?? lw.extras, sch), kh: istAio(np) ? lw.kh : KH[nton], schalter: sch });
  };

  const gesamt = d?.gesamt ?? {};
  const plan = useMemo(() => {
    const gk = grundSchluessel(p, t, ton);
    const da = Object.keys(gesamt).filter((k) => k.startsWith(`${gk}|`)).map((k) => k.split('|')[1].split('+'));
    const nachMenge = new Map(Object.keys(gesamt).filter((k) => k.startsWith(`${gk}|`)).map((k) => [menge(k.split('|')[1].split('+')), gesamt[k]]));
    const imGesamt = (k: ExtraId) => (d?.fehler ? MIT_PLAN.includes(k) : da.some((l) => l.includes(k)));
    // The switch's plan only once the legs are known (Audit L8).
    const einzelVon = (k: ExtraId) => (k === 'schalter' ? (pins ? d?.einzel[`schalter|${pins}`] : undefined) : d?.einzel[`${k}|${p}|${t}`]);
    // Welche Extras gibt es für diese Box? Aus 0.7.4 (Text, Teile, Sperren), mit Fritzing-Plan oder ohne.
    const plaene: ExtraPlan[] = alleExtras(wahlVon(p, t, ton, [], pins));
    // Ohne Gesamtpläne (kein Netz) stehen die Extras mit Plan grau da, statt zu fehlen (Audit 2, Nr. 36).
    const ohneDaten = !!d?.fehler;
    const sichtbar = plaene.filter((x) => ohneDaten || imGesamt(x.id) || !!d?.einzel[`${x.id}|${p}|${t}`] || x.id === 'schalter');
    // One set that can be drawn together (Audit L6): what one before rules out stays off.
    const jetzt = bereinige(ALLE_EXTRAS.filter((k) => lw.extras.includes(k) && sichtbar.some((x) => x.id === k && !x.gesperrt)));
    const jetztPlan = jetzt.filter(imGesamt);
    const name = (k: ExtraId) => plaene.find((x) => x.id === k)?.titel ?? (k === 'wecker' ? ALARM_TEXT.label : CHIP_NAMEN[k]);
    const schalter = sichtbar.map((x) => {
      const an = jetzt.includes(x.id);
      if (x.gesperrt) return { x, an: false, geht: false, unter: x.gesperrt };
      // Without the list of full plans: the switch shows the choice and cannot be changed (Audit L11).
      if (ohneDaten && imGesamt(x.id)) return { x, an, geht: false, unter: '' };
      if (an) return { x, an, geht: true, unter: '' };
      // Gleicher Pin oder gleicher Stromweg (SCHLIESST_AUS), oder kein Gesamtplan für diese Zusammenstellung.
      const gegen = jetzt.filter((j) => SCHLIESST_AUS[x.id]?.includes(j));
      const ohnePlan = !ohneDaten && imGesamt(x.id) && !nachMenge.has(menge([...jetztPlan, x.id]));
      const nicht = gegen.length ? gegen : ohnePlan ? jetztPlan : [];
      if (nicht.length) return { x, an: false, geht: false, unter: `Nicht zusammen mit: ${nicht.map(name).join(', ')}` };
      return { x, an: false, geht: true, unter: '' };
    });
    // Chosen elsewhere (saved, „Firmware aufspielen“) but not on this page: said in one line (Audit LG4, L6).
    const nichtImPlan = lw.extras.filter((k) => !jetzt.includes(k)).map(name);
    const eintrag: Gesamtplan | null = !ohneDaten && jetztPlan.length ? nachMenge.get(menge(jetztPlan)) ?? null : null;
    const datei = eintrag ? `gesamt/${eintrag.bild}` : `${grundplan(p, t, ton)}.png`;
    const vektor = eintrag ? schichtenVon(eintrag) : `${grundplan(p, t, ton)}.svgz`;
    const fzz = eintrag ? (eintrag.fritzing ? `gesamt/${eintrag.fritzing}` : '') : `${grundplan(p, t, ton)}.fzz`;
    const w = wahlVon(p, t, ton, jetzt, pins);
    const gewaehlt = alleExtras(w).filter((x) => jetzt.includes(x.id) && !x.gesperrt);
    // Wires of the base plan an extra replaces are not in the list (Audit LG1, TG1): its own list names the new way.
    const grund = (schema(w)?.kabel ?? (w.platine === 'classic' ? aufbau(w).kabel : [])).filter((k) => !ersetztDurch(w, jetzt, k));
    const kabel = [
      // Grundplan: die Classic v1.7 hat ihre Drähte in aufbau(), die anderen Platinen in schema().
      ...grund.map((k) => ({ ...k, teil: 'Grundplan' })),
      ...gewaehlt.flatMap((x) => (x.plan?.kabel ?? []).map((k) => ({ ...k, teil: x.titel }))),
    ];
    const offen = kabel.filter((k) => stufeVon(k.belege) !== 'geprueft');
    const fehlt = gewaehlt.filter((x) => x.fehlt);
    // Extras the picture does not have: named beside the picture, with their own plan (Audit L1).
    const nichtImBild = gewaehlt.filter((x) => !(eintrag && jetztPlan.includes(x.id)));
    const einzeln = Object.fromEntries(nichtImBild.map((x) => [x.id, einzelVon(x.id)]).filter(([, v]) => v)) as Record<string, string>;
    // Quellen: Grundplan, dann jedes gewählte Extra (Schlüssel wie in quellen.json); der Schalter erst mit Beinchen.
    // Belege der Kabel zuerst (Text und Stufe aus loetplanBelege.ts), dann die Forum-Beiträge (Lötplan-Thread 13.11.).
    // Gleich lautende Belege (mehrere Kabel, eine Quelle) stehen einmal da.
    const belegeVon = (k: string) => {
      const gesehen = new Set<string>();
      return (d?.belege[k] ?? []).filter((id): id is BelegId => id in BELEGE).filter((id) => { const t = quelleKurz([id]); return !!t && !gesehen.has(t) && !!gesehen.add(t); });
    };
    const quelleVonSchluessel = (teil: string, k: string | undefined) => ({ teil, belege: k ? belegeVon(k) : [], liste: (k ? d?.quellen[k] : undefined) ?? [] });
    const quellen = [quelleVonSchluessel('Grundplan', gk), ...gewaehlt.map((x) => quelleVonSchluessel(x.titel, x.id === 'schalter' ? (pins ? `schalter|${pins}` : undefined) : `${x.id}|${p}|${t}`))].filter((q) => q.liste.length || q.belege.length);

    // The steps: the layers of the full plan, else the steps in words of 0.7.4; then each extra the picture lacks.
    let textBild: Bild | null = null;
    if (!eintrag) { try { textBild = bildVon(w); } catch (e) { console.error('loetplan', e); } }
    const einzelSchritt = (x: ExtraPlan): LpSchritt => ({ art: 'einzel', titel: x.titel, x, name: einzeln[x.id], zeilen: zeilenVonExtra(x) });
    let schritte: LpSchritt[] = [];
    // Zeilen eines Text-Schritts; mit Pololu geht das andere Bein von Play/Pause an Pololu A, nicht an GND (wie GTK 0.4.67).
    const pololu = jetzt.includes('pololu');
    const textZeilen = (b: Bild, key: string): Zeile[] =>
      listeVon(b, key).filter((z) => !grundZeileErsetzt(w, jetzt, key, z)).map((z) => {
        const nach = pololu && z.nach === 'das andere Bein jeder Taste' ? 'das andere Bein jeder Taste außer Play/Pause' : z.nach;
        return { farbe: z.farbe, text: `${z.von}${nach ? ` → ${nach}` : ''}`, stufe: z.stufe, belege: z.belege, ...(!z.nach && !z.farbe ? { frei: true } : {}) };
      });
    if (eintrag?.schritte?.length) {
      // Der Grundplan bleibt Schritt für Schritt mit Text, die Extras kommen als Bild-Schritte dazu (GTK 0.4.67, Frank 17.11.).
      let grundBild: Bild | null = null;
      try { grundBild = bildVon(wahlVon(p, t, ton, [], pins)); } catch (e) { console.error('loetplan', e); }
      const grundText = (grundBild?.schritte ?? []).filter((s) => !s.extra).map((s): LpSchritt => ({ art: 'schicht', titel: s.titel, k: 1, kopf: s.kurz, zeilen: textZeilen(grundBild!, s.key), grund: s.key, ...(s.achtung ? { achtung: s.achtung } : {}) }));
      const lagen = eintrag.schritte.map((s, i): LpSchritt => ({ art: 'schicht', titel: s.titel, k: i + 1 }));
      schritte = [...(grundText.length ? [...grundText, ...lagen.slice(1)] : lagen), ...nichtImBild.map(einzelSchritt)];
    } else if (textBild?.schritte.length) {
      schritte = textBild.schritte.map((s): LpSchritt => {
        const x = s.extra ? gewaehlt.find((g) => g.id === s.extra) : undefined;
        if (x && einzeln[x.id]) return einzelSchritt(x);
        const zeilen: Zeile[] = x
          ? zeilenVonExtra(x)
          : textZeilen(textBild!, s.key);
        // A step title names the extra as the page does (Audit L15).
        return { art: 'text', titel: x?.titel ?? s.titel, kopf: s.kurz, zeilen, ...(x ? {} : { grund: s.key }), ...(s.achtung ? { achtung: s.achtung } : {}) };
      });
    } else if (nichtImBild.length) {
      schritte = [{ art: 'grund', titel: 'Grundplan' }, ...nichtImBild.map(einzelSchritt)];
    }
    return { datei, vektor, fzz, eintrag, schalter, gewaehlt, kabel, offen, fehlt, jetzt, einzeln, nichtImBild, nichtImPlan, quellen, schritte };
  }, [lw, d]);

  const n = plan.schritte.length;
  const zeigtSchritte = !ganz && n > 0;
  const nr = Math.min(schritt, Math.max(0, n - 1));
  const s = zeigtSchritte ? plan.schritte[nr] : undefined;
  const sx = s?.art === 'einzel' ? s : undefined;
  // The layer file: the whole plan, or the step (picture as a vector, from one file; Lötplan-Thread 13.11.).
  const schichtUrl = (plan.eintrag && (!s || s.art === 'schicht')) || (s?.art === 'text' && s.grund) ? BASIS + plan.vektor : undefined;
  // A step drawn from a layer file: a layer of the full plan, or a text step of the base plan (GTK 0.4.97).
  const lage = s?.art === 'schicht' ? { k: s.k, grund: s.grund } : s?.art === 'text' && s.grund ? { k: 1, grund: s.grund } : undefined;
  // An extra takes the speaker: the base and whole plan leave out its direct wires (as GTK, Audit R3 Lötplan 1).
  const lsX = plan.nichtImBild.find((x) => x.id === 'lsaus' || x.id === 'hperkennung');
  const lsOhne = useLautsprecherDraehte(BASIS, lsX ? plan.vektor : undefined);
  const ohne = !sx && lsOhne?.length ? lsOhne : undefined;
  const schicht = useSchichtBild(lage ? schichtUrl : undefined, lage ? lage.k : null, ohne, lage?.grund);
  const pngUrl = BASIS + (sx?.name ? `extras/${sx.name}.png` : plan.datei);
  const vektorUrl = sx ? (sx.name ? `${BASIS}extras/${sx.name}.svgz` : undefined) : BASIS + plan.vektor;
  const schrittOhneBild = !!lage && !!schicht.fehler;
  const titelSchritt = s ? `Schritt ${nr + 1} von ${n}: ${s.titel}` : '';
  const nOffen = plan.offen.length + plan.fehlt.length;
  const platinenName = PLATINEN.find((x) => x[0] === p)![1];
  // The file name tells plans apart like the picture's name: sound and extras too (KG6).
  const tonName = istAio(p) ? '' : ` ${TON.find((x) => x[0] === ton)![1]}`;
  const extraNamen = plan.gewaehlt.length ? ` mit ${plan.gewaehlt.map((x) => x.titel).join(', ')}` : '';
  const basisName = `Lötplan ${platinenName} ${t} Tasten${tonName}`;
  const name = dateiName(`${basisName}${extraNamen}${s ? ` Schritt ${nr + 1}` : ''}`);

  const einzelDaten = (x: ExtraPlan): Einzel => ({ titel: x.titel, kurz: CHIP_NAMEN[x.id] ?? x.titel, name: plan.einzeln[x.id], zeilen: zeilenVonExtra(x), dateiName: dateiName(`${basisName} ${x.titel}`) });
  const zeigeEinzel = (x: ExtraPlan) => einzelplan(einzelDaten(x));

  // What print, PDF and "Bild speichern" take: the picture on screen, the lines of the step, the plans of the extras.
  const bildQuelle: BildQuelle = { ...(lage && schichtUrl && !schrittOhneBild ? { schichten: { url: schichtUrl, ...lage } } : vektorUrl ? { vektor: vektorUrl } : {}), png: pngUrl, ...(ohne ? { ohne } : {}) };
  // The step that shows an extra the picture lacks (1-based; 0: none).
  const schrittVon = (x: ExtraPlan) => plan.schritte.findIndex((st) => (st.art === 'einzel' && st.x.id === x.id) || st.titel === x.titel) + 1;
  const siehe = (x: ExtraPlan, wo: string) => (x === lsX ? `Der Lautsprecher hängt ${lsAn(x.id)}, siehe ${wo}.` : `${x.titel}: siehe ${wo}.`);
  const imBildFehlt = [...(lsX ? [lsX] : []), ...plan.nichtImBild.filter((x) => x !== lsX)];
  const auftrag = useAuftrag({
    name,
    bild: bildQuelle,
    blaetter: () => {
      if (s) {
        const zeilen = (s.art === 'text' || s.art === 'einzel' || s.art === 'schicht' ? s.zeilen ?? [] : []).map(blattZeile);
        const achtung = s.art === 'text' || s.art === 'schicht' ? s.achtung : undefined;
        return [{ bild: bildQuelle, titel: titelSchritt, zeilen: [...zeilen, ...(achtung ? [{ text: `Achtung: ${achtung}`, warn: true }] : [])] }];
      }
      const kopf: BlattZeile[] = [
        ...plan.gewaehlt.filter((x) => x.hinweis).map((x) => ({ text: `${x.titel}: ${x.hinweis}`, warn: true })),
        ...(imBildFehlt.length ? [{ text: imBildFehlt.map((x) => { const i = plan.nichtImBild.filter((y) => plan.einzeln[y.id]).indexOf(x); return i >= 0 ? siehe(x, `Seite ${i + 2}`) : `Nicht im Bild: ${x.titel}.`; }).join(' · ') }] : []),
        ...(nOffen ? [{ text: stellenText(nOffen), warn: true }, ...plan.offen.map((k) => ({ farbe: k.farbe, text: `${k.text} (${STUFE_TEXT[stufeVon(k.belege)]})` })), ...plan.fehlt.map((x) => ({ text: `${x.titel}: ${x.fehlt!.warum}`, warn: true }))] : []),
      ];
      const haupt: Blatt = { bild: bildQuelle, titel: dateiName(`${basisName}${extraNamen}`), zeilen: kopf };
      // Each extra the picture lacks on its own sheet (Audit L1).
      const extra = plan.nichtImBild.filter((x) => plan.einzeln[x.id]).map((x): Blatt => {
        const url = `${BASIS}extras/${plan.einzeln[x.id]}.png`;
        const offen = zeilenVonExtra(x).filter((z) => z.stufe !== 'geprueft' && !z.frei);
        return { bild: { vektor: url.replace(/\.png$/, '.svgz'), png: url }, titel: x.titel, zeilen: offen.length ? [{ text: stellenText(offen.length), warn: true }, ...offen.map(blattZeile)] : [] };
      });
      return [haupt, ...extra];
    },
    ...(sx ? (sx.name ? { fzz: { pfad: `extras/${sx.name}.fzz`, datei: `${name}.fzz` } } : {}) : plan.fzz ? { fzz: { pfad: plan.fzz, datei: `${name}.fzz` } } : {}),
  });
  useDruckOben('loetplan', () => void auftrag.druck());

  const zeigeAuswahl = () => { setAuswahlOffen(true); setTimeout(() => document.getElementById('lp-nachsehen')?.scrollIntoView({ block: 'start' }), 0); };

  const auswahl = (
    <>
      <Group title="Die Box">
        <ComboRow title="Platine" value={p} options={PLATINEN.map(([value, label]) => ({ value, label }))} onChange={(np) => setze({ p: np })} />
        <ComboRow title="Tasten" value={t} options={[{ value: '3', label: '3 Tasten' }, { value: '5', label: '5 Tasten' }]} onChange={(nt) => setze({ t: nt })} />
        {!istAio(p) ? <ComboRow title="Ton" value={ton} options={TON.map(([value, label]) => ({ value, label }))} onChange={(nton) => setze({ ton: nton })} /> : null}
      </Group>
      {/* Jedes Extra hat einen Plan (13.11.): wieder eine Gruppe. Before "Vor dem Löten nachsehen": a switch stays where it was (LG7). */}
      {plan.schalter.length ? (
        <Group title="Extras">
          {plan.schalter.map(({ x, an, geht, unter }) => (
            <SwitchRow key={x.id} title={x.titel} subtitle={unter || undefined} tooltip={WOZU[x.id] ?? x.kurz} checked={an} disabled={!geht}
              onChange={(v) => setze({ extras: v ? [...plan.jetzt, x.id] : plan.jetzt.filter((e) => e !== x.id) })} />
          ))}
          {plan.nichtImPlan.length ? <Row icon="info-circle" title={`Nicht im Plan: ${plan.nichtImPlan.join(', ')}`} /> : null}
          {/* Works only under a condition (Lötplan thread 17.11.): said where it is chosen, not only in „Teile“. */}
          {plan.gewaehlt.filter((x) => x.hinweis).map((x) => <Row key={`h-${x.id}`} icon="info-circle" title={`${x.titel}: ${x.hinweis}`} />)}
        </Group>
      ) : null}
      {nOffen ? (
        <div id="lp-nachsehen">
          <Group title="Vor dem Löten nachsehen">
            {plan.offen.map((k, i) => <Row key={`k${i}`} icon="exclamation-triangle" iconTone="warning" title={k.text} subtitle={<><span>{k.teil}: {STUFE_TEXT[stufeVon(k.belege)]}</span><span class="lp-quelle" title={quelleVon(k.belege)}>{quelleKurz(k.belege)}</span></>} />)}
            {plan.fehlt.map((x) => <Row key={x.id} icon="exclamation-triangle" iconTone="warning" title={`${x.titel}: ${x.fehlt!.warum}`} subtitle={x.fehlt!.beweis} />)}
          </Group>
        </div>
      ) : null}
      {plan.gewaehlt.length ? (
        <Group title="Teile">
          {plan.gewaehlt.map((x) => (
            <ExpanderRow key={x.id} title={x.titel} subtitle={x.kurz}>
              {/* What it is good for, also without a mouse (LG6). */}
              {WOZU[x.id] ? <Row property title={WOZU[x.id]} /> : null}
              {x.frage ? (
                <ComboRow title="Beinchen am Schalter" value={String(pins ?? '')} options={[...(pins ? [] : [{ value: '', label: 'Auswählen' }]), ...x.frage.optionen.map((o) => ({ value: String(o.wert), label: o.titel }))]}
                  onChange={(v) => setze({ schalter: v ? (Number(v) as SchalterPins) : null })} />
              ) : null}
              {x.text.map((l) => <Row key={l} property title={l} />)}
              {x.teile.length ? <Row property title="Zu kaufen" subtitle={x.teile.join(', ')} /> : null}
              {x.firmware ? <Row property title="Firmware" subtitle={x.firmware} /> : null}
              {x.hinweis ? <Row icon="info-circle" title={x.hinweis} /> : null}
              {x.warnung ? <Row icon="exclamation-triangle" iconTone="warning" title={x.warnung} /> : null}
              {x.tabelle ? x.tabelle.zeilen.map(([a, b]) => <Row key={a} property title={a} subtitle={b} />) : null}
              {plan.einzeln[x.id] ? <Row title="Plan für dieses Extra" suffix={<Knopf onClick={() => zeigeEinzel(x)}>Plan zeigen</Knopf>} /> : null}
            </ExpanderRow>
          ))}
        </Group>
      ) : null}
      {plan.kabel.length ? (
        <Group title="Drähte">
          <ExpanderRow title={`Alle Drähte (${plan.kabel.length})`}>
            {plan.kabel.map((k, i) => {
              const st = stufeVon(k.belege);
              return <Row key={i} prefix={<Punkt farbe={k.farbe} />} title={k.text} subtitle={<><span>{k.teil} · {STUFE_TEXT[st]}</span><span class="lp-quelle" title={quelleVon(k.belege)}>{quelleKurz(k.belege)}</span></>}
                suffix={st !== 'geprueft' ? <Icon name="exclamation-triangle" class="text-warning-adw" label={STUFE_TEXT[st]} /> : undefined} />;
            })}
          </ExpanderRow>
        </Group>
      ) : null}
      {/* Quellen je Plan (Frank 13.11.): Forum-Beiträge als Link, mit Hinweis, was sie belegen. */}
      {plan.quellen.map((q) => (
        <Group key={q.teil} title={plan.quellen.length > 1 ? `Quellen: ${q.teil}` : 'Quellen'}>
          {q.belege.map((id) => <Row key={id} title={quelleKurz([id])} subtitle={`Beleg · ${STUFE_TEXT[stufeVon([id])]}`} />)}
          {q.liste.map((f) => <Row key={f.url} title={quellTitel(f.titel)} subtitle={[ART[f.art], f.hinweis].filter(Boolean).join(' · ') || undefined} extern onClick={() => void plat().openExternal(f.url).catch((e) => meldeFehler(`Der Link ließ sich nicht öffnen: ${fehlerText(e)}`))} />)}
        </Group>
      ))}
      {/* Fertig gelötet: weiter zum Test (wie 0.7.4). */}
      <Group>
        <Row icon="check2-circle" title="Box testen" chevron onClick={boxTesten} />
      </Group>
    </>
  );

  const vor = () => setSchritt(Math.min(n - 1, nr + 1));
  const zurueck = () => setSchritt(Math.max(0, nr - 1));
  const taste = (e: KeyboardEvent) => {
    if (!zeigtSchritte || e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement)?.closest('input,select,textarea')) return;
    // Zoomed in, the arrows move the picture, not the step (Audit L20).
    if ((e.currentTarget as HTMLElement).querySelector('.lp-plan .zoom-flaeche.gross')) return;
    if (e.key === 'ArrowLeft' && nr > 0) { e.preventDefault(); zurueck(); }
    else if (e.key === 'ArrowRight' && nr < n - 1) { e.preventDefault(); vor(); }
  };

  // Before the lists are there, the base plan can already show (Audit P6).
  const bereit = !!d || (!s && !lw.extras.some((k) => MIT_PLAN.includes(k)));
  // Whole plan: every extra the picture lacks; a step of the base plan: where the speaker hangs (its wires are left out).
  const bandFehlt = !s ? imBildFehlt : lsX && ohne && s.art !== 'einzel' ? [lsX] : [];
  const mitEinzel = bandFehlt.filter((x) => plan.einzeln[x.id]);
  const rechts = (
    <div class="split-content lp-bild" onKeyDown={taste}>
      {nOffen ? (
        <Banner knopf={<Knopf onClick={zeigeAuswahl}>Zeigen</Knopf>}>
          <span class="lp-band-lang">{stellenText(nOffen)}</span><span class="lp-band-kurz">{nOffen === 1 ? 'Eine Stelle nachsehen' : `${nOffen} Stellen nachsehen`}</span>
        </Banner>
      ) : null}
      {/* Ohne Netz sagt das Band „Keine Verbindung zum Internet“ einmal, die Bildfläche dann nur „Bild nicht geladen“ (Audit 2, Nr. 36). */}
      {d?.fehler ? <Banner knopf={<Knopf onClick={laden}>Neu laden</Knopf>}>{d.fehler === 'ohne Netz' ? 'Keine Verbindung zum Internet. Pläne mit Extras fehlen.' : `Pläne mit Extras nicht geladen: ${d.fehler}`}</Banner> : null}
      {/* Extras the picture lacks: said where the picture is, with their plan (Audit L1). */}
      {d && bandFehlt.length ? (
        <Banner knopf={mitEinzel.length === 1 ? <Knopf onClick={() => zeigeEinzel(mitEinzel[0])}>Plan zeigen</Knopf>
          : mitEinzel.length ? <Menu text="Plan zeigen" icon="chevron-down" label="Plan zeigen" art={undefined} items={mitEinzel.map((x) => ({ label: x.titel, onClick: () => zeigeEinzel(x) }))} /> : undefined}>
          {bandFehlt.map((x) => { const k = schrittVon(x); return k ? siehe(x, `Schritt ${k}`) : `Nicht im Bild: ${x.titel}.`; }).join(' · ')}
        </Banner>
      ) : null}
      {schrittOhneBild ? <Banner>{`Bild dieses Schritts nicht geladen. Zu sehen: der ganze Plan.`}</Banner> : null}
      {n ? (
        <div class="lp-kopf">
          <Umschalter label="Ansicht" wert={ganz ? 'ganz' : 'schritte'} optionen={[{ value: 'ganz', label: 'Ganzer Plan' }, { value: 'schritte', label: 'Schritt für Schritt' }]} onWahl={(v) => { setGanz(v === 'ganz'); setSchritt(0); }} />
          {zeigtSchritte ? (
            <div class="lp-schritt">
              <Knopf art="flat" circular icon="chevron-left" label="Schritt zurück" disabled={nr <= 0} onClick={zurueck} />
              <span class="heading" aria-live="polite">{titelSchritt}</span>
              <Knopf art="flat" circular icon="chevron-right" label="Nächster Schritt" disabled={nr >= n - 1} onClick={vor} />
            </div>
          ) : null}
        </div>
      ) : null}
      {s?.art === 'text' || (s?.art === 'schicht' && s.zeilen) ? <Kasten kopf={s.kopf ?? ''} zeilen={s.zeilen ?? []} achtung={s.achtung} /> : null}
      {s?.art === 'einzel' ? <Kasten kopf={s.x.kurz} zeilen={s.zeilen} /> : null}
      <div class="lp-plan" data-bild={lage ? `${plan.vektor}#${lage.k}${lage.grund ? `:${lage.grund}` : ''}` : sx ? (sx.name ? `extras/${sx.name}` : plan.datei) : plan.datei}>
        {!bereit ? <div class="d-flex h-100 align-items-center justify-content-center"><Spinner /></div>
          : lage && !schrittOhneBild ? (schicht.src ? <ZoomBild blatt behalten netzGesagt={d?.fehler === 'ohne Netz'} src={schicht.src} alt={`Lötplan ${platinenName}, ${titelSchritt}`} /> : <div class="d-flex h-100 align-items-center justify-content-center"><Spinner /></div>)
          : <ZoomBild blatt behalten netzGesagt={d?.fehler === 'ohne Netz'} src={pngUrl} vektor={vektorUrl} ohne={ohne} alt={`Lötplan ${platinenName}${titelSchritt ? `, ${titelSchritt}` : ''}`} />}
      </div>
    </div>
  );

  const offen = eingeklappt && auswahlOffen;
  return (
    <Page titel="Lötplan" ohneScroll end={
      <>
        {eingeklappt ? <Knopf art="flat" icon="layout-sidebar" label="Auswahl zeigen" aria-pressed={auswahlOffen} onClick={() => setAuswahlOffen(!auswahlOffen)} /> : null}
        <Menu icon="three-dots-vertical" label="Mehr" items={auftrag.items(bereit)} />
      </>
    }>
      <div class={`split side-start lp-split${eingeklappt ? ' collapsed' : ''}${eng ? ' full-sidebar' : ''}`}>
        {offen ? <><div class="split-dim" onClick={() => setAuswahlOffen(false)} /><AuswahlSchliesser zu={() => setAuswahlOffen(false)} /></> : null}
        {!eingeklappt || offen ? (
          <aside class="split-sidebar lp-links" aria-label="Auswahl">
            {eingeklappt ? <HeaderBar flat title="Auswahl" end={<Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => setAuswahlOffen(false)} />} /> : null}
            <div class="scroller"><div class="lp-links-innen">{auswahl}</div></div>
          </aside>
        ) : null}
        <div class="d-contents" inert={offen || undefined}>{rechts}</div>
      </div>
    </Page>
  );
}

/** The title of a forum post in plain words: "Kopfhörerbuchsenplatine (#147)" -> "…, Beitrag 147", typographic quotes (T7). */
function quellTitel(t: string): string {
  return t.replace(/\s*\(#(\d+)\)$/, ', Beitrag $1').replace(/"([^"]*)"/g, '„$1“');
}

/**
 * Öffnet den Lötplan. `arg` (Fotos, Prüfskript, Links): „Box|Extras|Schritt“, z. B. „classic“, „aioplus-5|ring|2“ oder ein
 * Schlüssel der Gesamtpläne wie „classic-3-platine|drehgeber+ring“ und „frei-5-keine-every|akku“. Box ist die Platine
 * (frei-nano, frei-every, classic, aio, aioplus), dahinter Tasten und Ton (keine, platine, buchse).
 */
export function loetplanSeite(arg?: string) {
  const start: Start = { wieder: !arg };
  if (arg) {
    const [pt, ex, sch] = arg.split('|');
    const t = pt.split('-');
    let pp: string, tt: string | undefined, kh: string | undefined;
    if (t[0] === 'frei' && (t[1] === 'nano' || t[1] === 'every')) [pp, tt, kh] = [`frei-${t[1]}`, t[2], t[3]];
    else if (t[0] === 'frei') [pp, tt, kh] = [`frei-${t[3] ?? 'nano'}`, t[1], t[2]];
    else [pp, tt, kh] = t;
    if (PLATINEN.some((x) => x[0] === pp)) start.p = pp as PlatineId;
    if (tt === '3' || tt === '5') start.t = tt;
    if (ex !== undefined) start.extras = ALLE_EXTRAS.filter((k) => ex.split('+').includes(k));
    if (sch) start.schritt = Number(sch) || undefined;
    const lw = loetplanWahl.peek(), p = start.p ?? platineVon(lw);
    const ton = kh === 'keine' || kh === 'platine' || kh === 'buchse' ? TON_VON[kh] : TON_VON[lw.kh] ?? 'Kopfhoererplatine';
    waehle({ ...wahlVon(p, start.t ?? (lw.tasten === 5 ? '5' : '3'), ton, start.extras ?? lw.extras, lw.schalter), kh: istAio(p) && !kh ? lw.kh : KH[ton] });
  }
  push('Lötplan', () => <LoetplanSeite start={start} />, 'loetplan');
}

fotoModus('loetplan', (a) => { bastler(); loetplanSeite(a || undefined); });
