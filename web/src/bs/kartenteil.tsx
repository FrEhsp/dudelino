// Fach und „Titel hinzufügen“ gehen nur mit SD-Karte. Sie laden erst, wenn eine eingesteckt ist (schon während sie
// gelesen wird), nicht mit dem Start: am Handy und ohne SD-Karte braucht sie niemand (messung-web.md, M5). Im Beispiel
// erst danach: die Box steht zuerst da. Paket, Prüfen, Aufbauen und Kopieren sind eigene Stücke, jedes lädt für sich. Was beim Start schon da sein muss (Regal, Kopfleiste, Kürzel), nimmt sie über diese Datei: ist
// der Teil da, geht alles sofort, sonst lädt er zuerst.
import { effect, signal } from '@preact/signals';
import type { ComponentProps } from 'preact';
import { useEffect } from 'preact/hooks';
import { card } from '../app/state';
import type { ShelfItem } from '../core/tonuino/catalog';
import { fachZu, ladeTeil, nachladen, zeigeFach } from './fenster';
import { fotoLader } from './foto';
import { HeaderBar, Knopf, Spinner, StatusPage } from './ui';

type Teil = typeof import('./kartenteilinhalt');
const da = signal<Teil | null>(null);
const gescheitert = signal(false);
let laeuft: Promise<Teil> | null = null;
const holen = (): Promise<Teil> => (laeuft ??= ladeTeil(() => import('./kartenteilinhalt')).then(
  (m) => { gescheitert.value = false; return (da.value = m); },
  (e) => { laeuft = null; gescheitert.value = true; throw e; },
));
fotoLader(holen);

/** Mit dem Teil etwas tun: gleich, wenn er da ist, sonst nach dem Laden (mit Meldung, wenn es nicht geht). */
function mit<R>(f: (m: Teil) => R | Promise<R>): R | Promise<R | undefined> {
  const m = da.peek();
  return m ? f(m) : nachladen(holen).then(async (x) => (x ? await f(x) : undefined));
}

/** Nach `ms`, und wenn der Browser dann nichts zu tun hat. */
const ruhe = (f: () => void, ms = 0) => void setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(f, { timeout: 5000 }); else setTimeout(f, 1500); }, ms);

/** Nach dem Laden, wenn der Browser nichts zu tun hat: was als Nächstes aufgeht, damit das erste Öffnen nicht ruckelt. */
function vorladen() {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const teile = [() => import('./sticker'), () => import('./karte'), () => import('./gesundheit')];
  const naechster = () => { const t = teile.shift(); if (t) ruhe(() => void t().catch(() => undefined).then(naechster)); };
  setTimeout(naechster, 1500);
}
if (typeof window !== 'undefined') {
  let vorgemerkt = false;
  const los = () => void holen().then(() => { stopp(); vorladen(); }, () => undefined);
  const stopp = effect(() => {
    if (!card.value || laeuft || vorgemerkt) return;
    if (card.value.volume.example) { vorgemerkt = true; ruhe(los, 1500); } else los();
  });
}

// ---------- Was die Startdateien daraus nehmen ----------
export const hinzufuegen = (nr?: number) => void mit((m) => m.hinzufuegen(nr));
export const dateienHinzufuegen = () => void mit((m) => m.dateienHinzufuegen());
export const paket = (...a: Parameters<typeof import('./paket')['paket']>) => void nachladen(() => import('./paket')).then((m) => m?.paket(...a));
export const paketWartet = () => void nachladen(() => import('./paket')).then((m) => m?.paketWartet());
export const gesundheit = (...a: Parameters<typeof import('./gesundheit')['gesundheit']>) => void nachladen(() => import('./gesundheit')).then((m) => m?.gesundheit(...a));
export const listenAnpassen = async (nummern: readonly number[]) => (await nachladen(() => import('./gesundheit')))?.listenAnpassen(nummern) ?? false;
export const karteAufbauen = (...a: Parameters<typeof import('./aufbauen')['karteAufbauen']>) => void nachladen(() => import('./aufbauen')).then((m) => m?.karteAufbauen(...a));
/** „Cover ändern …“ eines Ordners, gesucht wird nach seinem Namen. */
export const coverAendern = ({ number, title, entry: e }: ShelfItem) => void mit((m) => m.coverDialog(number, m.buildFolderQuery({ title: e?.title ?? title, artist: e?.artist, series: e?.series, episode: e?.episode }) || (e?.title?.trim() ? e.title : '')));
/** Die Ordner ohne Cover (coverlessOnCard); undefined, wenn der Teil nicht zu laden war. */
export const ohneCover = async (nur?: readonly number[]) => mit((m) => m.coverlessOnCard(nur));
export const reihePacken = (...a: Parameters<Teil['reihePacken']>) => void mit((m) => m.reihePacken(...a));
export const infosNeuSuchen = (nr: number) => void mit((m) => { if (m.darfAendern()) void m.infosNeuSuchen(nr); });
export const ordnerBenennen = async (nummern: readonly number[]) => void (await mit((m) => m.ordnerBenennen(nummern)));
export const ordnerLoeschen = async (...a: Parameters<Teil['ordnerLoeschen']>): Promise<boolean> => (await mit((m) => m.ordnerLoeschen(...a))) ?? false;
export const ordnerLoeschenMehrere = async (...a: Parameters<Teil['ordnerLoeschenMehrere']>): Promise<boolean> => (await mit((m) => m.ordnerLoeschenMehrere(...a))) ?? false;

/** Ob es etwas zum Zurückholen gibt; ohne den Teil wurde noch nichts gelöscht, die alte Liste kommt mit ihm. */
export const gibtGeloeschtes = () => da.value?.gibtGeloeschtes() ?? false;
export const zurueckholenDialog = () => void mit((m) => m.zurueckholenDialog());

/** Hält an, was gerade von der SD-Karte spielt; ohne den Teil spielt nichts. */
export const stoppe = () => da.peek()?.stoppe();

/** Doppelklick auf einen Ordner in „Meine Box“: das Fach spielt ihn ab dem ersten Titel, dann Titel für Titel (Frank 14.11., GTK 0.4.26). */
export const abStartSpielen = signal<number | null>(null);
/** Diesen Titel im offenen Ordner markieren und ins Bild rollen („Doppelte Titel“ in „Gründlich prüfen“). */
export const titelAuf = signal<{ nr: number; file: string } | null>(null);
/** Schmal sind Name, Interpret und Art zugeklappt („Angaben“): „Umbenennen“ öffnet sie für diesen Ordner. */
export const angabenAuf = signal<number | null>(null);
/** Ohne den Teil war noch kein Fach offen: nichts Ungespeichertes, also ohne Frage. */
export const fachWechseln = (nr: number, dann?: () => void) => { const m = da.peek(); if (m) m.fachWechseln(nr, dann); else { zeigeFach(nr); if (dann) setTimeout(dann, 0); } };
export const fachSchliessen = (dann?: () => void) => { const m = da.peek(); if (m) m.fachSchliessen(dann); else { fachZu(); dann?.(); } };
/** „Titel hinzufügen“, wie es steht (null: noch nie gebraucht). */
export const hinzuStand = () => da.peek()?.session.peek() ?? null;

export function FachSeite(p: ComponentProps<Teil['FachSeite']>) {
  const m = da.value;
  useEffect(() => { if (!m) void holen().catch(() => undefined); }, []);
  if (m) return <m.FachSeite {...p} />;
  return (
    <>
      <HeaderBar flat end={<Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => fachSchliessen()} />} />
      {gescheitert.value
        ? <StatusPage compact icon="wifi-off" title={navigator.onLine === false ? 'Keine Verbindung zum Internet' : 'Ein Teil der App ließ sich nicht laden'}><Knopf pill onClick={() => void holen().catch(() => undefined)}>Noch einmal versuchen</Knopf></StatusPage>
        : <StatusPage compact title=""><Spinner gross /></StatusPage>}
    </>
  );
}
type Kopieren = typeof import('./kopieren');
const kopierenTeil = signal<Kopieren | null>(null);
export function FixKnopf(p: ComponentProps<Kopieren['FixKnopf']>) {
  const m = kopierenTeil.value;
  useEffect(() => { if (!m) void ladeTeil(() => import('./kopieren')).then((x) => { kopierenTeil.value = x; }, () => undefined); }, []);
  return m ? <m.FixKnopf {...p} /> : null;
}
export const zeileMitFix = (zeile: string) => kopierenTeil.value?.zeileMitFix(zeile) ?? zeile;

// ---------- Dateien aufs Fenster ziehen ----------
export const ziehtDrueber = () => da.value?.ziehtDrueber.value ?? false;
/** Wie fensterDrop() in hinzufuegen.tsx; bis der Teil da ist, öffnet nur der Browser die Dateien nicht selbst. */
export function fensterDrop(): () => void {
  let ab: (() => void) | undefined;
  const halt = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  };
  const weg = () => { window.removeEventListener('dragover', halt); window.removeEventListener('drop', halt); };
  window.addEventListener('dragover', halt);
  window.addEventListener('drop', halt);
  const stopp = effect(() => { const m = da.value; if (!m || ab) return; weg(); ab = m.fensterDrop(); });
  return () => { stopp(); weg(); ab?.(); };
}
