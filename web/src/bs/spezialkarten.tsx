// Spezialkarten (Modifikationskarten, Admin-Karte, „Nochmal“) wie spezialkarten.ts der Linux-App und SpecialCardDialog.tsx
//: eine Seite mit den Karten, die schon in der Liste stehen (einrichten, entfernen), und „Spezialkarte hinzufügen“.
import { useEffect, useState } from 'preact/hooks';
import { profile, releaseDecision } from '../../../src/app/state';
import type { CardData } from '../../../src/core/tonuino/card';
import { adminCard, DANCE_PAUSES, MODIFIER_HOWTO, modeByCode, modifierCard, modifierHints, modifierNeeds, modifiersFor, modifierUnsupportedFor, SLEEP_MINUTES, sleepMaxMinutes, type ModifierSymbol } from '../../../src/core/tonuino/modes';
import { sleepMinutesProblem } from '../../../src/core/tonuino/cardedit';
import type { TngRelease } from '../../../src/core/tonuino/boxguide';
import { addExtraCard, alreadyListedNote, cardItems, extraLabel, extras, isFolderExtra, removeExtraCard, sameCard, type CardItem } from '../../../src/features/cards/items';
import { brauchtKarte, dialog, fehlerText, meldeFehler, meldung, nachladen, push, schmal } from './fenster';
import { fotoModus } from './foto';
import './karte.css';
import { CheckRow, ComboRow, Dialog, Group, Icon, Knopf, Page, Row, SpinRow, StatusPage, SwitchRow } from './ui';

/** Die Symbole der Karten aus Bootstrap Icons. */
export const SYMBOL: Record<ModifierSymbol, string> = {
  moon: 'moon', 'music-pause': 'person-arms-up', 'flame-water-wind': 'fire', baby: 'emoji-smile', school: 'mortarboard', 'repeat-1': 'repeat-1',
  bluetooth: 'bluetooth', 'list-music': 'music-note-list', pause: 'pause-circle', power: 'power', infinity: 'infinity', lock: 'lock', shield: 'shield',
};

/** Das Symbol zu einer Spezialkarte (Admin: Schlüssel, „Nochmal“: Pfeil zurück). */
export function symbolVon(d: CardData): string {
  if (d.folder === 0 && d.mode === 255) return 'key';
  if (d.folder === 0) {
    const m = modifiersFor(profile.value).find((x) => x.code === d.mode) ?? modifiersFor('tng').find((x) => x.code === d.mode);
    return m ? SYMBOL[m.symbol] : 'question-circle';
  }
  return 'arrow-counterclockwise';
}

interface Option { id: string; name: string; tagline: string; icon: string; params: 'none' | 'sleep' | 'dancePause'; hints?: string[]; needs?: string; unsupported?: string; build: (sp: number) => CardData }

function optionen(prof: 'tng' | 'classic21', release: TngRelease) {
  const mods: Option[] = modifiersFor(prof).map((m) => ({
    id: `m${m.code}`, name: m.name, tagline: m.tagline, icon: SYMBOL[m.symbol] ?? 'star', params: m.params,
    hints: modifierHints(m.code, prof), needs: modifierNeeds(m, release), unsupported: prof === 'tng' ? modifierUnsupportedFor(m, release) : undefined, build: (sp: number) => modifierCard(m.code, sp),
  }));
  const extra: Option[] = [{ id: 'admin', name: 'Admin-Karte', tagline: 'Öffnet das Admin-Menü der Box, auch wenn es gesperrt ist.', icon: 'key', params: 'none', build: () => adminCard() }];
  if (prof === 'tng') {
    const again = modeByCode(11)!;
    extra.push({ id: 'again', name: again.name, tagline: again.tagline, icon: 'arrow-counterclockwise', params: 'none', build: () => ({ folder: 0xff, mode: 11, special: 0, special2: 0 }) });
  }
  return { mods, extra };
}

const gross = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const wasSieTut = (it: CardItem) => gross(it.description.replace(/^[^:]+:\s*/, ''));

/** Ohne SD-Karte hinzugefügte Karten behält der Browser, bis eine offen ist: wie „Sticker drucken“ (sheetStore.ts), auch wenn das nie offen war. */
export const behalteOhneKarte = () => void import('../../../src/features/stickers/sheetStore').then((m) => m.restoreSheet()).catch(() => undefined);

// ====================================================================== die Seite

function SpezialSeite() {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  useEffect(behalteOhneKarte, []);
  const items = cardItems.value.filter((it) => it.extra && !isFolderExtra(it.data));
  // Noch keine: ein Bild mit Symbol und der Knopf darunter (wie die Linux-App). Sonst ohne Gruppentitel: „Spezialkarten“
  // steht schon oben. Ein Symbol je Sache, kein Funkeln.
  if (!items.length) {
    return (
      <Page titel="Spezialkarten">
        <StatusPage icon="star" title="Noch keine Spezialkarten">
          <Knopf art="suggested" pill icon="plus-lg" onClick={() => spezialkarteDialog()}>Spezialkarte hinzufügen …</Knopf>
        </StatusPage>
      </Page>
    );
  }
  return (
    <Page titel="Spezialkarten"><div class="bs-karte">
      <Group>
        {items.map((it) => (
          <Row key={it.key} icon={symbolVon(it.data)} title={it.title}
            subtitle={<>{wasSieTut(it)}{it.unsupported ?? it.needs ? <span class="d-block text-warning-adw">{it.unsupported ?? it.needs}</span> : null}{it.problems.map((p) => <span key={p} class="d-block text-warning-adw">{p}</span>)}</>}
            suffix={
              <>
                <Knopf pill onClick={() => void nachladen(() => import('./karte')).then((m) => m?.karteEinrichten(undefined, undefined, { data: it.data, label: it.title }))}>Einrichten</Knopf>
                <Knopf art="flat" icon="trash3" label="Aus der Liste nehmen" onClick={() => removeExtraCard(it.extra!.id).catch((e) => meldeFehler(`Nicht entfernt: ${fehlerText(e)}`))} />
              </>
            } />
        ))}
      </Group>
      <Knopf art="suggested" pill icon="plus-lg" onClick={() => spezialkarteDialog()}>Spezialkarte hinzufügen …</Knopf>
    </div></Page>
  );
}

export function spezialkarten() {
  push('Spezialkarten', () => <SpezialSeite />, 'spezialkarten');
}

// ====================================================================== Spezialkarte hinzufügen

/** The card a caller of spezialkarteDialog gets back: as it stands in the list. */
type Gewaehlt = { data: CardData; label: string };

/**
 * „Spezialkarte hinzufügen“: eine wählen, ihre Einstellung, in die Liste. With `danach` ("Karte einrichten" › "Andere
 * Karte") the chosen card goes back to the caller; one that is in the list already is taken from there.
 */
export function spezialkarteDialog(danach?: (k: Gewaehlt) => void) {
  return dialog((zu) => <SpezialDialog zu={zu} danach={danach} />);
}

function SpezialDialog({ zu, danach }: { zu: () => void; danach?: (k: Gewaehlt) => void }) {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  useEffect(behalteOhneKarte, []);
  const prof = profile.value;
  const { mods, extra } = optionen(prof, releaseDecision.value.release);
  const [pick, setPick] = useState<Option>(mods[0] ?? extra[0]);
  const [minutes, setMinutes] = useState(15);
  const [own, setOwn] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [pause, setPause] = useState(0);
  const [busy, setBusy] = useState(false);
  // Auf dem Handy erst die Liste, dann die Karte (wie Adw.NavigationSplitView).
  const [rechts, setRechts] = useState(false);
  const eng = schmal.value;

  const typed = own ?? minutes;
  const problem = pick.params === 'sleep' && own !== null ? sleepMinutesProblem(typed, prof) : undefined;
  const sp = pick.params === 'sleep' ? (problem ? 15 : typed) + (atEnd && prof === 'tng' ? 0x80 : 0) : pick.params === 'dancePause' && prof === 'tng' ? pause : 0;
  const data = pick.build(sp);
  const listed = extras.value.find((x) => sameCard(x, data));
  const listedItem = listed ? cardItems.value.find((i) => i.extra?.id === listed.id) : undefined;
  const nehmen = danach && listedItem && !problem ? () => { zu(); danach({ data: listedItem.data, label: listedItem.title }); } : undefined;
  const howto = pick.id.startsWith('m') ? MODIFIER_HOWTO : pick.id === 'admin' ? 'Gut aufheben, wo die Kinder nicht drankommen.' : '';

  const hinzu = async () => {
    setBusy(true);
    try {
      const label = extraLabel(data, prof);
      await addExtraCard(data, label);
      zu();
      meldung(`${pick.name} steht in der Liste.`);
      danach?.({ data, label });
    } catch (e) { meldeFehler(`Karte nicht hinzugefügt: ${fehlerText(e)}`); setBusy(false); }
  };

  // Auf dem Handy führt jede Zeile zur Karte (Pfeil); ein schon gewählter Auswahlpunkt ließe sich dort nicht antippen.
  const radio = (o: Option) => (eng ? (
    <Row key={o.id} icon={o.icon} title={o.name} chevron onClick={() => { setPick(o); setRechts(true); }} />
  ) : (
    <CheckRow key={o.id} radio name="bs-spezial" checked={o.id === pick.id} onChange={() => setPick(o)}
      title={<span class="d-flex align-items-center gap-2"><Icon name={o.icon} class="dim-label" />{o.name}</span>} />
  ));
  const links = (
    <>
      <Group title="Modifikationskarten">{mods.map(radio)}</Group>
      <Group title="Weitere Karten">{extra.map(radio)}</Group>
    </>
  );
  const karte = (
    <>
      <Group title={<span class="d-flex align-items-center gap-2"><Icon name={pick.icon} />{pick.name}</span>} desc={pick.tagline} ohneListe={!(pick.unsupported ?? pick.needs ?? listed)}>
        {pick.unsupported ? <Row icon="exclamation-octagon" iconTone="danger" title={pick.unsupported} /> : pick.needs ? <Row icon="exclamation-triangle" iconTone="warning" title={pick.needs} /> : null}
        {listed ? <Row icon={nehmen ? 'info-circle' : 'exclamation-triangle'} iconTone={nehmen ? undefined : 'warning'} title={alreadyListedNote(listed, prof, !nehmen)} /> : null}
      </Group>
      {pick.params === 'sleep' ? (
        <Group title={prof === 'tng' ? 'Ausschalten nach' : 'Anhalten nach'}>
          <ComboRow title="Minuten" value={own === null ? minutes : -1} options={[...SLEEP_MINUTES.map((m) => ({ value: m as number, label: `${m} Min.` })), { value: -1, label: 'Andere' }]}
            onChange={(m) => (m === -1 ? setOwn(minutes) : (setOwn(null), setMinutes(m)))} />
          {own !== null ? <SpinRow title="Eigene Zahl" subtitle={problem ?? `Jede Zahl von 1 bis ${sleepMaxMinutes(prof)}.`} value={own} min={1} max={sleepMaxMinutes(prof)} onChange={setOwn} einheit="Min." /> : null}
          {prof === 'tng' ? <SwitchRow title="Erst am Ende des Titels ausschalten" subtitle="Kein Abbruch mitten im Satz." checked={atEnd} onChange={setAtEnd} />
            : <Row title="Mit TonUINO 2.1 hält die Box nur an. Aus geht sie mit dem Standby-Timer." titleClass="dim-label" />}
        </Group>
      ) : null}
      {pick.params === 'dancePause' && prof === 'tng' ? (
        <Group title="Spielzeit zwischen den Pausen">
          <ComboRow title="Dauer" value={pause} options={DANCE_PAUSES.map((p, i) => ({ value: i, label: p }))} onChange={setPause} />
        </Group>
      ) : null}
      {howto ? <p class="dim-label mb-0">{howto}</p> : null}
      {pick.hints?.map((h) => <p key={h} class="dim-label mb-0 mt-2">{h}</p>)}
    </>
  );
  const fuss = <><Knopf onClick={zu}>Abbrechen</Knopf>{nehmen ? <Knopf art="suggested" onClick={nehmen}>Diese Karte nehmen</Knopf> : <Knopf art="suggested" busy={busy} disabled={!!listed || !!problem} onClick={hinzu}>Hinzufügen</Knopf>}</>;
  if (eng) {
    return (
      <Dialog titel={rechts ? pick.name : 'Spezialkarte hinzufügen'} zu={zu} start={rechts ? <Knopf art="flat" icon="chevron-left" label="Zurück zur Liste" onClick={() => setRechts(false)} /> : undefined} footer={rechts ? fuss : undefined}><div class="bs-karte">
        {rechts ? karte : links}
      </div></Dialog>
    );
  }
  return (
    <Dialog titel="Spezialkarte hinzufügen" zu={zu} groesse="lg" footer={fuss}><div class="bs-karte">
      <div class="row g-4">
        <div class="col-5">{links}</div>
        <div class="col-7">{karte}</div>
      </div>
    </div></Dialog>
  );
}

fotoModus('spezial', (a) => { spezialkarten(); if (a === 'neu') void spezialkarteDialog(); });
