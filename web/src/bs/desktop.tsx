// Was nur die Desktop-App braucht (Tauri-Fenster unter Windows und macOS): die Frage beim Schließen, die Wahl unter
// mehreren Laufwerken, der Hinweis auf eine zweite SD-Karte, und was ein Browserfenster sonst von selbst täte
// (Rechtsklickmenü mit „Neu laden“, Strg+P, Links). starteDesktop() ruft src/desk/main.tsx.
import { computed, effect } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { formatBytes } from '../../../src/app/format';
import { card, isBuiltInDrive, looksLikeCard, openVolume, startingUp, volumes } from '../../../src/app/state';
import { CLOSE_RISKS, writeGuard } from '../../../src/app/writeguard';
import type { Platform, Volume } from '../../../src/platform/types';
import { arbeitskopieStarten } from './arbeitskopie';
import { dialog, dialoge, fachFragtErst, meldung, neuLaden, offenesFach, seiten } from './fenster';
import { fotoModus } from './foto';
import { Callout, Dialog, Group, Knopf, Row } from './ui';
import { selbstAktualisieren } from './update';

// ---------- Laufwerke ----------

/** Wofür ein Laufwerk taugt, in einem Wort (wie auf der Startseite). */
export const laufwerkText = (v: Volume): string | undefined =>
  isBuiltInDrive(v) ? 'fest eingebaut' : !looksLikeCard(v) ? 'wohl keine SD-Karte' : v.info.totalBytes ? formatBytes(v.info.totalBytes) : undefined;

/** Welche SD-Karte? Die gefundenen Laufwerke, oder ein Ordner über den Dialog des Systems. */
export function laufwerkWaehlen(): Promise<Volume | 'ordner' | undefined> {
  return dialog<Volume | 'ordner'>((zu) => <LaufwerkDialog zu={zu} />);
}
function LaufwerkDialog({ zu }: { zu: (w?: Volume | 'ordner') => void }) {
  const offen = card.value?.volume.id;
  const liste = volumes.value;
  return (
    <Dialog titel="SD-Karte wählen" zu={() => zu()} groesse="sm" footer={<><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf onClick={() => zu('ordner')}>Ordner auswählen …</Knopf></>}>
      <Group>
        {liste.map((v) => (
          <Row key={v.id} icon={isBuiltInDrive(v) ? 'device-hdd' : 'sd-card'} title={v.label}
            subtitle={[v.id === offen ? 'jetzt offen' : '', v.root.path ?? '', laufwerkText(v) ?? ''].filter(Boolean).join(' · ')}
            chevron disabled={v.id === offen} onClick={() => zu(v)} />
        ))}
        {liste.length ? null : <Row title="Keine SD-Karte gefunden" />}
      </Group>
    </Dialog>
  );
}

/** Eine weitere SD-Karte eingesteckt, während eine offen ist: eine Meldung mit „Öffnen“. Die erste öffnet state.ts selbst. */
function neueLaufwerke(): () => void {
  let bekannt: Set<string> | null = null;
  return effect(() => {
    const liste = volumes.value;
    if (startingUp.value) return;
    const neu = bekannt ? liste.filter((v) => !bekannt!.has(v.id)) : [];
    bekannt = new Set(liste.map((v) => v.id));
    for (const v of neu) {
      // Einen selbst gewählten Ordner öffnet gleich darauf openVolume(): dann ist nichts zu sagen.
      setTimeout(() => {
        const c = card.peek();
        if (!c || c.volume.id === v.id || isBuiltInDrive(v) || !looksLikeCard(v)) return;
        if (dialoge.peek().length || seiten.peek().length || !volumes.peek().some((x) => x.id === v.id)) return;
        const auf = () => { if (fachFragtErst(auf)) return; if (volumes.peek().some((x) => x.id === v.id)) void openVolume(v); };
        meldung(`Weitere SD-Karte eingesteckt: ${v.label}`, { label: 'Öffnen', tun: auf }, 12, 'laufwerk');
      }, 600);
    }
  });
}

// ---------- Fenster schließen ----------

/** Beim Schließen läuft noch etwas (writeguard.ts): was dann fehlt, und die Wahl. */
function SchliessenFrage({ zu }: { zu: () => void }) {
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState(false);
  const laeuft = writeGuard.running.value;
  const fertig = !laeuft.length;
  useEffect(() => () => writeGuard.keepOpen(), []);
  const schliessen = async () => {
    setBusy(true); setFehler(false);
    try { await writeGuard.closeAnyway(); } catch { setFehler(true); } finally { setBusy(false); }
  };
  return (
    <Dialog titel={fertig ? 'Alles fertig' : 'Noch nicht fertig'} groesse="sm" zu={zu}
      footer={<><Knopf art={fertig ? 'default' : 'suggested'} onClick={zu}>Offen lassen</Knopf><Knopf art={fertig ? 'suggested' : 'destructive'} busy={busy} onClick={() => void schliessen()}>{fertig ? 'Dudelino schließen' : 'Trotzdem schließen'}</Knopf></>}>
      {fertig ? <p class="mb-0">Schließen ist jetzt möglich, es fehlt nichts.</p> : laeuft.map((k) => <p key={k}>{CLOSE_RISKS[k]}</p>)}
      {fehler ? <Callout tone="danger">Das Fenster ließ sich nicht schließen.</Callout> : null}
    </Dialog>
  );
}

function schliessenFragen(p: Platform): () => void {
  let offen = false;
  const weg = effect(() => {
    if (!writeGuard.asking.value || offen) return;
    offen = true;
    void dialog((zu) => <SchliessenFrage zu={() => zu()} />).then(() => { offen = false; writeGuard.keepOpen(); });
  });
  // Vorbei am Fenster (Dock, Abmelden, Herunterfahren): solange etwas läuft, bleibt das Programm und fragt genauso.
  const haelt = computed(() => writeGuard.running.value.length > 0);
  const halten = effect(() => p.holdQuit?.(haelt.value));
  // Ein offener Ordner: ein halb getippter Name wird noch gespeichert, nach einer neuen Reihenfolge wird gefragt (im
  // Browser macht das beforeunload). Läuft gerade etwas, fragt schon der Dialog oben.
  let fragt = false;
  const fach = effect(() => {
    if (offenesFach.value === null || !p.holdWindowOpen || !p.closeWindow) return;
    return p.holdWindowOpen(() => {
      if (writeGuard.running.peek().length || fragt) return;
      fragt = true;
      setTimeout(() => (fragt = false), 1000);
      neuLaden(() => {
        // Das Speichern läuft über den Wächter: zu, sobald er frei ist.
        const t0 = Date.now();
        const warte = () => { if (writeGuard.running.peek().length && Date.now() - t0 < 30_000) setTimeout(warte, 100); else void p.closeWindow!().catch(() => undefined); };
        warte();
      });
    });
  });
  return () => { weg(); halten(); fach(); };
}

// ---------- Was sonst der Browser täte ----------

/** Textfelder behalten ihr Rechtsklickmenü (Einfügen), ebenso markierter Text (Kopieren). */
const mitMenue = (e: Event) =>
  !!(e.target as Element | null)?.closest?.('input:not([type=checkbox], [type=radio], [type=range]), textarea, [contenteditable=true]') || !!getSelection()?.toString();
/** Kürzel des Browsers, die hier nichts zu suchen haben: neu laden, suchen, drucken, Quelltext, Downloads. */
const istBrowserTaste = (e: KeyboardEvent) => {
  if (['F3', 'F5', 'F7'].includes(e.key) || e.key === 'BrowserRefresh') return true;
  // Am Mac nur, was die App selbst belegt oder WebKit täte: der Rest gehört der Menüleiste (⌘H blendet aus).
  return !e.altKey && ((e.ctrlKey && 'rpfgujhos'.includes(e.key.toLowerCase())) || (e.metaKey && 'rpfgos'.includes(e.key.toLowerCase())));
};
function wieEinProgramm(p: Platform): () => void {
  const menue = (e: MouseEvent) => { if (!e.defaultPrevented && !mitMenue(e)) e.preventDefault(); };
  // Erst nach den Kürzeln der App (app.tsx), sonst hielte sie die Taste für erledigt: vor jedem Druck ans Ende gestellt.
  const taste = (e: KeyboardEvent) => { if (istBrowserTaste(e)) e.preventDefault(); };
  const zuletzt = () => { window.removeEventListener('keydown', taste); window.addEventListener('keydown', taste); };
  // Links nach draußen öffnet der Browser des Computers, nie dieses Fenster.
  const link = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
    if (!/^(https?|mailto):/i.test(a.getAttribute('href') ?? '')) { if (e.type === 'auxclick') e.preventDefault(); return; }
    const schon = e.defaultPrevented;
    e.preventDefault();
    if (!schon) void p.openExternal?.(a.href).catch(() => meldung('Der Browser ließ sich nicht öffnen.'));
  };
  window.addEventListener('contextmenu', menue);
  window.addEventListener('keydown', zuletzt, true);
  window.addEventListener('click', link);
  window.addEventListener('auxclick', link);
  return () => { window.removeEventListener('contextmenu', menue); window.removeEventListener('keydown', zuletzt, true); window.removeEventListener('keydown', taste); window.removeEventListener('click', link); window.removeEventListener('auxclick', link); };
}

/** Einmal beim Start (src/desk/main.tsx), nach boot(). */
export function starteDesktop(p: Platform): () => void {
  const weg = [neueLaufwerke(), schliessenFragen(p), wieEinProgramm(p), arbeitskopieStarten(p), selbstAktualisieren()];
  return () => { for (const w of weg) w(); };
}

fotoModus('laufwerke', () => void laufwerkWaehlen());
