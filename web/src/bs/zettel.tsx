// Für Bastler: Tastenzettel (ManualTool) und Tasten-Sticker (KeyStickerTool), wie zettel.ts der Linux-App.
// Was die Box über USB verraten hat (Box-Logbuch), steht als „automatisch erkannt“ dabei.
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { catalog, plat, profile } from '../../../src/app/state';
import { manualSections, shortcutKeys } from '../../../src/core/tonuino/manual';
import { manualAbout, manualFacts, manualTitle, type ManualChoice } from '../../../src/features/manual/manualbox';
import { extras } from '../../../src/features/cards/items';
import { knownBuild } from '../../../src/features/workshop/boxbuild';
import { logSession } from '../../../src/features/workshop/logsession';
import { fillSheet, keyStickers, sheetSets, type ThreeKeyMarks } from '../../../src/core/stickers/keysymbols';
import { isIdentityCalibration } from '../../../src/core/stickers/calibration';
import { getTemplate } from '../../../src/core/stickers/templates';
import { canvasToBlob } from '../../../src/core/stickers/image';
import { calibrationFor } from '../../../src/features/stickers/design';
import { KEY_COLORS, renderKeySticker, type KeyColor } from '../../../src/features/stickers/keystickers';
import { fehlerText, meldeFehler, meldung, push, zeigeWerkzeug } from './fenster';
import { fotoModus } from './foto';
import { ComboRow, EntryRow, ExpanderRow, Group, Knopf, Page } from './ui';
import { drucken, kannDrucken } from './druck';
import './sticker.css';

const ERKANNT = 'Automatisch erkannt';
const nicht = () => <>Nicht automatisch erkannt. <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => zeigeWerkzeug('logbuch')}>Box-Logbuch</button></>;

/** Die Seite: links die Fragen, rechts die Vorschau; schmal untereinander. */
function ZweiSpalten({ links, rechts }: { links: ComponentChildren; rechts: ComponentChildren }) {
  return (
    <div class="scroller">
      <div class="zettel-seite">
        <div class="min-w-0">{links}</div>
        <div class="zettel-vorschau min-w-0">{rechts}</div>
      </div>
    </div>
  );
}

/**
 * Drucken (lila) und „Als PDF speichern“; im Browser ohne Bilder nur Speichern, dann ist das lila. In einer festen
 * Fußleiste wie knoepfe() in zettel.ts der Linux-App: auch bei wenig Höhe (Handy quer) ohne Rollen zu sehen.
 */
function Knoepfe({ druckt, drucken: d, speichern, busy, was }: { druckt: boolean; drucken: () => void; speichern: () => void; busy: 'pdf' | 'print' | null; was: string }) {
  return (
    <div class="seiten-fuss fuss-sicher">
      <Knopf art={druckt ? 'default' : 'suggested'} pill busy={busy === 'pdf'} disabled={!!busy} onClick={speichern}>Als PDF speichern</Knopf>
      {druckt ? <Knopf art="suggested" pill icon="printer" busy={busy === 'print'} disabled={!!busy} onClick={d}>{was}</Knopf> : null}
    </div>
  );
}

// ---------- Tastenzettel ----------

export function tastenzettel() {
  // Named like „Tasten-Sticker“: in the browser the only button saves a PDF, so the page does not promise printing.
  push('Tastenzettel', () => <Tastenzettel />);
}

function Tastenzettel() {
  void logSession.revision.value;
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const [wahl, setWahl] = useState<ManualChoice>({});
  const [kurz, setKurz] = useState<Partial<Record<1 | 2 | 3 | 4, string>>>({});
  const [kontakt, setKontakt] = useState('');
  const [busy, setBusy] = useState<'pdf' | 'print' | null>(null);
  const fakten = manualFacts({ info, profile: profile.value, build: knownBuild.value, specials: extras.value, choice: wahl });
  const box = { ...fakten.box, shortcuts: kurz };
  const teile = manualSections(box);
  const titel = manualTitle(catalog.value?.name);
  const ueber = manualAbout(box);
  const tasten = shortcutKeys(box.profile, box.buttons);
  const pdf = async () => { const { manualPdf } = await import('../../../src/features/manual/manualpdf'); return manualPdf(teile, { title: titel, about: ueber, contact: kontakt }); };
  // Im Browser bräuchte der Druckdialog die Karte als Bild: dort bleibt das PDF der Weg.
  const druckt = kannDrucken(false);
  const speichern = async () => {
    setBusy('pdf');
    try { if (await plat().files.save('Tastenzettel.pdf', await pdf())) meldung('Tastenzettel gespeichert.'); }
    catch (e) { meldeFehler(`PDF lässt sich nicht erstellen: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const druckeJetzt = async () => {
    setBusy('print');
    try { await drucken({ name: 'Tastenzettel.pdf', page: { widthMm: 297, heightMm: 210 }, pages: 1, pdf }); }
    catch (e) { meldeFehler(`Drucken hat nicht geklappt: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const ordnerNamen = Object.values(catalog.value?.folders ?? {}).map((f) => f.title);
  const links = (
    <>
      <Group title="Box" desc={fakten.detected.has('profile') && fakten.detected.has('buttons') ? undefined : nicht()}>
        <ComboRow title="Firmware" subtitle={fakten.detected.has('profile') ? ERKANNT : undefined} value={box.profile} options={[{ value: 'tng', label: 'TonUINO TNG' }, { value: 'classic21', label: 'TonUINO 2.1' }]} onChange={(p) => setWahl({ ...wahl, profile: p, shortPressVolume: undefined })} />
        <ComboRow title="Tasten" subtitle={fakten.detected.has('buttons') ? ERKANNT : undefined} value={box.buttons} options={[{ value: 3, label: '3 Tasten' }, { value: 5, label: '5 Tasten' }]} onChange={(b) => setWahl({ ...wahl, buttons: b as 3 | 5, shortPressVolume: undefined })} />
        {/* Mit 5 Tasten nur, wo sich die Tasten tauschen lassen (TNG ab 26.10.2026 und 2.1). */}
        {fakten.invertWorks ? (
          <ComboRow title={box.buttons === 5 ? 'Vor und Zurück' : 'Kurz drücken'} subtitle={fakten.detected.has('shortPressVolume') ? ERKANNT : wahl.shortPressVolume === undefined ? 'Wie ab Werk' : undefined} value={box.shortPressVolume ? 'v' : 's'} options={[{ value: 'v', label: 'Lauter und leiser' }, { value: 's', label: 'Nächster Titel' }]} onChange={(v) => setWahl({ ...wahl, shortPressVolume: v === 'v' })} />
        ) : null}
      </Group>
      <Group>
        <ExpanderRow title="Kurzwahlen eintragen">
          {([1, 2, 3, 4] as const).map((slot) => (
            <EntryRow key={slot} title={slot === 4 ? tasten[4] : `${tasten[slot]}, wenn nichts läuft`} value={kurz[slot] ?? ''} placeholder={ordnerNamen[slot - 1] ? `z. B. ${ordnerNamen[slot - 1]}` : undefined} onInput={(v) => setKurz({ ...kurz, [slot]: v })} />
          ))}
        </ExpanderRow>
        <EntryRow title="Fragen an (z. B. Onkel Tom, 0170 …)" value={kontakt} maxLength={100} onInput={setKontakt} />
      </Group>
    </>
  );
  const rechts = (
    <>
      <div class="zettel-karte" aria-label="Vorschau des Tastenzettels">
        <div class="title-3 mb-1">{titel}</div>
        <div class="small mb-1" style={{ color: '#555' }}>{ueber}</div>
        {teile.map((s) => (
          <section key={s.title}>
            <h3>{s.title}</h3>
            <dl>{s.rows.map((r) => [<dt key={`t${r.what}`}>{r.what}</dt>, <dd key={`d${r.what}`}>{r.does}</dd>])}</dl>
          </section>
        ))}
        <div class="mt-3 small">Fragen? {kontakt.trim() || '_______________'}</div>
      </div>
      <p class="caption dim-label text-center mt-2">Zwei Zettel pro A4-Blatt, in der Mitte durchschneiden.</p>
    </>
  );
  return <Page titel="Tastenzettel" ohneScroll unten={<Knoepfe was="Tastenzettel drucken" druckt={druckt} drucken={druckeJetzt} speichern={speichern} busy={busy} />}><ZweiSpalten links={links} rechts={rechts} /></Page>;
}

// ---------- Tasten-Sticker ----------

const FARBEN = Object.keys(KEY_COLORS) as KeyColor[];

export function tastenSticker() {
  push('Tasten-Sticker', () => <TastenSticker />);
}

function TastenSticker() {
  void logSession.revision.value;
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const [wahl, setWahl] = useState<ManualChoice>({});
  const [groesse, setGroesse] = useState<'round-30' | 'round-25'>('round-30');
  const [farbe, setFarbe] = useState<KeyColor>('white');
  const [zeichen, setZeichen] = useState<ThreeKeyMarks>('both');
  const [busy, setBusy] = useState<'pdf' | 'print' | null>(null);
  const [bilder, setBilder] = useState<{ einzeln: { url: string; key: string }[]; blatt: string } | null>(null);
  const fakten = manualFacts({ info, profile: profile.value, build: knownBuild.value, choice: wahl });
  const box = fakten.box;
  const template = getTemplate(groesse)!;
  const satz = keyStickers(box.buttons, { marks: zeichen, shortPressVolume: box.shortPressVolume });
  const stickers = fillSheet(satz, template.grid);
  const { sets, spare } = sheetSets(satz.length, template.grid);
  const calibration = calibrationFor(template.id);
  const blatt = { template, stickers, color: farbe, calibration };
  const schluessel = JSON.stringify([groesse, farbe, zeichen, box.buttons, box.shortPressVolume]);
  useEffect(() => {
    let an = true;
    const urls: string[] = [];
    void (async () => {
      try {
        const { keySheetPicture } = await import('../../../src/features/stickers/keystickers');
        const k = (96 * 2) / template.label.widthMm;
        const einzeln = await Promise.all(satz.map(async (s) => ({ url: URL.createObjectURL(await canvasToBlob(renderKeySticker(s.mark, template, farbe, k, 0), 'image/png')), key: s.key })));
        const ganz = URL.createObjectURL(await keySheetPicture(blatt));
        urls.push(...einzeln.map((e) => e.url), ganz);
        if (an) setBilder({ einzeln, blatt: ganz });
        else urls.forEach((u) => URL.revokeObjectURL(u));
      } catch (e) { console.error('tastensticker', e); }
    })();
    return () => { an = false; setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000); };
  }, [schluessel]);
  const pdf = async () => (await import('../../../src/features/stickers/keystickers')).keySheetPdf(blatt);
  const druckt = kannDrucken(true);
  const speichern = async () => {
    setBusy('pdf');
    try { if (await plat().files.save('Tasten-Sticker.pdf', await pdf())) meldung('Tasten-Sticker gespeichert. Druckgröße: „Tatsächliche Größe“ (100 %).'); }
    catch (e) { meldeFehler(`PDF lässt sich nicht erstellen: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const druckeJetzt = async () => {
    setBusy('print');
    try {
      const { keySheetPicture } = await import('../../../src/features/stickers/keystickers');
      await drucken({ name: 'Tasten-Sticker.pdf', page: template.page, pages: 1, pdf, bilder: async () => [await keySheetPicture(blatt, 300)] });
    } catch (e) { meldeFehler(`Drucken hat nicht geklappt: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const kurzWort = box.shortPressVolume ? 'lauter' : 'zum nächsten Titel';
  const links = (
    <>
      <Group title="Box" desc={fakten.detected.has('buttons') ? undefined : nicht()}>
        <ComboRow title="Tasten" subtitle={fakten.detected.has('buttons') ? ERKANNT : undefined} value={box.buttons} options={[{ value: 3, label: '3 Tasten' }, { value: 5, label: '5 Tasten' }]} onChange={(b) => setWahl({ ...wahl, buttons: b as 3 | 5, shortPressVolume: undefined })} />
        <ComboRow title="Größe" subtitle="Etwas kleiner als die Taste" value={groesse} options={[{ value: 'round-25', label: 'Ø 25 mm' }, { value: 'round-30', label: 'Ø 30 mm' }]} onChange={setGroesse} />
        <ComboRow title="Farbe" value={farbe} options={FARBEN.map((f) => ({ value: f, label: KEY_COLORS[f].name }))} onChange={setFarbe} />
        {box.buttons === 3 ? (
          <ComboRow title="Zeichen auf Vor und Zurück" subtitle={zeichen === 'both' ? `Kurz ${kurzWort} groß, lang klein darunter` : undefined} value={zeichen} options={[{ value: 'both', label: 'Beides' }, { value: 'skip', label: 'Vor und zurück' }, { value: 'volume', label: 'Lauter und leiser' }]} onChange={setZeichen} />
        ) : null}
      </Group>
    </>
  );
  const rechts = (
    <Group title="Blatt" desc={`${sets} ${sets === 1 ? 'Satz' : 'Sätze'} pro Blatt${spare ? ` und ${spare === 1 ? 'ein Sticker' : `${spare} Sticker`} extra` : ''}.${isIdentityCalibration(calibration) ? '' : ' Mit Ausgleich aus „Drucker ausrichten“.'}`} ohneListe>
      {bilder ? (
        <>
          <div class="tasten-satz">
            {bilder.einzeln.map((b, i) => <figure key={i}><img src={b.url} alt="" /><figcaption class="caption dim-label">{b.key}</figcaption></figure>)}
          </div>
          <img class="tasten-blatt" src={bilder.blatt} alt="Das ganze Blatt mit den Tasten-Stickern" />
        </>
      ) : null}
    </Group>
  );
  return <Page titel="Tasten-Sticker" ohneScroll unten={<Knoepfe was="Tasten-Sticker drucken" druckt={druckt} drucken={druckeJetzt} speichern={speichern} busy={busy} />}><ZweiSpalten links={links} rechts={rechts} /></Page>;
}

fotoModus('tastenzettel', () => tastenzettel());
fotoModus('tastensticker', () => tastenSticker());
