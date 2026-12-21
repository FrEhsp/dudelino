import { ChevronDown, CircleHelp, ShieldCheck } from 'lucide-preact';
import { Button } from '../../ui/components/controls';
import { OhneSdArt } from '../../ui/components/Art';
import { cardIntoDevice } from '../../app/device';
import { routeToHash } from '../../app/router';
import { needsPermission, platform } from '../../app/state';
import { RememberedBoxes } from './Remembered';

/**
 * Meine Box without a card on a phone, as in the prototype of the 7 agents
 * (0.7.3): the drawing on top, one sentence, the one button, the way to
 * stickers without a card. Only on a real phone the how-to with the card
 * reader stays folded under it (0.5 #74/#75): there picking the card is new
 * to most people. Only where the card is picked by hand.
 */
export function PhoneWelcome({ onPick }: { onPick: () => void }) {
  const p = platform.value!;
  const phone = !!p.mobile;
  return (
    <div class="page phone-welcome">
      <div class="phone-welcome-art">
        <OhneSdArt />
      </div>
      <h1>
        Stecke die <span class="nowrap">SD-Karte</span> deiner Box {cardIntoDevice()}.
      </h1>
      <div class="row wrap">
        <Button variant="primary" size="lg" onClick={onPick}>
          SD-Karte öffnen
        </Button>
        {needsPermission.value ? (
          <Button size="lg" icon={ShieldCheck} onClick={() => p.volumes.requestPermission?.()}>
            Zugriff erlauben
          </Button>
        ) : null}
      </div>
      <a class="ohne-sd-link" href={routeToHash({ page: 'sticker' })}>
        Ohne SD-Karte Sticker drucken
      </a>
      {phone ? (
        <details class="trouble phone-welcome-how">
          <summary>
            <CircleHelp size={18} strokeWidth={2.2} aria-hidden="true" />
            Wie geht das?
            <ChevronDown class="trouble-chevron" size={18} strokeWidth={2.2} aria-hidden="true" />
          </summary>
          <div class="stack phone-welcome-steps">
            <p class="small">
              Ein kleiner SD-Kartenleser mit USB-C-Stecker passt an die meisten Handys und Tablets. Über das USB-Kabel der Box geht es nicht, die Karte muss dafür aus der Box.{' '}
              <a href="#/hilfe/sd-karte-herausnehmen">So kommst du an die Karte</a>
            </p>
            <p class="small">Im Fenster des Handys tippst du im Menü links auf den SD-Kartenleser, dann auf „Diesen Ordner verwenden“ und „Zulassen“. Wähle die ganze Karte, nicht einen Ordner darauf.</p>
          </div>
        </details>
      ) : null}
      <RememberedBoxes />
    </div>
  );
}
