// „Inhaltsliste“ (Werkstatt › Drucken): was auf der SD-Karte ist, eine Zeile je Ordner, für den Deckel der Box.
// Vorschau, Drucken (der Druckweg dieser App aus druck.tsx) oder als PDF speichern.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { card, plat } from '../../../src/app/state';
import { buildShelf } from '../../../src/core/tonuino/catalog';
import { contentAbout, contentLayout, contentRows } from '../../../src/features/box/contentList';
import { drawContentSheet, sheetPdf, sheetPng, type ContentSheet } from '../../../src/features/box/contentListPage';
import shantell from '../../../src/assets/fonts/shantell-sans-latin.woff2?url';
import marker from '../../../src/assets/fonts/permanent-marker-latin.woff2?url';
import fira400 from '../../../src/assets/fonts/fira-sans-latin-400-normal.woff2?url';
import fira600 from '../../../src/assets/fonts/fira-sans-latin-600-normal.woff2?url';
import { drucken, kannDrucken } from './druck';
import { dialog, fehlerText, meldung, meldeFehler } from './fenster';
import { fotoModus } from './foto';
import { Dialog, Knopf, Spinner, StatusPage } from './ui';
import './entdecken.css';

// Die Schriften des Blatts (Handschrift, Stempel, Text). Die Bootstrap-Seite lädt sie sonst nirgends.
let schriften: Promise<void> | null = null;
function ladeSchriften(): Promise<void> {
  if (!schriften) {
    const faces: [string, string, string][] = [['Shantell Sans', shantell, '700'], ['Permanent Marker', marker, '400'], ['Fira Sans', fira400, '400'], ['Fira Sans', fira600, '600']];
    schriften = Promise.all(faces.map(async ([family, url, weight]) => {
      if (typeof FontFace === 'undefined') return;
      try { document.fonts.add(await new FontFace(family, `url(${url})`, { weight }).load()); } catch { /* Ohne Datei nimmt das Blatt eine andere Schrift. */ }
    })).then(() => undefined);
  }
  return schriften;
}

/** Dateiname des PDFs. */
const dateiName = (name: string) => `Inhaltsliste ${name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`;

function InhaltslisteDialog({ zu }: { zu: () => void }) {
  const s = card.value;
  const name = s?.catalog?.name ?? s?.volume.label ?? 'TonUINO';
  const rows = useMemo(() => (s?.scan ? contentRows(buildShelf(s.scan, s.catalog ?? null)) : []), [s?.scan, s?.catalog]);
  const layout = contentLayout(rows.length);
  const [blatt, setBlatt] = useState<ContentSheet | null>(null);
  const [bild, setBild] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState<'drucken' | 'pdf' | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let weg = false;
    (async () => {
      await ladeSchriften();
      const b = await drawContentSheet(rows, layout, name, contentAbout(rows, new Date()));
      const png = await sheetPng(b);
      if (weg) return;
      url = URL.createObjectURL(png);
      setBlatt(b);
      setBild(url);
    })().catch((e) => { if (!weg) setFehler(`Vorschau nicht möglich: ${fehlerText(e)}`); });
    return () => { weg = true; if (url) URL.revokeObjectURL(url); };
  }, [rows, name]);

  const druckJetzt = async () => {
    if (!blatt) return;
    setBusy('drucken');
    try {
      await drucken({ name: dateiName(name), page: { widthMm: blatt.widthMm, heightMm: blatt.heightMm }, pages: 1, pdf: () => sheetPdf(blatt), bilder: async () => [await sheetPng(blatt)] });
    } catch (e) { meldeFehler(`Drucken hat nicht geklappt: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const speichern = async () => {
    if (!blatt) return;
    setBusy('pdf');
    try {
      if (await plat().files.save(dateiName(name), await sheetPdf(blatt))) meldung('Inhaltsliste gespeichert. Drucken mit „Tatsächliche Größe“ (100 %).');
    } catch (e) { meldeFehler(`PDF nicht erstellt: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };

  const druckbar = kannDrucken(true);
  const leer = !rows.length;
  return (
    <Dialog titel="Inhaltsliste drucken" zu={zu} groesse="lg"
      footer={leer ? <Knopf onClick={zu}>Schließen</Knopf> : <>
        <Knopf art={druckbar ? undefined : 'suggested'} icon="download" busy={busy === 'pdf'} disabled={!blatt || !!busy} onClick={() => void speichern()}>Als PDF speichern</Knopf>
        {druckbar ? <Knopf art="suggested" icon="printer" busy={busy === 'drucken'} disabled={!blatt || !!busy} onClick={() => void druckJetzt()}>Drucken</Knopf> : null}
      </>}>
      {leer ? <StatusPage compact icon="list-ul" title="Noch nichts auf der SD-Karte" /> : <>
        <p class="dim-label">
          {layout.sheet === 'a5x2'
            ? 'Zwei Listen auf einem A4-Blatt, in der Mitte durchschneiden.'
            : 'Eine Liste auf einem ganzen A4-Blatt.'}
        </p>
        <div class={`inhalt-vorschau${layout.sheet === 'a5x2' ? ' quer' : ''}`}>
          {fehler ? <p class="text-danger-adw m-3">{fehler}</p> : bild ? <img src={bild} alt="Vorschau der Inhaltsliste" /> : <Spinner gross />}
        </div>
      </>}
    </Dialog>
  );
}

/** Die Inhaltsliste der eingelegten Karte. */
export function inhaltsliste() {
  if (!card.peek()?.scan) { meldung('Keine SD-Karte geöffnet.'); return; }
  void dialog((zu) => <InhaltslisteDialog zu={() => zu()} />, { karte: card.peek()?.volume.access !== 'snapshot' });
}

fotoModus('inhaltsliste', () => inhaltsliste());
