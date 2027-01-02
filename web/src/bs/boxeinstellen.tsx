// Box einstellen (boxeinstellen.ts der Linux-App): in Sätzen wählen, dann zeigt die Seite,
// welche Tasten du an der Box drückst. Die Regeln sind settingsguide.ts und verhalten.ts.
import { useRef, useState } from 'preact/hooks';
import { keyCount, adminKeys, type KeyCount } from '../../../src/core/tonuino/adminkeys';
import { adminAccessFor, effectiveAccess, type AdminAccess, type BoxStep } from '../../../src/core/tonuino/boxguide';
import { FACTORY_SETTINGS, MAX_VOLUME, settingsGuide, volumeProblem, type BoxSettingValues, type Volumes } from '../../../src/core/tonuino/settingsguide';
import type { FirmwareProfile } from '../../../src/core/tonuino/card';
import { profile, setProfile, settings, updateSettings } from '../../../src/app/state';
import { ADMIN_ACCESS } from '../../../src/features/settings/options';
import { NOTHING_ON, applied, currentValues, doneNote, draftFrom, knowledge, verhalten, visibleParts, wishOf, type Draft } from '../../../src/features/workshop/verhalten';
import { knownBuild } from '../../../src/features/workshop/boxbuild';
import { HEADPHONE_PRESETS, hasHeadphoneDetection, headphoneGuide, type HeadphonePreset } from '../../../src/features/workshop/headphones';
import { logSession } from '../../../src/features/workshop/logsession';
import { fehlerText, mittel, push, meldeFehler } from './fenster';
import { fotoModus } from './foto';
import { ComboRow, Group, Knopf, Page, Row, SchrittNr, SpinRow, SwitchRow } from './ui';
import { Umschalter } from './druck';
import { Saetze } from './saetze';
import './bastler.css';
import { logbuch } from './bastler';
import { firmwareAufspielen } from './firmware';
import { spezialkarten } from './spezialkarten';

const accessLabel = (a: AdminAccess) => ADMIN_ACCESS.find((c) => c.value === a)?.label ?? a;

function lockDoneNote(lock: AdminAccess, prof: FirmwareProfile, keys?: KeyCount) {
  const how = lock === 'buttons' ? `mit ${adminKeys(prof, keys)}` : lock === 'card' ? 'mit der Admin-Karte' : lock === 'pin' ? 'mit der PIN' : 'mit der Rechenaufgabe';
  return `Gemerkt. Die Anleitungen für Karten öffnen das Admin-Menü jetzt ${how}.`;
}

/** Die Schritte an der Box als Zeilen: Nummer, was du tust, was die Box sagt. */
export function SchrittZeilen({ steps }: { steps: BoxStep[] }) {
  let n = 0;
  return (
    <>
      {steps.map((st, i) => {
        const unter = [st.optional ? 'Nur falls die Box fragt' : '', st.hear ? `Die Box sagt: ${st.hear}` : ''].filter(Boolean).join('\n');
        return <Row key={i} prefix={st.optional ? <span class="zeilen-nr title-3 dim-label">?</span> : <SchrittNr n={++n} />} title={st.text} subtitle={unter ? <span class="text-pre">{unter}</span> : undefined} />;
      })}
    </>
  );
}

/** Lautstärke für Kopfhörer: nur bei TNG-Boxen, die einen Kopfhörer bemerken. */
const kh: { an: boolean; preset: HeadphonePreset; own: Volumes } = { an: false, preset: 'leise', own: { max: 15, min: 1, init: 5 } };
function Kopfhoerer({ prof, access, cardOnly, keys }: { prof: FirmwareProfile; access: AdminAccess; cardOnly: boolean; keys?: KeyCount }) {
  const [, neu] = useState(0);
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const now = info?.settings.headphoneVolume;
  const vol = kh.preset === 'eigene' ? kh.own : HEADPHONE_PRESETS.find((p) => p.id === kh.preset)!.volume;
  const problem = kh.preset === 'eigene' ? volumeProblem(vol) : undefined;
  const r = problem ? undefined : headphoneGuide(prof, vol, now, { access, open: cardOnly ? 'card' : undefined, buttons: keys });
  const ids: HeadphonePreset[] = [...HEADPHONE_PRESETS.map((p) => p.id), 'eigene'];
  return (
    <Group>
      <SwitchRow title="Lautstärke für Kopfhörer" subtitle={now ? `Jetzt: ${now.min} bis ${now.max}, beim Einschalten ${now.init}` : undefined} checked={kh.an} onChange={(v) => { kh.an = v; neu((x) => x + 1); }} />
      {kh.an ? (
        <>
          <ComboRow title="Grenzen" value={kh.preset} options={ids.map((id) => ({ value: id, label: HEADPHONE_PRESETS.find((p) => p.id === id)?.label ?? 'Eigene Werte' }))} onChange={(v) => { kh.preset = v; neu((x) => x + 1); }} />
          {kh.preset === 'eigene' ? ([['max', 'Am lautesten'], ['min', 'Am leisesten'], ['init', 'Beim Einschalten']] as const).map(([k, l]) => (
            <SpinRow key={k} title={l} value={kh.own[k]} min={1} max={MAX_VOLUME} onChange={(v) => { kh.own = { ...kh.own, [k]: v }; neu((x) => x + 1); }} />
          )) : <Row title={HEADPHONE_PRESETS.find((p) => p.id === kh.preset)!.text} titleClass="dim-label" />}
          {problem ? <Row icon="exclamation-triangle" iconTone="warning" title={problem} />
            : r && !r.ok ? <Row icon="x-circle" iconTone="danger" title={r.reason} />
            : r && !r.guide.steps.length ? <Row icon="check-circle" iconTone="success" title="Der Kopfhörer hat schon diese Grenzen." />
            : r ? <><SchrittZeilen steps={r.guide.steps} />{r.guide.notes.map((n) => <Row key={n} title={n} titleClass="dim-label" />)}</> : null}
        </>
      ) : null}
    </Group>
  );
}

function BoxEinstellenSeite() {
  const [mehrOffen, setMehrOffen] = useState<boolean | undefined>(undefined);
  const prof = profile.value, box = knowledge();
  const d: Draft = verhalten.value ?? draftFrom(box.values, box.invert);
  const keys = keyCount(box.buttons), visible = visibleParts(prof, keys, box.invert);
  const access = effectiveAccess(settings.value.adminAccess, prof);
  void doneNote.value; void applied.value;
  const set = (patch: Partial<Draft>) => { verhalten.value = { ...(verhalten.value ?? d), ...patch }; doneNote.value = undefined; };

  const weiterJetzt = box.build ? box.build.preset === 'weiter' : undefined;
  const link = d.weiter !== undefined && d.weiter !== weiterJetzt ? <button type="button" class="btn btn-flat btn-sm caption" onClick={firmwareAufspielen}>Dafür die Firmware aufspielen</button> : undefined;
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const mitKopfhoerer = prof === 'tng' && hasHeadphoneDetection({ info, build: knownBuild.value, board: info?.board });

  // Die Schritte unten.
  const wish = wishOf(d, visible);
  const result = settingsGuide(prof, wish, box.values, { access, open: box.cardOnly ? 'card' : undefined, buttons: keys, invert: keys === 5 ? box.invert : 'three' });
  const erledigt = () => {
    const after: BoxSettingValues = wish.reset ? { ...FACTORY_SETTINGS, volume: { ...FACTORY_SETTINGS.volume } } : {};
    for (const k of ['volume', 'standby', 'shortPressVolume', 'pauseWhenCardRemoved', 'eq', 'lock', 'pin'] as const) if (wish[k] !== undefined) (after as any)[k] = wish[k];
    applied.value = { values: { ...currentValues({}, box.basis, applied.value), ...after }, basis: box.basis };
    const lock = wish.lock ?? (wish.reset ? 'buttons' : undefined);
    if (lock !== undefined && lock !== settings.value.adminAccess) updateSettings({ adminAccess: lock });
    verhalten.value = { ...draftFrom({ ...box.values, ...after }), on: { ...NOTHING_ON }, weiter: d.weiter };
    doneNote.value = lock !== undefined ? lockDoneNote(lock, prof, keys) : 'Erledigt.';
  };
  const ohneWunsch = !Object.keys(wish).length;
  let anleitungDesc: string | undefined;
  if (!ohneWunsch && result.ok && result.guide.steps.length) anleitungDesc = `${result.guide.steps.length} Schritte. ${prof === 'tng' ? 'Die Box bleibt bis zum Verlassen im Admin-Menü.' : 'Die Box verlässt das Admin-Menü nach jeder Einstellung.'}`;

  const schritte = !ohneWunsch && result.ok ? result.guide.steps.length : 0;
  // Ab 1100 px stehen die Schritte rechts neben der Wahl und bleiben beim Rollen im Bild, auch bei den unteren Fragen. Schmaler führt ein Knopf in der Fußzeile zu ihnen.
  const breit = !mittel.value;
  const schritteRef = useRef<HTMLDivElement>(null);
  const zuDenSchritten = () => {
    const el = schritteRef.current;
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  };
  const links = (
    <>
      <Group title="Box">
        <Row title="Firmware" suffix={<Umschalter label="Firmware der Box" wert={prof} optionen={[{ value: 'tng', label: 'TonUINO TNG' }, { value: 'classic21', label: 'TonUINO 2.1' }]} onWahl={(v) => { if (v !== profile.value) setProfile(v).catch((e) => meldeFehler(`Speichern fehlgeschlagen: ${fehlerText(e)}`)); }} />} />
        {box.firmware && box.firmware !== prof ? <Row icon="exclamation-triangle" iconTone="warning" title={`Laut Box-Logbuch läuft ${box.firmware === 'tng' ? 'TonUINO TNG' : 'TonUINO 2.1'} auf der Box.`} /> : null}
        {box.fromLog ? <Row title="Einstellungen aus dem Box-Logbuch." titleClass="dim-label" />
          : box.fileName ? <Row title={`Das Box-Logbuch zeigt die Datei „${box.fileName}“. Hier stehen die Werte ab Werk.`} titleClass="dim-label" chevron onClick={logbuch} />
          : <Row title="Einstellungen der Box unbekannt. Hier stehen die Werte ab Werk." titleClass="dim-label" chevron onClick={logbuch} />}
        {box.fileLock && box.fileLock !== access ? (
          <Row icon="exclamation-triangle" iconTone="warning" title={`Laut Datei ist das Admin-Menü mit ${accessLabel(box.fileLock)} geschützt. Die Schritte unten öffnen es mit ${accessLabel(access)}.`}
            suffix={adminAccessFor(prof).includes(box.fileLock) ? <Knopf onClick={() => updateSettings({ adminAccess: box.fileLock })}>Mit {accessLabel(box.fileLock)}</Knopf> : undefined} />
        ) : null}
        {box.cardOnly ? <Row title="Die Box ist mit einer PIN gesperrt, die sich nicht eingeben lässt. Die Schritte öffnen das Admin-Menü darum mit der Admin-Karte." /> : null}
        {box.board === 'esp32nano' || box.board === 'esp32wroom' ? <Row title="Mit ESP32 geht das auch über die Webseite der Box." titleClass="dim-label" /> : null}
      </Group>

      <Group title="Verhalten der Box" ohneListe>
        <Saetze d={d} set={set} kontext={{ board: box.board, prof }} visible={visible} values={box.values} keys={keys} invert={box.invert} headphonesIn={box.headphones} reset
          weiter={{ value: d.weiter, jetzt: weiterJetzt, onChange: (weiter) => set({ weiter }), link }}
          mehrOffen={mehrOffen} onMehr={setMehrOffen} adminKarte={spezialkarten} />
      </Group>

      {mitKopfhoerer ? <Kopfhoerer prof={prof} access={access} cardOnly={box.cardOnly} keys={keys} /> : null}
    </>
  );
  // Ohne geänderte Antwort gibt es keine Schritte: dann steht die Wahl allein da.
  const rechts = ohneWunsch && !doneNote.value ? null : (
    <div ref={schritteRef} tabIndex={-1} class={`be-schritte${breit ? ' daneben' : ''}`}>
      <Group title="So geht’s an der Box" desc={anleitungDesc}>
        {doneNote.value ? <Row icon="check-circle" iconTone="success" title={doneNote.value} /> : null}
        {ohneWunsch ? null
          : !result.ok ? <Row icon="x-circle" iconTone="danger" title={result.reason} />
          : !result.guide.steps.length ? <Row icon="check-circle" iconTone="success" title="Schon so eingestellt." />
          : (
            <>
              <SchrittZeilen steps={result.guide.steps} />
              {result.guide.unchanged.length ? <Row icon="check-circle" title={`Schon eingestellt: ${result.guide.unchanged.join(', ')}.`} titleClass="dim-label" /> : null}
              {result.guide.notes.map((t) => <Row key={t} icon="info-circle" title={t} titleClass="dim-label" />)}
              <Row title="Verdrückt: mit der anderen Taste eine Zahl zurück. Abbrechen: Play/Pause lang drücken. Schon Gespeichertes bleibt." titleClass="dim-label" />
            </>
          )}
      </Group>
    </div>
  );

  return (
    // Der Hauptknopf steht in einer festen Fußzeile, nicht 2000 px tiefer unter den Schritten.
    <Page titel="Box einstellen" voll={breit} unten={schritte ? (
      <div class="be-fuss fuss-sicher gap-2 flex-wrap">
        {!breit ? <Knopf pill onClick={zuDenSchritten}>{schritte === 1 ? 'Schritt ansehen' : `${schritte} Schritte ansehen`}</Knopf> : null}
        <Knopf art="suggested" pill icon="check-lg" onClick={erledigt}>Erledigt: Die Box ist eingestellt</Knopf>
      </div>
    ) : undefined}>
      {breit ? (
        <div class="row g-5 mx-auto" style={{ maxWidth: rechts ? 1400 : 800 }}>
          <div class={rechts ? 'col-6' : 'col-12'}>{links}</div>
          {rechts ? <div class="col-6">{rechts}</div> : null}
        </div>
      ) : <>{links}{rechts}</>}
    </Page>
  );
}

export function boxEinstellen() {
  push('Box einstellen', () => <BoxEinstellenSeite />, 'boxeinstellen');
}

fotoModus('einstellen', (a) => {
  boxEinstellen();
  // „einstellen:satz“ beantwortet zwei Sätze, damit die Schritte zu sehen sind.
  if (a === 'satz') { const d = verhalten.value ?? draftFrom(knowledge().values); verhalten.value = { ...d, preset: 'kinderzimmer', volume: { max: '20', min: '1', init: '8' }, on: { ...d.on, volume: true } }; }
});
