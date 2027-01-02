// Die Abspielleiste unten im Fenster: Cover, Titel, Interpret und Album, dazu die Stelle im Titel. Sie liegt unter allen
// Seiten, auch unter denen der Werkstatt und unter „Entdecken“.
// Was gerade läuft, steht in fenster.tsx (laufend); gespielt wird in fachdialoge.tsx und in entdecken.tsx.
import './spieler.css';
import { dialoge, laufend, zeit } from './fenster';
import { Icon, Knopf } from './ui';

export function Spielerleiste() {
  const l = laufend.value, stand = l?.stand();
  if (!l || !stand) return null;
  const s = l.stueck();
  const dauer = stand.dauer && Number.isFinite(stand.dauer) ? stand.dauer : 0;
  const rest = Math.max(0, dauer - stand.at);
  const angabe = (
    <>
      <span class="spieler-cover" aria-hidden="true">{s.bild?.() ?? <Icon name="collection-play" />}</span>
      <span class="spieler-text"><span class="spieler-titel">{s.titel}</span>{s.unter ? <span class="spieler-unter">{s.unter}</span> : null}</span>
    </>
  );
  return (
    <section class="spieler-leiste" aria-label="Wiedergabe" inert={dialoge.value.length > 0}>
      {s.oeffnen
        ? <button type="button" class="spieler-angabe" title={s.tipp} aria-label={[s.titel, s.tipp].filter(Boolean).join(', ')} onClick={() => s.oeffnen!()}>{angabe}</button>
        : <div class="spieler-angabe">{angabe}</div>}
      <Knopf art="flat" circular class="spieler-knopf" icon={stand.laeuft ? 'pause-fill' : 'play-fill'} busy={stand.laedt} label={stand.laeuft ? 'Anhalten' : 'Weiter abspielen'} onClick={() => l.umschalten()} />
      <span class="spieler-stelle">
        <span class="caption numeric dim-label">{zeit(stand.at) || '0:00'}</span>
        <input type="range" class="form-range" min={0} max={Math.max(1, dauer)} step={0.1} value={Math.min(stand.at, Math.max(1, dauer))} disabled={!dauer} aria-label="Stelle im Titel" aria-valuetext={zeit(stand.at) || '0:00'} onInput={(e) => l.springe(Number(e.currentTarget.value))} />
        <span class="caption numeric dim-label">{dauer ? `-${zeit(rest) || '0:00'}` : ''}</span>
      </span>
      <Knopf art="flat" circular class="spieler-zu" icon="x-lg" label="Anhören beenden" onClick={() => l.zu()} />
    </section>
  );
}
