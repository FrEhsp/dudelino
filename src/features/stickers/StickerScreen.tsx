/**
 * „Sticker drucken“ (0.6, 06-entwuerfe 3-sticker-*): the sheet as big as the
 * window allows, three questions beside it, and „Drucken“. The folders that
 * never got a sticker are chosen to begin with; a click on an empty field of
 * the sheet marks it as used up, so printing starts behind it. Everything
 * else (text, logo, backs, calibration, own pictures …) stays on the full
 * sticker page under „Alle Einstellungen …“, with the same choices.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { StickerStyle } from '../../core/stickers/layout';
import { slotsPerSheet } from '../../core/stickers/slots';
import { Button } from '../../ui/components/controls';
import { Dialog } from '../../ui/components/Dialog';
import { Screen } from '../../ui/components/Schlank';
import { toastError, toastSaved } from '../../ui/components/Toast';
import { useMedia } from '../../ui/useMedia';
import { plural } from '../../app/format';
import { routeToHash } from '../../app/router';
import { card, catalog, coverUrlFor, plat, settings, shownMemory } from '../../app/state';
import { usePageShown } from '../../app/pageAlive';
import { cardItems, isSelected, selectAll, type CardItem } from '../cards/items';
import { SpecialCardDialog } from '../cards/SpecialCardDialog';
import { WordCardDialog } from './WordCardDialog';
import type { BulkTarget } from '../../core/stickers/bulkcover';
import { BulkCoverDialog, useCoverless } from './BulkCoverDialog';
import { autoCovers, openProposals } from '../covers/autoCoverState';
import { ProposalsDialog } from '../covers/CoverOffer';
import { CalibrationDialog } from './CalibrationDialog';
import { PrinterSetupDialog, printerLine } from './PrinterSetupDialog';
import { CustomSizeDialog } from './CustomSizeDialog';
import { isWordSticker, looseStickers, measurePictures, removeFromSheet, setLooseSelected, stickerItems, type StickerItem } from './content';
import { restoreLooseStickers } from './looseStore';
import { loadPrinted, markPrinted, neverPrinted, printedRecord } from './printedStore';
import { calibration, design, loadLogoImage, logoImage, printOptions, template, toggleUsedSlot, updateDesign, usedSlots } from './design';
import { loadAllTitleFaces } from './fonts';
import { buildPdf, buildPhotoSheets, buildZip, type Progress as JobProgress, type RenderSetup, type SheetSetup } from './pipeline';
import { canPrint, printDocument } from './print';
import { SheetPreview } from './Preview';
import { ZoomBox } from '../../ui/components/ZoomBox';
import { StickerEditDialog } from './StickerEditDialog';
import { StickerBild } from './StickerBild';
import { backMode } from './backside';
import { placeSticker, placement, printPins, resetPlacement } from './placement';
import { keyHint, type CarryVia } from './sheetMove';
import { BackChoice, cardSample, fileBase, LookMore, LooseCoverDialog, MarginField, PaperMore, PickDialog, pickImages, RemoveLooseDialog, SAMPLE, TextChecks } from './StickerPage';
import { chosenLine, paperName, sheetLine } from './summary';
import '../../ui/styles/stickers.css';

/** The four looks as small real stickers, „Kassette“ first (Frank, 27.10.2026). */
const LOOKS: { id: StickerStyle; name: string }[] = [
  { id: 'tape', name: 'Kassette' },
  { id: 'blur', name: 'Klassisch' },
  { id: 'bild', name: 'Bildkarte' },
  { id: 'full', name: 'Vollbild' },
];

/** Cards whose folders were chosen here once already: the choice is the user's after that. */
const preselected = new Set<string>();

/** As the rule for a low window in schlank.css (.schirm-sticker). */
const LOW_QUERY = '(min-width: 901px) and (max-height: 940px)';
/** A low window under 1000 px wide: the four looks a little smaller, to stand in one row all the same. */
const NARROW_QUERY = '(max-width: 999px)';

/*
 * One column on a phone (the questions, then the sheet, the button fixed at the foot) up to 700 px; from
 * 701 px the questions stand left of the sheet as on a computer (prototype; prototyp.css lays out 701–900 px).
 */
const ONE_COLUMN_QUERY = '(max-width: 700px)';

export function StickerScreen() {
  const items = stickerItems.value;
  const t = template.value;
  const d = design.value;
  const print = printOptions.value;
  const logo = logoImage.value;
  const used = usedSlots.value;
  const backs = backMode.value;
  const setup: RenderSetup = useMemo(() => ({ design: d, template: t, bleedMm: print.bleedMm, marginMm: print.marginMm, logo, back: backs }), [d, t, print.bleedMm, print.marginMm, logo, backs]);
  const perSheet = slotsPerSheet(t);
  const { pages } = placement.value;
  const [sheet, setSheet] = useState(0);
  const phone = useMedia(ONE_COLUMN_QUERY);
  // A laptop's low window: the four looks in one row beside a wider column (schlank.css, Prüfrunde 1 B2).
  const low = useMedia(LOW_QUERY);
  const narrow = useMedia(NARROW_QUERY);
  const [editing, setEditing] = useState<StickerItem | null>(null);
  const [picking, setPicking] = useState(false);
  const [paper, setPaper] = useState(false);
  const [folded, setFolded] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  // „Drucker einrichten“ (0.7): the white strip per printer and paper, entered directly.
  const [printerSetup, setPrinterSetup] = useState(false);
  const [ownSize, setOwnSize] = useState(false);
  const [addSpecial, setAddSpecial] = useState(false);
  const [addWord, setAddWord] = useState(false);
  const [searchCover, setSearchCover] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [findCovers, setFindCovers] = useState<readonly BulkTarget[] | null>(null);
  const [askCovers, setAskCovers] = useState<{ targets: readonly BulkTarget[]; save: () => void; printing: boolean } | null>(null);
  const [coverAsked, setCoverAsked] = useState(false);
  const [proposals, setProposals] = useState<{ folders: readonly number[]; rest: readonly BulkTarget[] } | null>(null);
  const [job, setJob] = useState<(JobProgress & { label: string }) | null>(null);
  const coverless = useCoverless();
  const photo = t.output === 'jpeg';
  const images = t.output === 'images';

  useEffect(() => {
    void loadLogoImage();
    void loadAllTitleFaces();
    void restoreLooseStickers();
    void loadPrinted();
  }, []);
  useEffect(() => setSheet((s) => Math.min(s, Math.max(0, pages.length - 1))), [pages.length]);
  useEffect(() => void measurePictures(items), [items]);
  usePreselect();

  const run = async (label: string, work: (progress: (p: JobProgress) => void) => Promise<void>, failed = 'Speichern hat nicht geklappt') => {
    setJob({ label, done: 0, total: items.length });
    try {
      await work((p) => setJob({ label, ...p }));
    } catch (e) {
      toastError(failed, e);
    } finally {
      setJob(null);
    }
  };
  const sheetSetup = (): SheetSetup => ({
    ...setup,
    usedSlots: used,
    pins: printPins.value,
    calibration: calibration.value,
    cutMarks: print.cutMarks,
    cutLines: print.cutLines,
    title: catalog.value?.name ? `Sticker für ${catalog.value.name}` : 'TonUINO-Sticker',
    back: backs,
  });
  const base = fileBase(catalog.value?.name, t);
  const printedNow = () => markPrinted(catalog.value?.id, cardItems.value.filter(isSelected));
  const sendToPrinter = (s: SheetSetup, progress: (p: JobProgress) => void) =>
    printDocument(plat(), {
      name: `${base}.pdf`,
      page: setup.template.page,
      twoSided: !!s.back && s.back !== 'none',
      pages: pages.length * (s.back && s.back !== 'none' ? 2 : 1),
      pdf: () => buildPdf(items, s, progress),
      pictures: () => buildPhotoSheets(items, s, progress),
    });
  // The same three ways out as on the full sticker page, with the same words.
  const savePrint = () =>
    run('Sticker werden gezeichnet', async (progress) => {
      if (images) {
        const zip = await buildZip(items, setup, progress);
        if (await plat().files.save(`${base}.zip`, zip)) {
          printedNow();
          toastSaved('Bilder gespeichert', 'Entpacke die ZIP-Datei und lade die Bilder beim Fotoservice als Fotosticker hoch.');
        }
      } else if (photo) {
        const sheets = await buildPhotoSheets(items, sheetSetup(), progress);
        let saved = 0;
        for (const [i, blob] of sheets.entries()) if (await plat().files.save(sheets.length > 1 ? `${base} Blatt ${i + 1}.jpg` : `${base}.jpg`, blob)) saved++;
        if (saved) {
          printedNow();
          toastSaved(saved > 1 ? `${saved} Bilder gespeichert` : 'Bild gespeichert', 'Bestelle es als Abzug in 13 × 18 cm, ohne Rand.');
        }
      } else {
        const pdf = await buildPdf(items, sheetSetup(), progress);
        if (await plat().files.save(`${base}.pdf`, pdf)) {
          printedNow();
          toastSaved('PDF gespeichert', 'Drucke mit „Tatsächliche Größe“ (100 %), nicht „An Seite anpassen“.');
        }
      }
    });
  const printNow = () =>
    run(
      'Sticker werden gezeichnet',
      async (progress) => {
        if (!(await sendToPrinter(sheetSetup(), progress))) return;
        printedNow();
      },
      'Drucken hat nicht geklappt',
    );
  const coverLineInView = () =>
    [...document.querySelectorAll('.ohne-cover')].some((e) => {
      const r = e.getBoundingClientRect();
      return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
    });
  /** Saves, unless chosen folders have no cover yet: then it asks first (once). */
  const askingCovers = (save: () => void, printing = false) => () => {
    const bare = new Set(items.filter((i) => i.folder !== undefined && !i.picture).map((i) => i.folder));
    const targets = coverless.filter((c) => bare.has(c.folder));
    // The page line „… noch kein Cover“ in view already said it: no second ask (B15).
    if (coverAsked || !targets.length || coverLineInView()) return save();
    setCoverAsked(true);
    setAskCovers({ targets, save, printing });
  };

  const printsHere = !images && !photo && canPrint(plat());
  const none = !items.length || !!job;
  // A folder's sticker shows a style best; a word card or a loose picture only if there is nothing else.
  // A sticker in hand: the line under the print buttons says how to put it down (sheetMove.ts).
  const [carrying, setCarrying] = useState<CarryVia | null>(null);
  const sample = items.find((i) => i.folder !== undefined) ?? items[0] ?? cardSample() ?? SAMPLE;

  const big = (
    <SheetArea
      setup={setup}
      pages={pages}
      sheet={sheet}
      used={used}
      perSheet={perSheet}
      images={images}
      onSheet={setSheet}
      onCarry={setCarrying}
      onEdit={setEditing}
      emptyActions={[
        { label: card.value || cardItems.value.length ? 'Ordner wählen' : 'Bilder wählen', onClick: () => (card.value || cardItems.value.length ? setPicking(true) : void pickImages()) },
        { label: 'Cover suchen', onClick: () => setSearchCover(true) },
      ]}
    />
  );

  const saveLabel = images ? 'Bilder speichern' : photo ? (pages.length > 1 ? 'Bilder speichern' : 'Bild speichern') : 'PDF speichern';
  const fill = job ? <span class="done" style={{ width: `${Math.round((job.done / Math.max(1, job.total)) * 100)}%` }} /> : null;
  const jobLine = job ? `${job.label} … ${job.done} von ${job.total}` : '';
  const busy = job ? (
    <>
      {fill}
      <span class="lbl">{jobLine}</span>
    </>
  ) : null;
  // Beside a second button there is no room for the words: the button fills up, the words stand under it.
  const filling = (label: string) => (
    <>
      {fill}
      <span class="lbl">{label}</span>
    </>
  );

  const carryNote = carrying === 'keys' ? keyHint(pages.length) : carrying && pages.length > 1 ? 'Zu einem anderen Blatt? Halte den Sticker kurz über ‹ oder › über dem Blatt.' : null;
  const foot = phone ? (
    <>
      <Button variant="primary" class={`xl wide ${job ? 'laeuft' : ''}`} disabled={!items.length} aria-disabled={job ? 'true' : undefined} onClick={job ? undefined : askingCovers(printsHere ? printNow : savePrint, printsHere)}>
        {busy ?? (printsHere ? (items.length ? `${plural(items.length, 'Sticker', 'Sticker')} drucken` : 'Drucken') : saveLabel)}
      </Button>
    </>
  ) : (
    <>
      {/* The prototype: „N Sticker drucken“ and beside it „Als PDF speichern“ as words, right under the looks. */}
      <div class="druck druck-knoepfe">
        {printsHere ? (
          <>
            <Button variant="primary" class={job ? 'laeuft' : ''} disabled={!items.length} aria-disabled={job ? 'true' : undefined} onClick={job ? undefined : askingCovers(printNow, true)}>
              {job ? filling('Drucken') : items.length ? `${plural(items.length, 'Sticker', 'Sticker')} drucken` : 'Drucken'}
            </Button>
            <button type="button" class="link-button" disabled={none || !!job} onClick={askingCovers(savePrint)}>
              Als {saveLabel.replace(/ speichern$/, '')} speichern
            </button>
          </>
        ) : (
          <Button variant="primary" class={job ? 'laeuft' : ''} disabled={none && !job} onClick={job ? undefined : askingCovers(savePrint)}>
            {job ? filling(saveLabel) : saveLabel}
          </Button>
        )}
      </div>
      {job ? (
        <p class="hinweis" aria-live="polite">
          {jobLine}
        </p>
      ) : carryNote ? (
        <p class="hinweis carry-note">{carryNote}</p>
      ) : null}
    </>
  );
  const questions = (
    <>
      <WhichQuestion onPick={() => setPicking(true)} onSearchCover={() => setSearchCover(true)} onAddSpecial={() => setAddSpecial(true)} onAddWord={() => setAddWord(true)} />
      <div class="frage">
        <h2>Wie sollen sie aussehen?</h2>
        <div class="stile" role="radiogroup" aria-label="Wie sollen sie aussehen?">
          {LOOKS.map((l) => (
            <button type="button" key={l.id} class="stil-wahl" role="radio" aria-checked={d.style === l.id} onClick={() => updateDesign({ style: l.id })}>
              <span class="mini">
                <StickerBild item={sample} fallback={SAMPLE} widthPx={phone ? 140 : low ? (narrow ? 76 : 88) : 128} style={l.id} />
              </span>
              <span class="stil-name">{l.name}</span>
            </button>
          ))}
        </div>
      </div>
      {phone ? (
        printsHere ? (
          <p class="druck-link">
            <button type="button" class="link-button" disabled={none || !!job} onClick={askingCovers(savePrint)}>
              Als {saveLabel.replace(/ speichern$/, '')} speichern
            </button>
          </p>
        ) : null
      ) : (
        foot
      )}
      <div class="frage">
        <h2>Papier</h2>
        <p class="wert-zeile">
          <span>
            {paperName(t)} · {sheetLine(t, perSheet, images)}
          </span>
          <button type="button" class="link-button" onClick={() => setPaper(true)}>
            ändern
          </button>
        </p>
      </div>
      {/* Everything set once and then rarely touched, folded (07-entwuerfe 05-sticker-mehr-offen): no second page. */}
      <details class="frage mehr-auf">
        <summary>
          Mehr (Drucker einstellen, Rand, Schrift, Logo{settings.value.stickerBacks ? ', Rückseite' : ''})
        </summary>
        <div class="mehr-inhalt">
          <MarginField />
          {images || photo ? null : (
            <div class="field">
              <span class="field-label">Drucker</span>
              <p class="wert-zeile">
                <span>{printerLine()}</span>
                <button type="button" class="link-button" onClick={() => setPrinterSetup(true)}>
                  einrichten
                </button>
              </p>
            </div>
          )}
          <TextChecks />
          <LookMore />
          {settings.value.stickerBacks ? <BackChoice template={t} /> : null}
        </div>
      </details>
    </>
  );

  // Neither folders on the card nor own stickers: there is nothing to choose from yet.
  const nothing = !items.length && !cardItems.value.length && !looseStickers.value.length;

  return (
    <>
      <Screen name="sticker" title="Sticker drucken" big={big} bigClass="bogen-platz" foot={phone ? foot : undefined} help={routeToHash({ page: 'help', topic: 'sticker' })}>
        {phone && nothing ? (
          // Nothing to print yet: the first step as a button, the other ways one tap away (Prüfrunde 1 B8).
          <div class="gefaltet-leer">
            <p>
              <b>Noch keine Sticker.</b> {card.value ? 'Eigene Bilder gehen trotzdem.' : "Ohne SD-Karte geht's auch."}
            </p>
            <div class="knopfzeile erst-schritt">
              {card.value ? <Button onClick={() => void pickImages()}>Bilder hinzufügen …</Button> : <Button onClick={() => setSearchCover(true)}>Cover suchen …</Button>}
              <button type="button" class="link-button" onClick={() => setFolded(true)}>
                Andere Sticker …
              </button>
            </div>
          </div>
        ) : (
          // On a phone too the questions come first, the sheet under them (prototype, V1.6).
          questions
        )}
      </Screen>

      {folded ? (
        <Dialog
          title="Sticker drucken"
          onClose={() => setFolded(false)}
          footer={
            <Button variant="primary" onClick={() => setFolded(false)}>
              Fertig
            </Button>
          }
        >
          <div class="schirm-fragen">{questions}</div>
        </Dialog>
      ) : null}
      {picking && !editing && !findCovers && !addSpecial && !addWord && !confirmRemove ? (
        <PickDialog
          blurry={new Set()}
          onClose={() => setPicking(false)}
          onEdit={setEditing}
          onFindCovers={setFindCovers}
          onRemoveAll={() => setConfirmRemove(true)}
          onAddSpecial={() => setAddSpecial(true)}
          onAddImages={() => void pickImages()}
          onAddWord={() => setAddWord(true)}
        />
      ) : null}
      {paper ? (
        <Dialog
          title="Welches Papier?"
          width="wide"
          onClose={() => setPaper(false)}
          footer={
            <Button variant="primary" onClick={() => setPaper(false)}>
              Fertig
            </Button>
          }
        >
          <div class="stack">
            <PaperMore
              onOwnSize={() => {
                setPaper(false);
                setOwnSize(true);
              }}
            />
          </div>
        </Dialog>
      ) : null}
      {editing ? <StickerEditDialog item={editing} setup={setup} onClose={() => setEditing(null)} /> : null}
      {searchCover ? <LooseCoverDialog onClose={() => setSearchCover(false)} /> : null}
      {askCovers ? (
        <Dialog
          title={`${plural(askCovers.targets.length, 'Sticker hat', 'Sticker haben')} kein Cover`}
          onClose={() => setAskCovers(null)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setAskCovers(null);
                  askCovers.save();
                }}
              >
                {askCovers.printing ? 'So drucken' : 'So speichern'}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setAskCovers(null);
                  setFindCovers(askCovers.targets);
                }}
              >
                Cover suchen
              </Button>
            </>
          }
        >
          <p>Cover suchen oder so {askCovers.printing ? 'drucken' : 'speichern'}? Ohne Cover bekommt der Sticker eine Farbfläche mit seiner Nummer.</p>
        </Dialog>
      ) : null}
      {confirmRemove ? <RemoveLooseDialog count={looseStickers.value.length} onClose={() => setConfirmRemove(false)} /> : null}
      {findCovers ? <BulkCoverDialog targets={findCovers} onClose={() => setFindCovers(null)} /> : null}
      {proposals ? (
        <ProposalsDialog
          proposals={openProposals(autoCovers.value, (n) => !!coverUrlFor(n)).filter((p) => proposals.folders.includes(p.folder))}
          rest={proposals.rest.length}
          onRest={() => {
            setProposals(null);
            setFindCovers(proposals.rest);
          }}
          onClose={() => setProposals(null)}
        />
      ) : null}
      {printerSetup ? (
        <PrinterSetupDialog
          onClose={() => setPrinterSetup(false)}
          onTestPage={() => {
            setPrinterSetup(false);
            setCalibrating(true);
          }}
        />
      ) : null}
      {calibrating ? <CalibrationDialog onClose={() => setCalibrating(false)} /> : null}
      {ownSize ? <CustomSizeDialog onClose={() => setOwnSize(false)} /> : null}
      {addSpecial ? <SpecialCardDialog onClose={() => setAddSpecial(false)} /> : null}
      {addWord ? <WordCardDialog onClose={() => setAddWord(false)} /> : null}
    </>
  );
}

/**
 * The first time a card's stickers are looked at here and nothing is chosen:
 * the folders that never got a sticker printed (printedStore), or all of
 * them when none of this card was printed yet (06-entwuerfe: „7 Ordner ohne
 * Sticker“).
 */
function usePreselect() {
  const id = catalog.value?.id;
  const items = cardItems.value;
  const record = printedRecord.value;
  // Only once the page shows: built ahead in a quiet moment, it must not choose for „Karten“ (the choice is shared).
  const shownNow = usePageShown();
  // Before the page is painted: its first frame shows the chosen stickers, not „Noch keine Sticker“ for a
  // frame, and no second big render follows right behind the first (Tempo #121).
  useLayoutEffect(() => {
    if (!shownNow || !id || preselected.has(id) || !items.length) return;
    preselected.add(id);
    if (items.some(isSelected) || looseStickers.value.some((l) => !l.off)) return;
    const folders = items.filter((i) => i.folder !== undefined);
    selectAll(neverPrinted(record, id, folders) ?? folders, true);
  }, [shownNow, id, items.length, record]);
}

/** „Welche Sticker?“ in two lines, „ändern“ for the whole list. */
function WhichQuestion({
  onPick,
  onSearchCover,
  onAddSpecial,
  onAddWord,
}: {
  onPick: () => void;
  onSearchCover: () => void;
  onAddSpecial: () => void;
  onAddWord: () => void;
}) {
  const items = cardItems.value;
  const loose = looseStickers.value;
  const folders = items.filter((i) => i.folder !== undefined);
  const chosen = items.filter(isSelected);
  const chosenFolders = chosen.filter((i) => i.folder !== undefined);
  const fresh = neverPrinted(printedRecord.value, catalog.value?.id, folders);
  const onlyFresh = !!fresh && fresh.length < folders.length && chosenFolders.length === fresh.length && chosenFolders.every((c) => fresh.includes(c));
  const words = loose.filter((l) => !l.off && isWordSticker(l)).length;
  const pictures = loose.filter((l) => !l.off).length - words;
  const offer = items.length + loose.length;
  // Two chips when the box has folders; else the line with „ändern“.
  const chips = folders.length > 0;
  const base = fresh && fresh.length < folders.length ? fresh : folders;
  const setChosen = chosen.length === base.length && pictures + words === 0 && base.every((b) => chosen.includes(b));
  const selectSet = (set: CardItem[]) => {
    selectAll(items, false);
    selectAll(set, true);
    setLooseSelected(false);
  };
  return (
    <div class="frage">
      <h2>Welche?</h2>
      {offer && chips ? (
        // Two chips (prototype): the new ones (or all) at one click, else „Aussuchen …“ in the list.
        <div class="wahl" role="radiogroup" aria-label="Welche?">
          <button type="button" role="radio" aria-checked={setChosen} onClick={() => selectSet(base)}>
            {fresh && fresh.length < folders.length ? `Die ${fresh.length} neuen` : `Alle ${folders.length}`}
          </button>
          <button type="button" role="radio" aria-checked={!setChosen} onClick={onPick}>
            {setChosen || !(chosen.length + pictures + words) ? 'Aussuchen …' : `${chosenLine({ folders: chosenFolders.length, allFolders: folders.length, fresh: false, specials: chosen.length - chosenFolders.length, pictures, words })} …`}
          </button>
        </div>
      ) : offer ? (
        <p class="wert-zeile">
          <b>{chosenLine({ folders: chosenFolders.length, allFolders: folders.length, fresh: onlyFresh, specials: chosen.length - chosenFolders.length, pictures, words })}</b>
          <button type="button" class="link-button" onClick={onPick}>
            ändern
          </button>
        </p>
      ) : (
        <>
          {/* Short, so the column fits beside the sheet at 900 px high without a card. */}
          <p class="soft">{card.value || shownMemory.value ? 'Auf der SD-Karte sind noch keine Ordner. Eigene Bilder gehen trotzdem.' : "Ohne SD-Karte geht's auch, zum Beispiel mit dem Cover eines Hörspiels."}</p>
          {/* The first step as a button, the other ways as links below it (Prüfrunde 1 B8). */}
          <div class="knopfzeile erst-schritt">
            {card.value ? <Button onClick={() => void pickImages()}>Bilder hinzufügen …</Button> : <Button onClick={onSearchCover}>Cover suchen …</Button>}
          </div>
          <p class="wert-zeile links-dicht">
            {card.value ? null : (
              <button type="button" class="link-button" onClick={() => void pickImages()}>
                Bilder hinzufügen …
              </button>
            )}
            <button type="button" class="link-button" onClick={onAddSpecial}>
              Spezialkarte …
            </button>
            <button type="button" class="link-button" onClick={onAddWord}>
              Wort + Piktogramm …
            </button>
          </p>
        </>
      )}
    </div>
  );
}

/** The sheet, as high as the room beside the questions; more sheets get „Bogen 1 von 3“ with arrows. */
function SheetArea({
  setup,
  pages,
  sheet,
  used,
  perSheet,
  images,
  onSheet,
  onEdit,
  emptyActions,
  onCarry,
}: {
  setup: RenderSetup;
  pages: (StickerItem | null)[][];
  sheet: number;
  used: number[];
  perSheet: number;
  images: boolean;
  onSheet: (n: number) => void;
  onEdit: (i: StickerItem) => void;
  emptyActions?: { label: string; onClick: () => void }[];
  onCarry?: (via: CarryVia | null) => void;
}) {
  const place = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // On a touch screen the × of every sticker stood there all the time; there the list under „ändern“ takes them off.
  const touch = useMedia('(hover: none)');
  useEffect(() => {
    const el = place.current;
    if (!el) return undefined;
    // On a computer the room is the screen's work area minus the questions (the sheet and they stand
    // together in the middle, 06-entwuerfe); on a phone it is the place above the folded line.
    const work = el.closest<HTMLElement>('.arbeit');
    const fit = () => {
      const side = work?.querySelector<HTMLElement>('.spalte');
      if (!work || !side || getComputedStyle(side).display === 'contents') {
        setBox({ w: el.clientWidth - 8, h: Math.max(160, el.clientHeight - 8) });
        return;
      }
      const cs = getComputedStyle(work);
      const px = (v: string) => parseFloat(v) || 0;
      const w = work.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight) - side.offsetWidth - px(cs.columnGap);
      const h = work.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
      setBox({ w: w - 8, h: Math.max(200, h - 8) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(work ?? el);
    if (work) ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const t = setup.template;
  const count = Math.max(1, pages.length);
  // Stickers moved by hand: one link puts them back in order (no pins on a photo sheet).
  const reset = placement.value.moved && !images ? resetPlacement : undefined;
  // As high as the room allows, and never wider than it (a phone).
  const ratio = t.page.widthMm / t.page.heightMm;
  const height = Math.min(box.h - (count > 1 || reset ? 40 : 0), box.w / ratio);
  return (
    <div class="bogen-ort" ref={place} style={height > 0 ? { '--bogen-w': `${Math.floor(height * ratio) + 8}px` } : undefined}>
      {count > 1 || reset ? (
        <p class="bogen-wahl">
          {count > 1 ? (
            <>
              <button type="button" class="link-button" disabled={sheet === 0} data-flip="-1" onClick={() => onSheet(sheet - 1)} aria-label={images ? 'Vorheriger Sticker' : 'Vorheriges Blatt'}>
                ‹
              </button>
              <span class="bogen-zahl">
                {images ? 'Sticker' : 'Blatt'} <b>{sheet + 1}</b> von {count}
              </span>
              <button type="button" class="link-button" disabled={sheet >= count - 1} data-flip="1" onClick={() => onSheet(sheet + 1)} aria-label={images ? 'Nächster Sticker' : 'Nächstes Blatt'}>
                ›
              </button>
            </>
          ) : null}
          {reset ? (
            <button type="button" class="link-button bogen-reihenfolge" onClick={reset}>
              Reihenfolge zurücksetzen
            </button>
          ) : null}
        </p>
      ) : null}
      {height > 0 ? (
        <ZoomBox cls="bogen-blatt" width={Math.floor(height * ratio)} height={Math.floor(height)} merken="sticker-blatt" label="Blatt">
          {(zoom) => (
          <SheetPreview
            template={t}
            pages={pages}
            sheet={sheet}
            used={used}
            setup={setup}
            onEdit={onEdit}
            onRemove={touch ? undefined : removeFromSheet}
            // On an empty sheet a click on a field marked it as used without a word: only with stickers to place (Prüfrunde 1, eltern B11).
            onToggleUsed={sheet === 0 && perSheet > 1 && stickerItems.value.length ? toggleUsedSlot : undefined}
            emptyActions={images ? undefined : emptyActions}
            onPlace={images ? undefined : placeSticker}
            onSheet={onSheet}
            onCarry={onCarry}
            maxHeight={height}
            zoom={zoom}
          />
          )}
        </ZoomBox>
      ) : null}
    </div>
  );
}
