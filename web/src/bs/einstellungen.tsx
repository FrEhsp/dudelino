// Die Einstellungen und einstellungen.ts der Linux-App: alle Einstellungen in Gruppen.
// Ein Knopf „Mehr erfahren“ nur dort, wo der Satz allein nicht reicht (wie GTK).
// Was es gibt und was jede Wahl bedeutet, steht in features/settings/options.ts.
import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_SETTINGS, card, chooseCardMethod, platform, profile, resetSettings, setProfile, settings, updateSettings, type CardMethod, type Settings } from '../../../src/app/state';
import { handheldWord } from '../../../src/app/device';
import { formatBytes, plural } from '../../../src/app/format';
import { forgetMemory, loadMemories, memories, setRemembering } from '../../../src/app/remembered';
import { rememberedDate } from '../../../src/core/tonuino/remember';
import { install, installOffer, runsInstalled } from '../../../src/app/pwa';
import { autoState, autoUpdate, setAutoUpdate } from '../../../src/app/autoupdate';
import { lookForUpdate, pendingUpdate, releasesHost, setUpdateCheck, updateCheck, updateCheckOffered, type Release } from '../../../src/app/updatecheck';
import { APP_VERSION } from '../../../src/app/version';
import { abilitiesOf, abilityLines, cardWaysElsewhere } from '../../../src/platform/web/abilities';
import { adminAccessFor, effectiveAccess, type AdminAccess, type TngRelease } from '../../../src/core/tonuino/boxguide';
import type { FirmwareProfile } from '../../../src/core/tonuino/card';
import {
  ADMIN_ACCESS, BITRATES, DESKTOP_ONLY, PROFILES, SETTING_TEXTS, SETTINGS_SECTIONS, SPLIT_MINUTES, THEMES, TNG_RELEASES,
  cardMethodsFor, changedSettings, checkBoxAddress, formatSettingValue, type SettingKey,
} from '../../../src/features/settings/options';
import { dialog, fehlerText, frage, meldeFehler, meldung, popZu, push, seiten, zeigeHilfe, linkOeffnen } from './fenster';
import { aktualisieren, kannSelbst } from './update';
import { ueber } from './app';
import { fotoModus } from './foto';
import { arbeitskopie } from './kopiezustand';
import './entdecken.css';
import { Dialog, ExpanderRow, Group, Icon, Knopf, Page, Row, SwitchRow } from './ui';

/** Nicht jeder Inhalt ist Musik: neutrale Wörter in den Überschriften. */
const ABSCHNITT_TITEL: Record<string, string> = { hinzufuegen: 'Titel hinzufügen' };

/** Nur hier ein Knopf „Mehr erfahren“ (wie MIT_INFO der Linux-App): der Satz unter der Zeile reicht nicht zum Wählen. */
const MIT_INFO = new Set<SettingKey>(['profile', 'tngRelease', 'adminAccess', 'boostQuietMp3', 'bitrateKbps', 'pureNumbers']);

/** „Mehr erfahren“: die Absätze aus options.ts, dazu der Weg in die Hilfe. */
function mehrErfahren(k: SettingKey) {
  const t = SETTING_TEXTS[k];
  void dialog<'hilfe'>((zu) => (
    <Dialog titel={t.name ?? t.label} zu={() => zu()} groesse="md"
      footer={<>
        {t.help ? <Knopf onClick={() => zu('hilfe')}>Hilfe</Knopf> : null}
        <Knopf art="suggested" onClick={() => zu()}>OK</Knopf>
      </>}>
      {t.more.map((p) => <p key={p}>{p}</p>)}
    </Dialog>
  )).then((r) => { if (r === 'hilfe' && t.help) zeigeHilfe(t.help); });
}

const Mehr = ({ k }: { k: SettingKey }) => (MIT_INFO.has(k) && SETTING_TEXTS[k].more?.length
  ? <Knopf art="flat" circular icon="question-circle" label={`Mehr zu „${SETTING_TEXTS[k].name ?? SETTING_TEXTS[k].label}“`} onClick={() => mehrErfahren(k)} />
  : null);

let auswahlNr = 0;
/** Eine Einstellung mit Schalter: Titel, Satz darunter, „?“ und Schalter. */
function Schalter({ k, checked, onChange, disabled, note }: { k: SettingKey; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; note?: string }) {
  const t = SETTING_TEXTS[k];
  const unter = [t.hint, note].filter(Boolean).join(' ');
  const [id] = useState(() => `einst-${k}-${++auswahlNr}`);
  // Die ganze Zeile schaltet, wie SwitchRow in ui.tsx; ein Klick auf „?“ schaltet nicht. Ohne `for` gälte die Zeile dem „?“, weil es zuerst kommt.
  return (
    <label class={`list-group-item row-item${disabled ? '' : ' list-group-item-action'}`} for={id} style={disabled ? undefined : { cursor: 'pointer' }}>
      <span class="row-text">
        <span class="row-title">{t.label}</span>
        {unter ? <span class="row-sub">{unter}</span> : null}
      </span>
      <span class="row-suffix">
        <Mehr k={k} />
        <span class="form-check form-switch m-0 p-0">
          <input class="form-check-input ms-0" type="checkbox" role="switch" id={id} checked={checked} disabled={disabled} aria-label={t.label} onChange={(e) => onChange(e.currentTarget.checked)} />
        </span>
      </span>
    </label>
  );
}

/** Eine Einstellung mit Auswahl (Adw.ComboRow wie in ui.tsx), dazu „?“. */
function Auswahl<T extends string | number>({ k, value, options, onChange }: { k: SettingKey; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const t = SETTING_TEXTS[k];
  const [id] = useState(() => `einst-${k}-${++auswahlNr}`);
  const i = options.findIndex((o) => o.value === value);
  return (
    <div class="list-group-item row-item einst-auswahl">
      <label class="row-text" for={id}>
        <span class="row-title">{t.label}</span>
        {t.hint && <span class="row-sub">{t.hint}</span>}
      </label>
      <span class="row-suffix">
        <Mehr k={k} />
        <select id={id} class="form-select" value={String(i)} onChange={(e) => onChange(options[Number(e.currentTarget.value)].value)}>
          {options.map((o, n) => <option key={n} value={String(n)}>{o.label}</option>)}
        </select>
      </span>
    </div>
  );
}

function Adresse() {
  const caps = platform.value?.capabilities;
  const [text, setText] = useState(settings.value.boxAddress);
  const [geprueft, setGeprueft] = useState(() => !checkBoxAddress(settings.value.boxAddress).ok);
  const t = SETTING_TEXTS.boxAddress;
  const [id] = useState(() => `einst-boxAddress-${++auswahlNr}`);
  // Der Browser erreicht die Box im Heimnetz nicht: ein Satz statt eines Feldes, das nichts tut.
  if (!caps?.wifiBox && !__DESK__) return <Row title={t.label} subtitle={`${DESKTOP_ONLY}.`} suffix={<Mehr k="boxAddress" />} />;
  const c = checkBoxAddress(text);
  const fehler = geprueft && !c.ok ? c.message : null;
  return (
    <>
      {/* Wie die Zeilen mit Auswahl: links Name und Satz, rechts das Feld. */}
      <div class="list-group-item row-item einst-auswahl einst-feld">
        <label class="row-text" for={id}>
          <span class="row-title">{t.label}</span>
          {t.hint && <span class="row-sub">{t.hint}</span>}
        </label>
        <span class="row-suffix">
          <Mehr k="boxAddress" />
          <input id={id} class="form-control" style={{ minWidth: '13.5em' }} type="text" value={text} placeholder="z. B. 192.168.178.40" onBlur={() => setGeprueft(true)}
            onInput={(e) => { const v = e.currentTarget.value; setText(v); const x = checkBoxAddress(v); if (x.ok) updateSettings({ boxAddress: x.value }); }} />
        </span>
      </div>
      {fehler ? <Row icon="exclamation-triangle" iconTone="warning" title={fehler} /> : null}
    </>
  );
}

/** Die Wege mit denselben Namen wie „Karte einrichten mit“ in Karte einrichten (wege() in karte.tsx); am Handy bleibt „Mit diesem Handy“. */
const WEG_NAME: Partial<Record<CardMethod, string>> = { box: 'An der Box', reader: 'NFC-Leser am Computer', qr: 'QR-Code fürs Handy', usb: 'USB an die Box', wifi: 'WLAN an die Box (ESP32)' };
const wegName = (m: { value: CardMethod; label: string }, mobile: boolean) => (mobile && m.value === 'reader' ? m.label : WEG_NAME[m.value] ?? m.label);

function Kartenweg() {
  const caps = platform.value?.capabilities;
  const mobile = !!platform.value?.mobile;
  // USB steht nicht in options.ts: die anderen Programme zeigen es erst, wenn die Box Karten schreiben kann.
  const wege = [...cardMethodsFor(mobile, handheldWord()), ...(caps?.serial ? [{ value: 'usb' as const, label: '' }] : [])];
  const geht = (m: CardMethod) => wege.some((c) => c.value === m) && (m === 'reader' ? !!caps?.nfcReader : m === 'wifi' ? !!caps?.wifiBox : true);
  const nutzbar = wege.filter((m) => geht(m.value));
  const jetzt = geht(settings.value.cardMethod) ? settings.value.cardMethod : wege[0].value;
  return <Auswahl k="cardMethod" value={jetzt} options={nutzbar.map((m) => ({ value: m.value, label: wegName(m, mobile) }))} onChange={(m) => chooseCardMethod(m)} />;
}

function Gemerkte() {
  useEffect(() => void loadMemories(), []);
  const liste = memories.value;
  if (!liste?.length) return null;
  const vergessen = async (id: string, name: string) => {
    if (!(await frage({ titel: `„${name}“ vergessen?`, text: 'Die gemerkte Box wird von diesem Gerät gelöscht. Die SD-Karte bleibt, wie sie ist.', ja: 'Vergessen', art: 'destructive' }))) return;
    try {
      await forgetMemory(id);
      meldung(`„${name}“ vergessen.${settings.value.rememberBoxes ? ' Beim nächsten Öffnen wird sie wieder gemerkt.' : ''}`);
    } catch (e) { meldeFehler(`Vergessen hat nicht geklappt: ${fehlerText(e)}`); }
  };
  return (
    <>
      {liste.map((m) => (
        <Row key={m.id} icon="bookmark-check" title={m.name} subtitle={`${plural(m.folders, 'Ordner', 'Ordner')} · gemerkt am ${rememberedDate(m.at)} · ${formatBytes(m.bytes)}`}
          suffix={<Knopf onClick={() => void vergessen(m.id, m.name)}>Vergessen</Knopf>} />
      ))}
    </>
  );
}

/** Die Zeile(n) einer Einstellung. */
function Einstellung({ k }: { k: SettingKey }) {
  const s = settings.value;
  switch (k) {
    case 'theme':
      return <Auswahl<Settings['theme']> k={k} value={s.theme} options={THEMES} onChange={(theme) => updateSettings({ theme })} />;
    case 'profile':
      return <Auswahl<FirmwareProfile> k={k} value={profile.value} options={PROFILES} onChange={(p) => setProfile(p).catch((e) => meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(e)}`))} />;
    case 'tngRelease':
      return <Auswahl<TngRelease> k={k} value={s.tngRelease} options={TNG_RELEASES} onChange={(tngRelease) => updateSettings({ tngRelease })} />;
    case 'adminAccess': {
      const angeboten = adminAccessFor(profile.value);
      return <Auswahl<AdminAccess> k={k} value={effectiveAccess(s.adminAccess, profile.value)} options={ADMIN_ACCESS.filter((a) => angeboten.includes(a.value)).map((a) => ({ value: a.value, label: a.label }))} onChange={(adminAccess) => updateSettings({ adminAccess })} />;
    }
    case 'bitrateKbps':
      return <Auswahl<Settings['bitrateKbps']> k={k} value={s.bitrateKbps} options={BITRATES.map((b) => ({ value: b.value, label: `${b.word} (${b.label})` }))} onChange={(bitrateKbps) => updateSettings({ bitrateKbps })} />;
    case 'splitMinutes': {
      const minuten: number[] = SPLIT_MINUTES.includes(s.splitMinutes as (typeof SPLIT_MINUTES)[number]) ? [...SPLIT_MINUTES] : [...SPLIT_MINUTES, s.splitMinutes].sort((a, b) => a - b);
      return <Auswahl<number> k={k} value={s.splitMinutes} options={minuten.map((m) => ({ value: m, label: `etwa ${m} Minuten` }))} onChange={(splitMinutes) => updateSettings({ splitMinutes })} />;
    }
    case 'cardMethod':
      return <Kartenweg />;
    case 'boxAddress':
      return <Adresse />;
    case 'announceTitles': {
      // Im Browser gibt es keine Sprachausgabe: ausgegraut, außer der Schalter ist (von früher) an und soll aus.
      const geht = !!platform.value?.speech;
      return <Schalter k={k} checked={s.announceTitles} disabled={!geht && !s.announceTitles} onChange={(v) => updateSettings({ announceTitles: v })} note={geht || __DESK__ ? undefined : 'Nur in der Desktop-App.'} />;
    }
    case 'boostQuietMp3': {
      const aus = !s.normalizeLoudness;
      return <Schalter k={k} checked={s.boostQuietMp3 && !aus} disabled={aus} onChange={(v) => updateSettings({ boostQuietMp3: v })} note={aus ? 'Geht nur mit „Gleiche Lautstärke“.' : undefined} />;
    }
    case 'rememberBoxes':
      return <><Schalter k={k} checked={s.rememberBoxes} onChange={setRemembering} /><Gemerkte /></>;
    case 'recordAudio':
      // Handy und Tablet bieten Aufnehmen immer an (state.ts recordingOffered): kein Schalter.
      if (platform.value?.capabilities.builtInMic) return null;
      return <Schalter k={k} checked={s.recordAudio} onChange={(v) => updateSettings({ recordAudio: v })} />;
    case 'normalizeLoudness': case 'pureNumbers': case 'stripTags': case 'advancedModes': case 'doneSound': case 'findCovers':
    case 'joinTracks': case 'monoSpeech': case 'episodePlanner': case 'stickerBacks':
      return <Schalter k={k} checked={s[k]} onChange={(v) => updateSettings({ [k]: v })} />;
    default: {
      const fehlt: never = k;
      return fehlt;
    }
  }
}

async function zuruecksetzen() {
  const aenderungen = changedSettings(settings.value, DEFAULT_SETTINGS);
  if (!aenderungen.length) return;
  const offen = card.value?.catalog;
  const bleibt = offen && offen.profile !== DEFAULT_SETTINGS.profile ? formatSettingValue('profile', offen.profile) : null;
  const ja = await frage({
    titel: 'Einstellungen zurücksetzen?',
    text: [
      'Das stellt die App zurück:',
      ...aenderungen.map((c) => (c.key === 'cardMethod' ? `${c.label}: ${WEG_NAME[settings.value.cardMethod] ?? c.from} → ${WEG_NAME[DEFAULT_SETTINGS.cardMethod]}` : `${c.label}: ${c.from} → ${c.to}`)),
      ...(bleibt ? ['', `Die eingesteckte SD-Karte bleibt bei ${bleibt}.`] : []),
    ].join('\n'),
    ja: 'Zurücksetzen',
    art: 'destructive',
  });
  if (!ja) return;
  resetSettings();
  meldung('Einstellungen zurückgesetzt.');
}

function Browser() {
  const p = platform.value;
  if (!p || p.kind !== 'web') return null;
  const a = abilitiesOf(p);
  const angebot = installOffer.value;
  return (
    <Group title="Was in diesem Browser geht">
      {abilityLines(a).map((l) => (
        <Row key={l.what} prefix={<Icon name={l.here ? 'check-circle' : 'dash-circle'} class={l.here ? 'text-success-adw' : 'dim-label'} label={l.here ? 'geht hier' : 'nicht hier'} />} title={l.what} subtitle={l.note} />
      ))}
      {runsInstalled() ? <Row icon="window" title="Als App installiert" subtitle="Neue Versionen kommen von selbst." />
        : angebot ? <Row icon="download" title="Als App installieren" subtitle="Eigenes Fenster, auch ohne Internet." suffix={<Knopf onClick={() => void install()}>Installieren</Knopf>} /> : null}
      <Row icon="question-circle" title="Web-App oder Desktop-App?" chevron onClick={() => zeigeHilfe('browser')} />
    </Group>
  );
}

/** Die ganze SD-Karte auf dem Computer; ohne Karte wird damit gearbeitet (nur Desktop-App). */
function Kopie() {
  const k = arbeitskopie.value;
  if (!k) return null;
  return <Group title="Arbeitskopie"><SwitchRow title="Arbeitskopie auf dem Computer" subtitle={k.ordner} checked={k.an} onChange={k.setzen} /></Group>;
}

function Neues() {
  const p = platform.value;
  const [stand, setStand] = useState<'' | 'fragt' | 'none' | 'failed'>('');
  const [gefunden, setGefunden] = useState<Release | null>(null);
  if (!p || !updateCheckOffered(p.kind)) return null;
  const s = updateCheck.value;
  const auto = autoState.value;
  const naechste = gefunden ?? pendingUpdate({ ...s, dismissed: undefined }, APP_VERSION);
  // Hier steht auch, wenn nichts Neues da ist oder die Antwort ausbleibt.
  const nachsehen = async () => {
    setStand('fragt'); setGefunden(null);
    const e = await lookForUpdate(APP_VERSION, { fetch: (u, i) => p.fetch(u, i) });
    if (e.kind === 'new') setGefunden(e.release);
    setStand(e.kind === 'new' ? '' : e.kind);
  };
  return (
    <Group title="Neue Versionen">
      <SwitchRow title={kannSelbst.value ? 'Nach neuen Versionen suchen' : 'Auf neue Versionen hinweisen'} subtitle={`Beim Start und einmal am Tag bei ${releasesHost()}. Der Server sieht dabei nur die IP-Adresse.`} checked={s.on} onChange={setUpdateCheck} />
      {kannSelbst.value ? <SwitchRow title="Neue Versionen automatisch installieren" subtitle="Beim Schließen von Dudelino" checked={autoUpdate.value} disabled={!s.on} onChange={setAutoUpdate} /> : null}
      <Row title={`Dudelino ${APP_VERSION}`} subtitle={<span role="status">{{ '': naechste ? '' : 'Installierte Version', fragt: 'Wird nachgesehen …', none: 'Das ist die neueste Version', failed: 'GitHub ist nicht erreichbar' }[stand]}</span>}
        suffix={<Knopf disabled={stand === 'fragt'} onClick={() => void nachsehen()}>Jetzt nachsehen</Knopf>} />
      {naechste ? <Row icon="arrow-up-circle" iconTone="accent" title={auto.kind === 'ready' ? `Version ${naechste.version} ist geladen und wird beim Schließen installiert` : auto.kind === 'loading' ? `Version ${naechste.version} wird geladen` : `Version ${naechste.version} ist da`} subtitle="Was ist neu?" extern onClick={() => linkOeffnen(naechste.url)} /> : null}
      {naechste && kannSelbst.value ? <Row icon="download" title={auto.kind === 'ready' ? 'Jetzt neu starten' : 'Jetzt aktualisieren'} chevron onClick={() => aktualisieren(naechste)} /> : null}
    </Group>
  );
}

/** „Fehlende Cover selbst suchen“ gehört zu „Titel hinzufügen“, nicht zu „Aussehen“. */
function abschnitte() {
  // Im Handy-Browser gibt es keine SD-Karte: was nur mit ihr wirkt, fehlt dort.
  const p = platform.value;
  const ohneSd = !!p?.handheld && !p.mobile;
  return SETTINGS_SECTIONS.filter((x) => !ohneSd || (x.id !== 'hinzufuegen' && x.id !== 'dateien')).map((x) => ({
    ...x,
    keys: ohneSd && (x.id === 'aussehen' || x.id === 'box') ? x.keys.filter((k) => k !== 'findCovers' && k !== 'doneSound' && k !== 'rememberBoxes') : x.id === 'aussehen' ? x.keys.filter((k) => k !== 'findCovers') : x.id === 'hinzufuegen' && !x.keys.includes('findCovers') ? [...x.keys, 'findCovers' as SettingKey] : x.keys,
  }));
}

function EinstellungenSeite() {
  const s = settings.value;
  const p = platform.value;
  const aenderungen = changedSettings(s, DEFAULT_SETTINGS);
  const caps = p?.capabilities;
  const wegeFehlen = (() => {
    const wege = cardMethodsFor(!!p?.mobile, handheldWord());
    const fehlen = wege.filter((m) => (m.value === 'reader' && !caps?.nfcReader) || (m.value === 'wifi' && !caps?.wifiBox));
    // Am Desktop gehen alle; fehlt etwas, dann nur in der Vorschau im Browser.
    if (!fehlen.length || __DESK__) return undefined;
    return p?.kind === 'web' ? cardWaysElsewhere(abilitiesOf(p)) : `${DESKTOP_ONLY}: ${fehlen.map((m) => wegName(m, !!p?.mobile)).join(', ')}.`;
  })();
  const gruppe = (sec: ReturnType<typeof abschnitte>[number]) => {
    const titel = ABSCHNITT_TITEL[sec.id] ?? sec.title;
    const zeilen = sec.keys.map((k) => <Einstellung key={k} k={k} />);
    // „Für Bastler“ bleibt zugeklappt: Eltern brauchen nichts davon.
    if (sec.id === 'bastler') return <Group key={sec.id} title={titel}><ExpanderRow title="Zeigen" subtitle={sec.intro} icon="wrench">{zeilen}</ExpanderRow></Group>;
    return <Group key={sec.id} title={titel} desc={sec.id === 'karten' ? wegeFehlen : undefined}>{zeilen}</Group>;
  };
  return (
    <Page titel="Einstellungen" zweispaltig>
      <div class="zwei-spalten">
        <div>{abschnitte().slice(0, 4).map(gruppe)}</div>
        <div>{abschnitte().slice(4).map(gruppe)}<Kopie /><Neues /><Browser /></div>
      </div>
      <Group>
        <Row icon="arrow-counterclockwise" title="Einstellungen zurücksetzen …" subtitle={aenderungen.length ? undefined : 'Schon auf Grundeinstellungen.'} disabled={!aenderungen.length} onClick={() => void zuruecksetzen()} />
        {__DESK__ === 'win' ? <Row icon="info-circle" title="Über Dudelino" chevron onClick={ueber} /> : null}
      </Group>
    </Page>
  );
}

/** Schon offen (Strg+Komma noch einmal, Hauptmenü): nach vorn holen statt eine zweite darüberlegen. */
export function einstellungen() {
  if (seiten.peek().some((s) => s.tag === 'einstellungen')) { popZu('einstellungen'); return; }
  push('Einstellungen', () => <EinstellungenSeite />, 'einstellungen');
}

fotoModus('einstellungen', () => einstellungen());
