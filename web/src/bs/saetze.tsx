// „So soll sich meine Box verhalten“ in Sätzen (saetze.ts der GTK-App, VerhaltenSaetze.tsx in 0.7.4), für „Box einstellen“
// und den Schritt „Verhalten“ beim Firmware-Aufspielen. Jeder Satz sagt, wo die Antwort hingeht.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { factoryInvert, type InvertKind } from '../core/firmware/tngstands';
import { ADMIN_KEYS, ADMIN_KEYS_FIVE } from '../core/tonuino/adminkeys';
import { adminAccessFor, type AdminAccess } from '../core/tonuino/boxguide';
import { FACTORY_SETTINGS, MAX_VOLUME, SHORTCUT_MODES, STANDBY_OPTIONS, shortcutSlots, volumeProblem, type BoxSettingValues, type PinKey } from '../core/tonuino/settingsguide';
import { PRESETS, WEITER_FOLGE, draftFrom, ortVon, volumeOf, type Draft, type Kontext, type Ort, type Part, type Preset } from '../features/workshop/verhalten';
import type { FirmwareProfile } from '../core/tonuino/card';
import { Icon } from './ui';
import './bastler.css';

// Texte wie in VerhaltenSaetze.tsx (0.7.4).
export const BUTTONS_PART_HINT = 'Bei Boxen mit 3 Tasten. Mit 5 Tasten nur bei TonUINO TNG ab 26.10.2026: Dort tauscht es Vor/Zurück mit Lauter/Leiser.';
function buttonsOptions(invert: InvertKind | undefined) {
  if (invert === 'five') return {
    now: (on: boolean) => (on ? 'Vor/Zurück und Lauter/Leiser getauscht' : 'jede Taste tut, was draufsteht'),
    options: [
      { value: false, text: 'Vor und Zurück wechseln den Titel, Lauter und Leiser ändern die Lautstärke. So ist es ab Werk.' },
      { value: true, text: 'Während die Box spielt, ändern Vor und Zurück die Lautstärke, Lauter und Leiser wechseln den Titel. Für Boxen, bei denen die Tasten andersherum eingebaut sind.' },
    ],
  };
  return {
    now: (on: boolean) => (on ? 'kurz drücken ändert die Lautstärke' : 'kurz drücken wechselt den Titel'),
    options: [
      { value: true, text: 'Vor macht lauter, Zurück leiser. Lang drücken springt zum nächsten oder vorigen Titel. So ist es ab Werk.' },
      { value: false, text: 'Lang drücken ändert die Lautstärke: Vor macht lauter, Zurück leiser.' },
    ],
  };
}
const noLockText = (prof: FirmwareProfile, keys?: number) => `${ADMIN_KEYS} zusammen lang gedrückt öffnen das Menü${prof === 'tng' && keys === 5 ? `, mit 5 Tasten auch ${ADMIN_KEYS_FIVE}` : ''}. So ist es ab Werk.`;
const standbyOffText = (prof: FirmwareProfile) => prof === 'tng'
  ? 'Die Box geht nicht von selbst aus. Ausschalten: Play/Pause lang drücken, während nichts läuft. Ohne Schalter ist sonst irgendwann der Akku leer.'
  : 'Die Box geht nur mit ihrem Schalter aus. Ohne Schalter ist irgendwann der Akku leer.';

const LOCK_TEXT: Record<AdminAccess, string> = { buttons: 'mit den Tasten', card: 'nur mit Admin-Karte', pin: 'mit PIN', calc: 'mit Rechenaufgabe' };
const LOCK_WAHL: Record<AdminAccess, string> = { buttons: 'mit den Tasten', card: 'mit Admin-Karte', pin: 'mit PIN', calc: 'mit Rechenaufgabe' };
const EQ_LABELS = ['Normal', 'Pop', 'Rock', 'Jazz', 'Klassik', 'Bass'];
const PRESET_TEXT: Record<string, string> = { kinderzimmer: 'Fürs Kinderzimmer: höchstens 20, mindestens 1, beim Einschalten 8.', werk: 'Wie ab Werk: höchstens 25, mindestens 5, beim Einschalten 15.' };
const PIN_OPTIONS: [PinKey, string][] = [['pause', 'Play/Pause'], ['up', 'Vor'], ['down', 'Zurück']];
const levelsText = (v: { min: number; max: number; init: number }) => `${v.min} bis ${v.max}, beim Einschalten ${v.init}`;
const standbyText = (m: number) => (m === 0 ? 'geht nicht von selbst aus' : `nach ${m} Minuten`);

/** Die Marke eines Satzes: in die Firmware oder an der Box. */
export function WoMarke({ wo }: { wo: 'firmware' | 'box' }) {
  return <span class={`caption-heading text-nowrap ${wo === 'firmware' ? 'text-accent' : 'text-success-adw'}`}>{wo === 'firmware' ? 'kommt in die Firmware' : 'an der Box einstellen'}</span>;
}

let wahlNr = 0;
/**
 * Eine Reihe Antworten. Gedrückt mit Haken ist die gewählte Antwort (farbig), solange keine gewählt ist die jetzige Einstellung
 * (jetzt): so ist immer zu sehen, was gilt (GTK 0.4.96, Audit 0.4.95: „nicht zu sehen, was gewählt ist“).
 */
function Wahl<T>({ werte, wert, onChange, onWeg, label, jetzt }: { werte: [T, string][]; wert: T | undefined; onChange: (v: T) => void; /** nur eine Antwort: wieder abgewählt */ onWeg?: () => void; label: string; jetzt?: T }) {
  const gilt = wert !== undefined ? wert : jetzt;
  const [name] = useState(() => `satz${++wahlNr}`);
  // Am Mac Auswahlpunkte (ein Kästchen, wenn es nur eine Antwort gibt) statt Knöpfe.
  if (__DESK__ === 'mac') return (
    <div class="satz-wahl satz-punkte" role={onWeg ? undefined : 'radiogroup'} aria-label={label}>
      {werte.map(([v, l]) => {
        const an = gilt !== undefined && v === gilt;
        return (
          <label key={String(v)} class="satz-punkt">
            <input type={(onWeg ? 'checkbox' : 'radio') as any} class="form-check-input" name={name as any} checked={an} onChange={(e) => { if (!e.currentTarget.checked) onWeg?.(); else if (v !== gilt) onChange(v); }} />
            <span>{l}</span>
          </label>
        );
      })}
    </div>
  );
  return (
    <div class="satz-wahl" role="radiogroup" aria-label={label}>
      {werte.map(([v, l]) => {
        const an = gilt !== undefined && v === gilt;
        return (
          <button key={String(v)} type="button" role="radio" aria-checked={an} class={`btn ${an && wert !== undefined ? 'btn-primary active' : an ? 'btn-secondary active' : 'btn-secondary'} rounded-pill`} onClick={() => { if (v !== gilt) onChange(v); }}>
            {an ? <Icon name="check-lg" /> : null}{l}
          </button>
        );
      })}
    </div>
  );
}

const Text = ({ children, klasse = '' }: { children: ComponentChildren; klasse?: string }) => <div class={`satz-text ${klasse}`}>{children}</div>;

interface SatzProps { wenn: ComponentChildren; ort: Ort; an: boolean; jetzt?: string; hinweis?: string; onLassen: () => void; folge?: ComponentChildren; link?: ComponentChildren; inhalt?: ComponentChildren }
function Satz({ wenn, ort, an, jetzt, hinweis, onLassen, folge, link, inhalt }: SatzProps) {
  const unter = [!an && jetzt, hinweis && !an ? hinweis : ''].filter(Boolean).join('\n');
  return (
    <div class="list-group-item satz">
      <div class="satz-wenn">{wenn}</div>
      {inhalt}
      {folge}
      {unter ? <Text klasse="dim-label caption text-pre">{unter}</Text> : null}
      {an || link ? (
        <div class="satz-fuss">
          {ort.wo === 'nicht' ? <span class="dim-label caption">{ort.text}</span> : <><WoMarke wo={ort.wo} />{ort.text ? <span class="dim-label caption">{ort.text}</span> : null}</>}
          {link}
          {an ? <><span class="flex-grow-1" /><button type="button" class="btn btn-flat btn-sm caption" onClick={onLassen}>nicht ändern</button></> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Zahl in einem Satz (Gtk.SpinButton): Tippen ändert nur den Entwurf. */
function Zahl({ label, wert, min, max, onChange }: { label: string; wert: string; min: number; max: number; onChange: (v: string) => void }) {
  return (
    <label class="satz-feld">
      <span class="caption dim-label">{label}</span>
      <input type="number" class="form-control numeric" inputMode="numeric" min={min} max={max} value={wert} onInput={(e) => onChange(e.currentTarget.value)} />
    </label>
  );
}
function Auswahl({ label, wert, optionen, onChange }: { label: string; wert: number; optionen: string[]; onChange: (i: number) => void }) {
  return (
    <label class="satz-feld">
      <span class="caption dim-label">{label}</span>
      <select class="form-select" value={String(wert)} onChange={(e) => onChange(Number(e.currentTarget.value))}>
        {optionen.map((o, i) => <option key={i} value={String(i)}>{o}</option>)}
      </select>
    </label>
  );
}

export interface SaetzeProps {
  d: Draft;
  /** still: nur die Anleitung neu, nicht die Sätze (beim Tippen von Zahlen). */
  set: (patch: Partial<Draft>, still?: boolean) => void;
  kontext: Kontext;
  visible: Record<Part, boolean>;
  values: BoxSettingValues;
  keys?: 3 | 5;
  invert?: InvertKind;
  headphonesIn?: boolean;
  reset?: boolean;
  weiter: { value: boolean | undefined; jetzt?: boolean; onChange: (v: boolean | undefined) => void; link?: ComponentChildren };
  mehrOffen?: boolean;
  onMehr?: (offen: boolean) => void;
  adminKarte?: () => void;
}

/** Die Sätze als eine Liste; „Mehr“ klappt die selteneren auf. */
export function Saetze(p: SaetzeProps) {
  const { d, set, kontext, visible, values } = p;
  const prof = kontext.prof;
  const answer = (part: Part, patch: Partial<Draft>) => set({ ...patch, on: { ...d.on, [part]: true } });
  const lassen = (part: Part) => () => set({ on: { ...d.on, [part]: false } });
  const fresh = draftFrom(values, p.invert);
  const jetzt = (known: boolean, t: string) => (known ? `Jetzt: ${t}` : `Ab Werk: ${t}`);
  const buttonChoices = buttonsOptions(p.keys === 5 ? p.invert : undefined);
  const mehrStart = p.mehrOffen ?? (['standby', 'buttons', 'lock', 'shortcut', 'eq', 'reset'] as Part[]).some((x) => visible[x] && d.on[x]);
  const [mehr, setMehr] = useState(mehrStart);
  const [, neu] = useState(0);

  const weiterOrt = ortVon('weiter', kontext);
  // Lautstärke: bei „eigene“ drei Zahlen.
  let volFolge: ComponentChildren = null;
  if (d.on.volume) {
    const pr = d.preset === 'eigene' ? volumeProblem(volumeOf(d)) : undefined;
    volFolge = (
      <>
        {d.preset === 'eigene' ? (
          <>
            <div class="satz-felder">
              {([['max', 'Am lautesten'], ['min', 'Am leisesten'], ['init', 'Beim Einschalten']] as const).map(([k, label]) => (
                <Zahl key={k} label={label} wert={d.volume[k]} min={1} max={MAX_VOLUME} onChange={(v) => { d.volume = { ...d.volume, [k]: v }; set({ volume: d.volume }, true); neu((x) => x + 1); }} />
              ))}
            </div>
            <Text klasse="dim-label caption">Von 1 bis {MAX_VOLUME}.</Text>
            {pr ? <Text klasse="text-danger-adw caption">{pr}</Text> : null}
          </>
        ) : <Text>{PRESET_TEXT[d.preset]}</Text>}
        {prof === 'tng' && p.headphonesIn ? <Text klasse="text-warning-adw">Laut Box-Logbuch steckt ein Kopfhörer. Die Werte gelten dann nur für den Kopfhörer.</Text> : null}
      </>
    );
  }

  const mehrNamen = ['Ausschalten nach …', visible.buttons ? (p.invert === 'five' && p.keys === 5 ? 'Tasten tauschen' : 'Tasten kurz drücken') : '', 'Admin-Menü schützen', 'Kurzwahl', 'Klang', p.reset ? 'Zurücksetzen' : ''].filter(Boolean);
  const switchesOff = kontext.board === 'aio' || kontext.board === 'aioplus';
  const fuenf = p.keys === 5 && p.invert === 'five';
  const slots = shortcutSlots(prof, p.keys);
  const sc = d.shortcut;
  const modus = SHORTCUT_MODES.find((m) => m.mode === sc.mode);

  return (
    <div class="list-group boxed saetze">
      {visible.cardRemoved ? (
        <Satz wenn={<>Wird die <b>Karte weggenommen</b>, …</>} ort={ortVon('cardRemoved', kontext)} an={d.on.cardRemoved}
          jetzt={jetzt(values.pauseWhenCardRemoved !== undefined, (values.pauseWhenCardRemoved ?? false) ? 'hält sie an' : 'spielt sie weiter')} onLassen={lassen('cardRemoved')}
          folge={d.on.cardRemoved && d.pauseWhenCardRemoved ? <Text>Geht nicht zusammen mit der Karte „KiTa-Modus“.</Text> : null}
          inhalt={<Wahl label="Karte weg" werte={[[false, 'spielt sie weiter'], [true, 'hält sie an']]} wert={d.on.cardRemoved ? d.pauseWhenCardRemoved : undefined} jetzt={d.pauseWhenCardRemoved} onChange={(v) => answer('cardRemoved', { pauseWhenCardRemoved: v })} />} />
      ) : null}
      <Satz wenn={<><b>Play ohne Karte</b> drücken: …</>} ort={weiterOrt} an={p.weiter.value !== undefined && weiterOrt.wo !== 'nicht'}
        jetzt={p.weiter.jetzt === undefined ? undefined : `Jetzt: ${p.weiter.jetzt ? 'spielt sie die letzte Karte' : 'passiert nichts'}`}
        onLassen={() => p.weiter.onChange(undefined)} folge={p.weiter.value && weiterOrt.wo !== 'nicht' ? <Text>{WEITER_FOLGE}</Text> : null} link={p.weiter.link}
        inhalt={weiterOrt.wo === 'nicht' ? null : <Wahl label="Play ohne Karte" werte={[[false, 'passiert nichts'], [true, 'spielt die letzte Karte']]} wert={p.weiter.value} jetzt={p.weiter.jetzt} onChange={(v) => p.weiter.onChange(v)} />} />
      <Satz wenn={<>Die <b>Lautstärke</b> ist …</>} ort={ortVon('volume', kontext)} an={d.on.volume} jetzt={jetzt(!!values.volume, levelsText(values.volume ?? FACTORY_SETTINGS.volume))} onLassen={lassen('volume')} folge={volFolge}
        inhalt={<Wahl label="Lautstärke" werte={[['werk', 'wie ab Werk'], ['kinderzimmer', 'fürs Kinderzimmer'], ['eigene', 'eigene']] as [Preset, string][]} wert={d.on.volume ? d.preset : undefined} jetzt={d.preset} onChange={(preset) => {
          const v = PRESETS.find((x) => x.id === preset)?.volume;
          answer('volume', { preset, volume: v ? { max: String(v.max), min: String(v.min), init: String(v.init) } : d.preset === 'eigene' ? d.volume : fresh.volume });
        }} />} />

      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={mehr} onClick={() => { setMehr(!mehr); p.onMehr?.(!mehr); }}>
        <span class="row-text"><span class="row-title">Mehr ({mehrNamen.length})</span><span class="row-sub">{mehrNamen.join(' · ')}</span></span>
        <span class="row-suffix"><Icon name={mehr ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {mehr ? (
        <>
          <Satz wenn={<>Läuft nichts, <b>geht sie aus</b> …</>} ort={ortVon('standby', kontext)} an={d.on.standby} jetzt={jetzt(values.standby !== undefined, standbyText(values.standby ?? FACTORY_SETTINGS.standby))} onLassen={lassen('standby')}
            folge={d.on.standby ? (
              <>
                {d.standby === 0 ? <Text klasse="text-warning-adw">{standbyOffText(prof)}</Text> : null}
                {!switchesOff && (d.standby !== 0 || prof === 'tng') ? <Text>Ohne Abschaltung (wie bei AiO, AiO+ oder Pololu-Schalter) schläft die Box nur ein. Wach wird sie erst, wenn der Strom kurz getrennt wird.</Text> : null}
              </>
            ) : null}
            inhalt={<Wahl label="Ausschalten" werte={STANDBY_OPTIONS.map((m) => [m as number, m === 0 ? 'nie' : `nach ${m} Min.`])} wert={d.on.standby ? d.standby : undefined} jetzt={d.standby} onChange={(standby) => answer('standby', { standby })} />} />
          {visible.buttons ? (
            <Satz wenn={fuenf ? <>Bei 5 Tasten sind <b>Vor/Zurück und Lauter/Leiser</b> …</> : <><b>Vor oder Zurück kurz</b> drücken: …</>} ort={ortVon('buttons', kontext)} an={d.on.buttons}
              jetzt={jetzt(values.shortPressVolume !== undefined, buttonChoices.now(values.shortPressVolume ?? factoryInvert(p.keys === 5 ? p.invert : 'three')))}
              hinweis={p.keys === undefined ? BUTTONS_PART_HINT : undefined} onLassen={lassen('buttons')}
              folge={d.on.buttons ? <Text>{buttonChoices.options.find((o) => o.value === d.shortPressVolume)?.text}</Text> : null}
              inhalt={<Wahl label="Tasten" werte={fuenf ? [[false, 'wie beschriftet'], [true, 'getauscht']] : [[true, 'lauter oder leiser'], [false, 'nächster Titel']]} wert={d.on.buttons ? d.shortPressVolume : undefined} jetzt={d.shortPressVolume} onChange={(v) => answer('buttons', { shortPressVolume: v })} />} />
          ) : null}
          <Satz wenn={<>Das <b>Admin-Menü</b> öffnet sich …</>} ort={ortVon('lock', kontext)} an={d.on.lock} jetzt={jetzt(values.lock !== undefined, LOCK_TEXT[values.lock ?? 'buttons'])} onLassen={lassen('lock')}
            folge={d.on.lock ? (
              <>
                {d.lock === 'buttons' ? <Text>{noLockText(prof, p.keys)}</Text> : null}
                {d.lock === 'calc' ? <Text>Die Box stellt eine Aufgabe. Nur bei TonUINO 2.1.</Text> : null}
                {d.lock === 'pin' ? (
                  <>
                    <Text klasse="caption-heading">PIN: vier Tasten nacheinander</Text>
                    <div class="satz-felder">
                      {d.pin.map((k, i) => (
                        <Auswahl key={i} label={`${i + 1}. Taste`} wert={Math.max(0, PIN_OPTIONS.findIndex(([v]) => v === k) + 1)} optionen={['–', ...PIN_OPTIONS.map(([, l]) => l)]}
                          onChange={(n) => { const pin = [...d.pin]; pin[i] = n ? PIN_OPTIONS[n - 1][0] : ''; d.pin = pin; set({ pin }, true); neu((x) => x + 1); }} />
                      ))}
                    </div>
                  </>
                ) : null}
                {d.lock === 'card' || d.lock === 'pin' ? (
                  <>
                    <Text>{d.lock === 'card' ? 'Danach öffnet nur noch die Admin-Karte das Menü.' : 'Bei vergessener PIN öffnet eine Admin-Karte das Menü trotzdem.'}</Text>
                    {p.adminKarte ? <div><button type="button" class="btn btn-secondary" onClick={p.adminKarte}>Admin-Karte einrichten</button></div> : null}
                  </>
                ) : null}
              </>
            ) : null}
            inhalt={<Wahl label="Admin-Menü" werte={adminAccessFor(prof).map((a) => [a, LOCK_WAHL[a]])} wert={d.on.lock ? d.lock : undefined} jetzt={d.lock} onChange={(lock) => answer('lock', { lock, pin: lock === 'pin' && d.lock !== 'pin' ? fresh.pin : d.pin })} />} />
          <Satz wenn={<><b>Taste lang</b> halten: …</>} ort={ortVon('shortcut', kontext)} an={d.on.shortcut} onLassen={lassen('shortcut')}
            folge={d.on.shortcut ? (
              <>
                <div class="satz-felder">
                  <Auswahl label="Wann" wert={Math.max(0, slots.findIndex((x) => x.slot === sc.slot))} optionen={slots.map((x) => x.label)} onChange={(i) => { d.shortcut = { ...d.shortcut, slot: slots[i].slot }; set({ shortcut: d.shortcut }, true); neu((x) => x + 1); }} />
                  <Zahl label="Nummer" wert={sc.folder} min={1} max={99} onChange={(v) => { d.shortcut = { ...d.shortcut, folder: v }; set({ shortcut: d.shortcut }, true); neu((x) => x + 1); }} />
                  <Auswahl label="So spielt die Nummer" wert={Math.max(0, SHORTCUT_MODES.findIndex((m) => m.mode === sc.mode))} optionen={SHORTCUT_MODES.map((m) => m.name)} onChange={(i) => { d.shortcut = { ...d.shortcut, mode: SHORTCUT_MODES[i].mode }; set({ shortcut: d.shortcut }, true); neu((x) => x + 1); }} />
                </div>
                <Text klasse="dim-label">{modus ? `${modus.name}: ${modus.text}. ` : ''}Die Kurzwahl startet nur, wenn gerade nichts läuft.</Text>
              </>
            ) : null}
            inhalt={<Wahl label="Kurzwahl" werte={[[true, 'startet eine Nummer']]} wert={d.on.shortcut ? true : undefined} onWeg={lassen('shortcut')} onChange={() => answer('shortcut', {})} />} />
          <Satz wenn={<>Der <b>Klang</b> ist …</>} ort={ortVon('eq', kontext)} an={d.on.eq} jetzt={jetzt(values.eq !== undefined, EQ_LABELS[(values.eq ?? 1) - 1] ?? 'Normal')} onLassen={lassen('eq')}
            inhalt={<Wahl label="Klang" werte={EQ_LABELS.map((l, i) => [i + 1, l])} wert={d.on.eq ? d.eq : undefined} jetzt={d.eq} onChange={(eq) => answer('eq', { eq })} />} />
          {p.reset ? (
            <Satz wenn={<>Vorher <b>alles zurücksetzen</b>?</>} ort={ortVon('reset', kontext)} an={d.on.reset} onLassen={lassen('reset')}
              folge={d.on.reset ? <Text klasse="text-warning-adw">Die Box vergisst alle Einstellungen: Lautstärke, Timer, Sperre und Kurzwahlen sind danach wie ab Werk. Hörbücher fangen wieder vorn an. Karten und SD-Karte bleiben, wie sie sind.</Text> : null}
              inhalt={<Wahl label="Zurücksetzen" werte={[[true, 'ja, zuerst alles löschen']]} wert={d.on.reset ? true : undefined} onWeg={lassen('reset')} onChange={() => answer('reset', {})} />} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
