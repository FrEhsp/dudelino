// „Computer findet die Box am USB-Kabel nicht“ (wie usbhilfe.ts der Linux-App): was der
// Computer gerade sieht, und die üblichen Gründe, die einfachen zuerst. Im Browser sieht die App eine Box erst,
// wenn man sie einmal im Auswahlfenster des Browsers wählt.
import { useState } from 'preact/hooks';
import { plat } from '../../../src/app/state';
import { needsChooser, noChooserHint, portDetail, rankPorts } from '../../../src/features/workshop/ports';
import { usbHelp, type HelpSection } from '../../../src/features/workshop/usbhelp';
import { fehlerText, push, schmal, meldeFehler, linkOeffnen } from './fenster';
import { fotoModus } from './foto';
import './karte.css';
import { Callout, ExpanderRow, Group, Knopf, Page, Row, SchrittNr, Spinner } from './ui';
import { useAnschluesse } from './leser';
import { kopiereText } from './zwischenablage';

export const USB_HELP_TITLE = 'Computer findet die Box am USB-Kabel nicht';
const SYSTEM = { linux: 'Linux', windows: 'Windows', macos: 'macOS', other: 'dieses System' } as const;

/** Ein Befehl fürs Terminal, mit Kopieren-Knopf. */
function Befehl({ cmd }: { cmd: string }) {
  const [ok, setOk] = useState(false);
  const kopieren = () => kopiereText(cmd).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }, (e) => meldeFehler(`Kopieren ging nicht: ${fehlerText(e)}`));
  return <Row title={<code class="text-break">{cmd}</code>} suffix={<Knopf art="flat" icon={ok ? 'check-lg' : 'copy'} label="Kopieren" onClick={kopieren} />} />;
}

function Abschnitt({ s }: { s: HelpSection }) {
  const a = s.action;
  return (
    <Group title={s.title} desc={s.intro} ohneListe>
      <div class="list-group boxed">
        {s.steps.map((st, i) => st.command ? (
          <ExpanderRow key={i} prefix={<SchrittNr n={i + 1} />} title={st.text} subtitle="Befehl fürs Terminal"><Befehl cmd={st.command} /></ExpanderRow>
        ) : <Row key={i} prefix={<SchrittNr n={i + 1} />} title={st.text} />)}
      </div>
      {a?.kind === 'link' ? <div class="mt-3"><Knopf pill icon="box-arrow-up-right" onClick={() => linkOeffnen(a.url)}>{a.label}</Knopf></div> : null}
    </Group>
  );
}

function WasErSieht() {
  const p = plat();
  const web = needsChooser(p.serial);
  const { ports, neu, geladen } = useAnschluesse(true);
  const ranked = rankPorts(ports);
  const [fragt, setFragt] = useState(false);
  const [gesperrt, setGesperrt] = useState(false);
  const waehlen = async (alle: boolean) => {
    if (!p.serial.request) return;
    setFragt(true); setGesperrt(false);
    const start = Date.now();
    try {
      const info = await p.serial.request(alle ? [] : undefined);
      if (info) { try { localStorage.setItem('tonuino-studio:serial-picked', '1'); } catch { /* egal */ } await neu(); }
      else setGesperrt(noChooserHint(Date.now() - start, p.serial.mayAskForAddon));
    } catch (e) { meldeFehler(`Auswahl nicht möglich: ${fehlerText(e)}`); }
    setFragt(false);
  };
  return (
    <Group title="Was der Computer gerade sieht" ohneListe
      suffix={web ? null : <Knopf art="flat" icon="arrow-clockwise" label="Noch einmal prüfen" onClick={() => void neu()} />}>
      <div class="list-group boxed">
        {!geladen ? <Row prefix={<Spinner />} title="Anschlüsse werden gesucht …" /> : null}
        {geladen && !ranked.length ? <Row icon="usb-plug" title={web ? 'Noch keine Box freigegeben' : 'Kein USB-Gerät zu sehen'} subtitle={web ? 'Erst nach der Wahl im Auswahlfenster des Browsers zu sehen.' : 'Box einstecken. Fehlt sie nach ein paar Sekunden noch, helfen die Punkte unten.'} /> : null}
        {ranked.map((r) => <Row key={r.port.id} icon="usb-symbol" title={r.port.label} subtitle={portDetail(r.port) || undefined} suffix={r.fits ? <span class="badge text-bg-success">wohl die Box</span> : undefined} />)}
      </div>
      {web ? (
        <div class="d-flex flex-wrap gap-2 mt-3">
          <Knopf art="suggested" pill icon="usb-symbol" busy={fragt} onClick={() => void waehlen(false)}>{ranked.length ? 'Andere Box verbinden …' : 'Box verbinden …'}</Knopf>
          <Knopf art="flat" disabled={fragt} onClick={() => void waehlen(true)}>Alle USB-Geräte zeigen</Knopf>
        </div>
      ) : null}
      {gesperrt ? <div class="mt-3"><Callout tone="warning">Kein Auswahlfenster: Zugriff für diese Seite vielleicht gesperrt. Schloss links in der Adressleiste anklicken, Sperre bei den Berechtigungen entfernen, Seite neu laden.</Callout></div> : null}
    </Group>
  );
}

function UsbHilfeSeite() {
  const p = plat();
  const help = usbHelp({ os: p.os, kind: p.kind, serialSupported: p.capabilities.serial, canSetupAccess: false, mayAskForAddon: p.serial.mayAskForAddon, phone: !!p.mobile });
  const einfach = help.sections.filter((s) => !s.terminal);
  const terminal = help.sections.filter((s) => s.terminal);
  return (
    <Page titel={schmal.value ? 'Box nicht gefunden' : USB_HELP_TITLE}><div class="bs-karte">
      <p class="dim-label mb-4">Häufige Gründe, die einfachsten zuerst. Für {SYSTEM[p.os] ?? 'dieses System'}.</p>
      {p.capabilities.serial ? <WasErSieht /> : null}
      {einfach.map((s) => <Abschnitt key={s.id} s={s} />)}
      {terminal.length ? (
        <Group title="Hilft das alles nicht?" desc="Mehr für Linux, mit Befehlen im Terminal." ohneListe>
          <div class="list-group boxed">
            <ExpanderRow title="Mehr zeigen" icon="terminal">
              <div class="list-group-item">{terminal.map((s) => <Abschnitt key={s.id} s={s} />)}</div>
            </ExpanderRow>
          </div>
        </Group>
      ) : null}
      {help.later.length ? (
        <Group title="Erst wichtig in Chrome, Edge oder Firefox ab 151" ohneListe>
          <div class="list-group boxed">
            <ExpanderRow title="Mehr zeigen" icon="browser-chrome">
              <div class="list-group-item">{help.later.map((s) => <Abschnitt key={s.id} s={s} />)}</div>
            </ExpanderRow>
          </div>
        </Group>
      ) : null}
    </div></Page>
  );
}

export function usbHilfe() {
  push(USB_HELP_TITLE, () => <UsbHilfeSeite />);
}

fotoModus('usb', () => usbHilfe());
