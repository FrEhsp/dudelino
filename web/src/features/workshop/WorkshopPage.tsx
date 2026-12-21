/**
 * Werkstatt: tools for the box itself. #/werkstatt shows the overview,
 * #/werkstatt/<tool> one tool.
 */
import '../../ui/styles/workshop.css';
import { plat } from '../../app/state';
import { BoxSettingsTool } from './BoxSettingsTool';
import { BoxTestTool } from './BoxTestTool';
import { starteBoxWaechter } from './boxwatch';
import { flashSession } from './flashsession';
import { FirmwareTool } from './FirmwareTool';
import { LogbookTool } from './LogbookTool';
import { KeyStickerTool } from './KeyStickerTool';
import { LoetplanTool } from './LoetplanTool';
import { ManualTool } from '../manual/ManualTool';
import { PackageTool } from './PackageTool';
import { PartsTestTool } from './PartsTestTool';
import { ReaderTestTool } from './ReaderTestTool';
import { SoundsTool } from './SoundsTool';
import { UsbHelpTool } from './UsbHelpTool';
import { percent } from './wizard';
import { routeToHash } from '../../app/router';
import type { Icon } from '../../ui/icons';
import { ArcadeCap, CapChip, CapHaken, CapHeft, CapKabel, CapPaket, CapRegler, CapRundsticker, CapZettel } from '../../ui/icons/caps';

export function WorkshopPage({ tool }: { tool?: string }) {
  // Collects what the connected box reports, for the banner at the top of the tools.
  starteBoxWaechter();
  switch (tool) {
    case 'testen':
      return <BoxTestTool />;
    case 'firmware':
      return <FirmwareTool />;
    case 'einstellen':
      return <BoxSettingsTool />;
    case 'logbuch':
      return <LogbookTool />;
    case 'kartenleser':
      return <ReaderTestTool />;
    case 'tasten':
      return <PartsTestTool />;
    case 'loetplan':
      return <LoetplanTool />;
    case 'ansagen':
      return <SoundsTool />;
    case 'usb':
      return <UsbHelpTool />;
    case 'paket':
      return <PackageTool />;
    case 'bedienkarte':
      return <ManualTool />;
    case 'tastensticker':
      return <KeyStickerTool />;
    default:
      return <Overview />;
  }
}

interface Note {
  text: string;
  /** calm: worth knowing, nothing broken here (the announcements, which „Meine Box“ flags in red). */
  tone: 'warn' | 'busy' | 'ok' | 'calm';
}

/**
 * The overview (0.7, 07-entwuerfe 09-werkstatt): only what those who build
 * or change their box need, in two groups. Meine Box, Musik, Sticker and the
 * cards are tasks in front; Entdecken, Aufnehmen, Einstellungen and Hilfe
 * are under „Mehr“. Each tool keeps its note („Läuft gerade, 40 %“,
 * „Nur am Computer“).
 */
function Overview() {
  const p = plat();
  const serialOk = p.capabilities.serial;
  const run = flashSession.run.value;

  // The Android app without USB to the box: the tools show all the same, the ones for the cable say where they work (audit 0.4 #28).
  const phoneOnly = !serialOk && !!p.mobile;
  let firmwareNote: Note | undefined;
  if (run.phase === 'running') firmwareNote = { text: `Läuft gerade, ${percent(run.status)} %`, tone: 'busy' };
  else if (run.phase === 'failed' && run.problem.code !== 'aborted') firmwareNote = { text: 'Hat nicht geklappt. Hier steht, was du tun kannst.', tone: 'warn' };
  else if (phoneOnly) firmwareNote = { text: 'Über USB nur am Computer, über WLAN auch hier', tone: 'warn' };
  else if (!serialOk) firmwareNote = { text: 'Per USB nur in Chrome, Edge, Firefox ab 151 oder der Desktop-App', tone: 'warn' };

  // No "connected" here: leaving the box tools for this page ends the connection (keepsLogConnection).
  const logNote: Note | undefined = serialOk ? undefined : { text: phoneOnly ? 'Live nur am Computer, Dateien auch hier' : 'Live nicht in diesem Browser, Dateien schon', tone: 'warn' };
  const readerNote: Note | undefined = serialOk ? undefined : { text: phoneOnly ? 'Nur am Computer' : 'Nicht in diesem Browser', tone: 'warn' };

  return (
    <div class="page ws-page ws-overview">
      <p class="krumen">
        <a class="link-button" href={routeToHash({ page: 'more' })}>
          Mehr
        </a>{' '}
        › Für Bastler
      </p>
      <h1 class="ws-titel">Für Bastler</h1>
      <div class="ws-gruppen zwei">
        <section class="ws-gruppe" aria-labelledby="ws-bauen">
          <h2 id="ws-bauen">Box bauen und prüfen</h2>
          <ul class="ws-liste">
            <Row href="#/werkstatt/loetplan" icon={CapKabel} title="Lötplan für deine Platine" text="Welches Kabel wohin, zum Danebenlegen oder Ausdrucken." />
            <Row href="#/werkstatt/firmware" icon={CapChip} title="Update für die Box (Firmware)" text="Neue Firmware auf die Box, über USB oder WLAN." note={firmwareNote} />
            <Row href="#/werkstatt/testen" icon={CapHaken} title="Box testen (Tasten, Leser, Lautsprecher)" text="Tasten, Kartenleser, Ton und Wackelkontakt." note={readerNote} />
            <Row href="#/werkstatt/logbuch" icon={CapHeft} title="Logbuch der Box lesen" text="Was die Box beim Start meldet, Zeile für Zeile erklärt." note={logNote} />
          </ul>
        </section>
        <section class="ws-gruppe" aria-labelledby="ws-einstellen">
          <h2 id="ws-einstellen">Box anpassen</h2>
          <ul class="ws-liste">
            <Row href="#/werkstatt/einstellen" icon={CapRegler} title="Box einstellen" text="Lautstärke begrenzen, Standby-Timer und Sperren." />
            <Row href="#/werkstatt/bedienkarte" icon={CapZettel} title="Tastenzettel drucken" text="Was die Tasten machen, zum Ausdrucken." />
            <Row href="#/werkstatt/tastensticker" icon={CapRundsticker} title="Tasten-Sticker" text="Runde Sticker für die Knöpfe der Box." />
            {p.cardSnapshot ? <Row href="#/werkstatt/paket" icon={CapPaket} title="Paket auf die Karte bringen" text="Ein Paket entpacken und die Karte damit vergleichen." /> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Row({ href, icon, title, text, note }: { href: string; icon: Icon; title: string; text: string; note?: Note }) {
  return (
    <li>
      <a class="ws-zeile mit-symbol" href={href}>
        <ArcadeCap icon={icon} color="weiss" size={36} />
        <span class="ws-zeile-inhalt">
          <b class="ws-zeile-titel">{title}</b>
          <span class="ws-zeile-text">{text}</span>
          {note ? <span class={`ws-tool-note ${note.tone === 'warn' ? '' : note.tone}`}>{note.text}</span> : null}
        </span>
      </a>
    </li>
  );
}

