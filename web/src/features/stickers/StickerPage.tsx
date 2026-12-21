import { useState } from 'preact/hooks';
import type { LucideIcon } from 'lucide-preact';
// Only for the sample sticker: its glyph is drawn onto the sticker like those of the special cards.
import { Image as ImageIcon } from 'lucide-preact';
import type { BackMode } from '../../core/stickers/backside';
import { compactLogoFits, isCompact } from '../../core/stickers/layout';
import { sniffImageType } from '../../core/stickers/image';
import { marginChoices } from '../../core/stickers/margin';
import { slotsPerSheet } from '../../core/stickers/slots';
import { BUILTIN_TEMPLATES, getTemplate, type LabelTemplate } from '../../core/stickers/templates';
import { softHyphens } from '../../core/stickers/text';
import type { ByteSource } from '../../platform/types';
import { Button, Callout, Field, IconButton, Segmented } from '../../ui/components/controls';
import { PenCheck } from '../../ui/components/Hand';
import { Bild, Hinweis, Kreuz, Muelleimer, Plus, Stift } from '../../ui/icons';
import { Cover, inkOn } from '../../ui/components/Cover';
import { Dialog } from '../../ui/components/Dialog';
import { toast, toastError } from '../../ui/components/Toast';
import { card, catalog, coverUrlFor, plat, selection } from '../../app/state';
import { plural } from '../../app/format';
import { cardItems, isSelected, selectAll, setSelected, type CardItem } from '../cards/items';
import type { BulkTarget } from '../../core/stickers/bulkcover';
import { useCoverless } from './BulkCoverDialog';
import { CoverSearch } from '../box/CoverSearch';
import { PaperCodeSearch } from './PaperCodeSearch';
import { addLooseStickers, folderSticker, IMAGE_EXTENSIONS, imageBlobOf, isWordSticker, looseStickers, removeAllLooseStickers, removeLooseSticker, setLooseSelected, stickerFromCard, stickerItems, type LooseSticker, type StickerItem } from './content';
import { neverPrinted, printedRecord } from './printedStore';
import { design, logoImage, ownTemplate, printOptions, printSetup, setLogoImage, setMargin, template, toggleUsedSlot, updateDesign, updatePrint, usedSlots, type StickerDesign } from './design';
import { STICKER_FONTS } from './fonts';
import { SheetDiagram } from './SheetDiagram';
import '../../ui/styles/stickers.css';

const PAPER_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Etikettenblatt', ids: ['herma-5028', 'labelident-85x55'] },
  { label: 'Zum Ausschneiden', ids: ['card-a4', 'film-a4', 'round-30', 'round-25'] },
  { label: 'Fotodrucker und Fotoservice', ids: ['selphy-card', 'photo-13x18', 'photo-sticker-82x57'] },
];

/** Shown in the style picker while nothing is selected and no card with covers is in. */
export const SAMPLE: StickerItem = {
  key: 'sample',
  title: 'Mein Hörspiel',
  subtitle: 'Folge 1',
  number: '01',
  icon: ImageIcon,
  flatColor: '#0e76bd',
};

/** With a card in and nothing chosen yet, its first folder with a cover shows the styles. */
export function cardSample(): StickerItem | undefined {
  const folders = catalog.value?.folders;
  if (!folders) return undefined;
  for (const name of Object.keys(folders).sort()) {
    const n = Number(name);
    if (Number.isInteger(n) && coverUrlFor(n)) return folderSticker(n, folders[name].title || name);
  }
  return undefined;
}

export async function pickImages() {
  try {
    const files = await plat().pickFiles({ multiple: true, extensions: IMAGE_EXTENSIONS });
    await addImages(files);
  } catch (e) {
    toastError('Die Bilder ließen sich nicht öffnen', e);
  }
}

export async function addImages(sources: ByteSource[]) {
  const images = sources.filter((s) => IMAGE_EXTENSIONS.includes(s.name.split('.').pop()?.toLowerCase() ?? ''));
  if (!images.length) {
    if (sources.length) toast.info('Keine Bilder dabei', 'Sticker gehen aus JPG-, PNG- oder WebP-Bildern.');
    return;
  }
  const files = await Promise.all(images.map(async (s) => ({ name: s.relativePath ?? s.name, blob: await imageBlobOf(s) })));
  const skipped = addLooseStickers(files.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })).map((f) => ({ name: f.name.split('/').pop()!, blob: f.blob })));
  if (skipped) toast.info(skipped === 1 ? 'Ein Bild war schon da' : `${skipped} Bilder waren schon da`, 'Sie stehen schon in der Liste.');
}

export function fileBase(name: string | undefined, t: LabelTemplate): string {
  const box = (name ?? 'TonUINO').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `Sticker ${box} (${t.name.replace(/\s*\(.*\)$/, '').replace(/[\\/:*?"<>|]+/g, ' ')})`;
}

function BlurryBadge({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button type="button" class="badge warning blurry-badge" title="Das Bild ist zu klein und wird unscharf gedruckt." aria-label={`„${title}“: Bild zu klein, wird unscharf gedruckt. Anpassen`} onClick={onClick}>
      Bild zu klein
    </button>
  );
}

/** "Welche Sticker?" in full: every folder, special card and own picture to tick. */
export function PickDialog({
  blurry,
  onClose,
  onEdit,
  onFindCovers,
  onRemoveAll,
  onAddSpecial,
  onAddImages,
  onAddWord,
}: {
  /** Keys of stickers whose pictures are too small to print sharply. */
  blurry: ReadonlySet<string>;
  onClose: () => void;
  onEdit: (i: StickerItem) => void;
  onFindCovers: (targets: readonly BulkTarget[]) => void;
  onRemoveAll: () => void;
  onAddSpecial: () => void;
  onAddImages: () => void;
  onAddWord: () => void;
}) {
  const items = cardItems.value;
  const loose = looseStickers.value;
  const chosen = items.filter(isSelected).length + loose.filter((l) => !l.off).length;
  // "Alle" and "Keine" go for the cards and the own pictures alike.
  const all = items.length + loose.length > 0 && items.every(isSelected) && loose.every((l) => !l.off);
  // "Cover suchen": the picked folders without a cover, or else every folder without one.
  const coverless = useCoverless();
  const picked = selection.value;
  const pickedCoverless = coverless.filter((t) => picked.has(t.folder));
  const coverTargets = pickedCoverless.length ? pickedCoverless : coverless;
  // The new folders among many (audit 0.4 #11): only once something of this card was printed here, and not all of it.
  const fresh = neverPrinted(printedRecord.value, catalog.value?.id, items);
  const offerFresh = !!fresh?.length && fresh.length < items.filter((i) => i.folder !== undefined).length;
  const onlyFresh = offerFresh && items.every((i) => isSelected(i) === fresh.includes(i)) && loose.every((l) => l.off);
  return (
    <Dialog
      title="Welche Sticker?"
      width="wide"
      onClose={onClose}
      bodyClass="pick-dialog-body"
      footer={
        <Button variant="primary" onClick={onClose}>
          Fertig
        </Button>
      }
    >
      <div class="row wrap sticker-pick-head">
        <span class="soft">{chosen ? `${chosen} ausgewählt` : 'noch keine ausgewählt'}</span>
        <div class="spacer" />
        {items.length + loose.length > 1 ? (
          <button
            type="button"
            class="link-button"
            onClick={() => {
              selectAll(items, !all);
              setLooseSelected(!all);
            }}
          >
            {all ? 'Keine' : 'Alle'}
          </button>
        ) : null}
        {offerFresh && !onlyFresh ? (
          <button
            type="button"
            class="link-button"
            onClick={() => {
              selectAll(items, false);
              selectAll(fresh, true);
              setLooseSelected(false);
            }}
          >
            Noch nie gedruckt
          </button>
        ) : null}
      </div>
      {items.length || loose.length ? (
        <ul class="pick-list sticker-pick">
          {items.map((i) => (
            <PickRow item={i} key={i.key} blurry={blurry.has(i.key)} onEdit={onEdit} />
          ))}
          {loose.length ? (
            <li class="pick-group row">
              <span>{loose.every(isWordSticker) ? 'Wortkarten' : loose.some(isWordSticker) ? 'Eigene Bilder und Wortkarten' : 'Eigene Bilder'}</span>
              <div class="spacer" />
              <button type="button" class="link-button danger-link" onClick={onRemoveAll}>
                Alle entfernen
              </button>
            </li>
          ) : null}
          {loose.map((l) => (
            <LooseRow sticker={l} key={l.id} blurry={blurry.has(`l:${l.id}`)} onEdit={onEdit} />
          ))}
        </ul>
      ) : (
        <p class="soft">{card.value ? 'Auf der SD-Karte sind noch keine Ordner.' : 'Noch keine Sticker.'}</p>
      )}
      {coverTargets.length ? (
        <p class="bench-hint">
          <Hinweis size={18} />
          <span>
            {pickedCoverless.length
              ? `${plural(pickedCoverless.length, 'ausgewählter Ordner hat', 'ausgewählte Ordner haben')} noch kein Cover.`
              : `${plural(coverless.length, 'Ordner hat', 'Ordner haben')} noch kein Cover.`}{' '}
            <button type="button" class="link-button" onClick={() => onFindCovers(coverTargets)}>
              Cover suchen
            </button>
          </span>
        </p>
      ) : null}
      <div class="row wrap pick-add">
        <Button icon={Bild} onClick={onAddImages}>
          Bilder hinzufügen
        </Button>
        <Button icon={Plus} onClick={onAddSpecial}>
          Spezialkarte
        </Button>
        <Button icon={Stift} onClick={onAddWord}>
          Wort + Piktogramm
        </Button>
        {/* The same examples as under „Karten beschreiben“: the word alone said nothing (audit 0.4 #12). */}
        <span class="soft small">Schlummerkarte, Stopptanz, KiTa-Modus, Admin-Karte …</span>
      </div>
    </Dialog>
  );
}

export function RemoveLooseDialog({ count, onClose }: { count: number; onClose: () => void }) {
  return (
    <Dialog
      title={`${plural(count, 'eigenes Bild', 'eigene Bilder')} entfernen?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            variant="danger"
            icon={Muelleimer}
            onClick={() => {
              onClose();
              removeAllLooseStickers();
            }}
          >
            Entfernen
          </Button>
        </>
      }
    >
      <p>{count === 1 ? 'Ausschnitt, Text und Farbe gehen dabei verloren.' : 'Ausschnitt, Text und Farbe aller eigenen Bilder gehen dabei verloren.'}</p>
    </Dialog>
  );
}

function PickRow({ item, blurry, onEdit }: { item: CardItem; blurry: boolean; onEdit: (i: StickerItem) => void }) {
  const checked = isSelected(item);
  const id = `st-pick-${item.key}`;
  const sticker = stickerFromCard(item);
  return (
    <li class={`pick-row ${checked ? 'checked' : ''}`}>
      <input type="checkbox" class="pen-box" id={id} checked={checked} onChange={(e) => setSelected(item, e.currentTarget.checked)} />
      <label for={id} class="pick-main">
        <span class="pick-cover">
          {item.folder !== undefined ? (
            <Cover url={coverUrlFor(item.folder)} title={item.title} seed={item.folder} number={sticker.number} color={sticker.color} small />
          ) : (
            <span class="special-icon" style={{ background: sticker.flatColor, color: inkOn(sticker.flatColor) }}>
              <SpecialGlyph icon={sticker.icon} />
            </span>
          )}
        </span>
        <span class="pick-text">
          <span class="pick-title">
            {item.folder !== undefined ? <span class="pick-num">{String(item.folder).padStart(2, '0')}</span> : null}
            {softHyphens(sticker.title)}
          </span>
          {sticker.subtitle ? <span class="pick-desc">{sticker.subtitle}</span> : null}
        </span>
      </label>
      {checked && blurry ? <BlurryBadge title={sticker.title} onClick={() => onEdit(sticker)} /> : null}
      {checked ? <IconButton label={`„${sticker.title}“ anpassen`} icon={Stift} size="sm" variant="ghost" onClick={() => onEdit(sticker)} /> : null}
    </li>
  );
}

/** An own picture in the list: chosen or not, to adjust and to remove. */
function LooseRow({ sticker: l, blurry, onEdit }: { sticker: LooseSticker; blurry: boolean; onEdit: (i: StickerItem) => void }) {
  const checked = !l.off;
  const id = `st-pick-l-${l.id}`;
  const edit = () => {
    const s = stickerItems.value.find((x) => x.key === `l:${l.id}`);
    if (s) onEdit(s);
  };
  return (
    <li class={`pick-row ${checked ? 'checked' : ''}`}>
      <input type="checkbox" class="pen-box" id={id} checked={checked} onChange={(e) => setLooseSelected(e.currentTarget.checked, l.id)} />
      <label for={id} class="pick-main">
        <span class="pick-cover">
          <img class="cover-img" src={l.url} alt="" />
        </span>
        <span class="pick-text">
          <span class="pick-title">
            {l.number ? <span class="pick-num">{String(l.number).padStart(2, '0')}</span> : null}
            {softHyphens(l.title)}
          </span>
          <span class="pick-desc">Eigenes Bild</span>
        </span>
      </label>
      {checked && blurry ? <BlurryBadge title={l.title} onClick={edit} /> : null}
      {checked ? <IconButton label={`„${l.title}“ anpassen`} icon={Stift} size="sm" variant="ghost" onClick={edit} /> : null}
      <IconButton label={`„${l.title}“ entfernen`} icon={Kreuz} size="sm" variant="ghost" onClick={() => removeLooseSticker(l.id)} />
    </li>
  );
}

function SpecialGlyph({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon size={18} strokeWidth={2.2} />;
}

/* ------------------------------------------------------------------ 2 and 3: style, what is on it */

function isCompactTemplate(t: LabelTemplate): boolean {
  return isCompact({ widthMm: t.label.widthMm, heightMm: t.label.heightMm, bleedMm: 0, safeMm: 0, shape: t.label.shape });
}

const shapeNameOf = (t: LabelTemplate) => (t.label.shape === 'round' ? 'Runde' : 'Quadratische');

/** The four styles as real small stickers, drawn by the renderer of the sheet. */
/** „Was steht drauf?“: title and number, under „Mehr“ of the sticker page. */
export function TextChecks() {
  const d = design.value;
  const t = template.value;
  const compact = isCompactTemplate(t);
  return (
    <Field label="Was steht drauf?">
      <div class="row wrap bench-checks">
        {compact ? null : (
          <PenCheck checked={d.showTitle} onChange={(v) => updateDesign({ showTitle: v })}>
            Titel
          </PenCheck>
        )}
        <PenCheck checked={d.showNumber} onChange={(v) => updateDesign({ showNumber: v })}>
          Nummer
        </PenCheck>
      </div>
      {compact ? <p class="soft small">{shapeNameOf(t)} Sticker zeigen nur Bild und Nummer, ohne Titel.</p> : null}
    </Field>
  );
}

/** The white margin round each sticker, under „Mehr“ of the sticker page (it stood with the paper until 0.6). */
export function MarginField() {
  const t = template.value;
  const print = printOptions.value;
  const margins = marginChoices(t.label);
  if (margins.length < 2) return null;
  return (
    <Field
      label="Weißer Rand"
      hint={
        print.marginMm && printSetup.value.margins?.[t.id] === undefined
          ? `Die Etiketten liegen hier dicht an dicht, darum ist ${print.marginMm}\u00a0mm voreingestellt.`
          : print.marginMm
            ? `Rundherum bleiben ${print.marginMm}\u00a0mm weiß. Verrutscht ein Sticker um bis zu ${print.marginMm}\u00a0mm, landet trotzdem nichts auf dem Nachbarn.`
            : 'Hilft, wenn der Drucker manche Sticker ein Stück daneben setzt.'
      }
    >
      <Segmented<number> label="Weißer Rand" value={print.marginMm} options={margins.map((m) => ({ value: m, label: m ? `${m} mm` : 'Ohne' }))} onChange={(m) => setMargin(t.id, m)} />
    </Field>
  );
}

/* ------------------------------------------------------------------ Mehr: what is set once */

export function LookMore() {
  const d = design.value;
  const t = template.value;
  const logo = logoImage.value;
  const compact = isCompactTemplate(t);

  const uploadLogo = async () => {
    try {
      const [file] = await plat().pickFiles({ multiple: false, extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp'] });
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) throw new Error('Das Bild ist größer als 5 MB. Nimm eine kleinere Datei.');
      const data = await file.read(0, file.size);
      const svg = file.name.toLowerCase().endsWith('.svg');
      const type = svg ? 'image/svg+xml' : sniffImageType(data);
      if (!type) throw new Error('Das ist kein Bild, das ich lesen kann. Nimm PNG, SVG oder JPG.');
      await setLogoImage({ data, type, name: file.name });
      updateDesign({ logo: 'image' });
    } catch (e) {
      toastError('Das Logo ließ sich nicht laden', e);
    }
  };

  return (
    <>
      {!compact ? (
        <Field label="Format" hint={d.orientation === 'auto' ? 'Bilder im Hochformat bekommen einen hohen Sticker, alle anderen einen breiten.' : undefined}>
          <Segmented<StickerDesign['orientation']>
            label="Format"
            value={d.orientation}
            options={[
              { value: 'landscape', label: 'Quer' },
              { value: 'portrait', label: 'Hochkant' },
              { value: 'auto', label: 'Wie das Bild' },
            ]}
            onChange={(v) => updateDesign({ orientation: v })}
          />
        </Field>
      ) : null}

      {/* Vollbild always fills the sticker (render.ts designZoom), Bildkarte shows the whole cover in its square: nothing to choose there. */}
      {d.style !== 'full' && d.style !== 'bild' ? (
        <Field label="Bild" hint={d.wholePicture ? 'Nichts wird abgeschnitten. Ist ein Bild nicht quadratisch, bleibt daneben etwas Hintergrund.' : undefined}>
          <Segmented<'cut' | 'whole'>
            label="Bild"
            value={d.wholePicture ? 'whole' : 'cut'}
            options={[
              { value: 'cut', label: 'Zugeschnitten' },
              { value: 'whole', label: 'Ganz gezeigt' },
            ]}
            onChange={(v) => updateDesign({ wholePicture: v === 'whole' })}
          />
        </Field>
      ) : null}

      {d.style === 'full' && d.showTitle && !compact ? (
        <Field label="Titel auf dem Bild" hint={d.darken ? 'Bei hellen Bildern bleibt der Farbbalken.' : undefined}>
          <Segmented<'bar' | 'dark'>
            label="Titel auf dem Bild"
            value={d.darken ? 'dark' : 'bar'}
            options={[
              { value: 'bar', label: 'Farbbalken' },
              { value: 'dark', label: 'Bild abgedunkelt' },
            ]}
            onChange={(v) => updateDesign({ darken: v === 'dark' })}
          />
        </Field>
      ) : null}

      <Field label="Schrift">
        <div class="font-choices" role="radiogroup" aria-label="Schrift">
          {STICKER_FONTS.map((f) => (
            <button type="button" role="radio" aria-checked={d.font === f.id} class="font-choice" key={f.id} title={f.name} onClick={() => updateDesign({ font: f.id })}>
              <span class="font-sample" style={{ fontFamily: `'${f.title.family}', sans-serif`, fontWeight: f.title.weight }}>
                Mond 01
              </span>
              <span class="small soft">{f.name}</span>
            </button>
          ))}
        </div>
      </Field>

      <Field label="Logo">
        <div class="stack">
          <Segmented<'none' | 'tonuino' | 'text' | 'image'>
            label="Logo"
            value={d.logo}
            options={[
              { value: 'none', label: 'Ohne' },
              { value: 'tonuino', label: 'TonUINO' },
              { value: 'text', label: 'Schriftzug' },
              { value: 'image', label: 'Eigenes Bild' },
            ]}
            onChange={(v) => (v === 'image' && !logo ? void uploadLogo() : updateDesign({ logo: v }))}
          />
          {d.logo === 'text' ? (
            <input class="input logo-text" value={d.logoText} maxLength={24} aria-label="Text des Schriftzugs" placeholder="z. B. TonUINO oder Emmas Box" onInput={(e) => updateDesign({ logoText: e.currentTarget.value })} />
          ) : null}
          {d.logo === 'image' && logo ? (
            <div class="row wrap logo-file">
              <span class="small">{logo.name}</span>
              <Button size="sm" variant="ghost" onClick={() => void uploadLogo()}>
                Anderes Bild
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void setLogoImage(null);
                  updateDesign({ logo: 'none' });
                }}
              >
                Entfernen
              </Button>
            </div>
          ) : null}
          {d.logo === 'image' ? (
            <PenCheck checked={d.logoTint} onChange={(v) => updateDesign({ logoTint: v })}>
              Logo einfärben: weiß auf dunklem Grund, dunkel auf hellem (nur bei durchsichtigem PNG oder SVG)
            </PenCheck>
          ) : null}
          {compact && d.logo !== 'none' && !compactLogoFits(t.label) ? <span class="field-hint">Auf {t.label.shape === 'round' ? 'runden' : 'so kleinen'} Stickern ist kein Platz für ein Logo.</span> : null}
        </div>
      </Field>
    </>
  );
}

export function PaperMore({ onOwnSize }: { onOwnSize: () => void }) {
  const t = template.value;
  const own = ownTemplate.value;
  const print = printOptions.value;
  const used = usedSlots.value;
  const multi = slotsPerSheet(t) > 1;
  const cutting = t.kind === 'cut-yourself' || t.kind === 'photo';
  // Single pictures for a photo service: nothing to align or mark.
  const images = t.output === 'images';
  return (
    <>
      <div class="field bench-paper" id="st-paper">
        <span class="field-label" id="st-paper-label">
          Papier
        </span>
        <div class="paper-list" role="radiogroup" aria-labelledby="st-paper-label">
          {PAPER_GROUPS.map((g) => (
            <div class="paper-group" key={g.label}>
              <span class="section-title">{g.label}</span>
              {g.ids
                .map((id) => getTemplate(id) ?? BUILTIN_TEMPLATES[0])
                .map((p) => (
                  <PaperOption template={p} checked={p.id === t.id} key={p.id} />
                ))}
            </div>
          ))}
          {own ? (
            <div class="paper-group">
              <span class="section-title">Eigene Größe</span>
              <PaperOption template={own} checked={own.id === t.id} />
            </div>
          ) : null}
        </div>
        <div class="row wrap own-size-row">
          <Button icon={own ? Stift : Plus} onClick={onOwnSize}>
            {own ? 'Eigene Größe ändern' : 'Eigene Größe eingeben'}
          </Button>
          <span class="soft small">Für Etiketten und Fotosticker, die oben fehlen.</span>
        </div>
        <PaperCodeSearch onOwnSize={onOwnSize} />
      </div>

      {t.notes ? <Callout tone="neutral">{t.notes}</Callout> : null}
      {!t.verified ? (
        <Callout tone="warning">
          {images
            ? 'Die Maße sind noch nicht mit echten Fotostickern geprüft, und jeder Fotoservice schneidet etwas anders. Steht im Bestellformular eine andere Größe, gib sie unter „Eigene Größe“ ein.'
            : 'Die Maße dieser Vorlage sind noch nicht mit einem echten Blatt geprüft. Drucke zuerst die Testseite unter „Drucker ausrichten“.'}
        </Callout>
      ) : null}

      {cutting ? (
        <PenCheck checked={print.cutMarks || print.cutLines} onChange={(v) => updatePrint({ cutMarks: v })}>
          {t.label.shape === 'round' ? 'Dünne Kreise zum Ausschneiden drucken' : 'Schnittmarken an die Ecken drucken'}
        </PenCheck>
      ) : null}

      {multi ? (
        <Field label="Fehlen auf deinem Blatt schon Etiketten?" hint={used.length ? `${plural(used.length, 'Etikett bleibt', 'Etiketten bleiben')} frei.` : 'Klicke sie an, dann bleiben sie beim Druck frei.'}>
          <div class="used-picker">
            <SheetDiagram template={t} used={used} onToggle={toggleUsedSlot} />
          </div>
        </Field>
      ) : null}

    </>
  );
}

/** Extra "Sticker-Rückseite": what goes on the back, and how to print on both sides. */
export function BackChoice({ template: t }: { template: LabelTemplate }) {
  const value = printSetup.value.back ?? 'none';
  if (t.output !== 'pdf') {
    return <p class="soft small">Rückseiten gibt es nur, wenn du selbst auf Papier druckst, nicht beim Fotoservice.</p>;
  }
  return (
    <Field label="Rückseite" hint="Für jeden Sticker eine Rückseite mit dem, was seine Karte spielt.">
      <div class="stack tight">
        <Segmented<BackMode>
          label="Rückseite"
          value={value}
          options={[
            { value: 'none', label: 'Keine' },
            { value: 'list', label: 'Titelliste' },
            { value: 'qr', label: 'QR-Code' },
          ]}
          onChange={(back) => updatePrint({ back })}
        />
        {value !== 'none' ? (
          <Callout tone={t.kind === 'die-cut' ? 'warning' : 'neutral'}>
            <b>Beidseitig drucken.</b> Auf jedes Blatt folgt ein Blatt mit den Rückseiten. Stelle im Druckdialog „Beidseitig“ ein und wende an der langen Kante. Kann
            dein Drucker das nicht, drucke erst die ungeraden Seiten, lege das Papier gewendet wieder ein und drucke dann die geraden. Probiere es zuerst mit Normalpapier.
            {t.kind === 'die-cut' ? ' Auf Etikettenblättern landet die Rückseite auf dem Trägerpapier. Nimm lieber Papier oder Fotopapier zum Ausschneiden.' : ''}
          </Callout>
        ) : null}
      </div>
    </Field>
  );
}

function PaperOption({ template: p, checked }: { template: LabelTemplate; checked: boolean }) {
  return (
    <button type="button" role="radio" aria-checked={checked} class="paper-option" onClick={() => updatePrint({ templateId: p.id })}>
      <SheetDiagram template={p} height={46} />
      <span class="paper-text">
        <span class="paper-name">{p.name}</span>
        <span class="paper-desc">{p.description}</span>
      </span>
    </button>
  );
}

/**
 * „Cover suchen“ without a card (TODO #76): each picked cover becomes an own
 * picture named after the album, as if it had been dragged in. The dialog
 * stays open, so a series is found one cover after the other.
 */
export function LooseCoverDialog({ onClose }: { onClose: () => void }) {
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Dialog title="Cover suchen" width="wide" bodyClass="cover-dialog-body" onClose={onClose} footer={<Button onClick={onClose}>{added.length ? 'Fertig' : 'Schließen'}</Button>}>
      <div class="stack cover-dialog">
        <p class="soft">
          {added.length ? `Auf dem Blatt: ${added.map((t) => `„${t}“`).join(', ')}. Noch eins? Suche einfach weiter.` : 'Jedes Cover, das du wählst, kommt als Sticker auf das Blatt. Titel und Nummer änderst du danach mit einem Klick auf den Sticker.'}
        </p>
        <div class="cover-dialog-main">
          <div class="cover-dialog-pick">
            <CoverSearch
              initialQuery=""
              onPick={(blob, _source, _kind, hit) => {
                const title = hit.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Cover';
                if (addLooseStickers([{ name: `${title}.jpg`, blob }])) toast.info('Dieses Cover ist schon da', 'Es steht schon auf dem Blatt.');
                else setAdded((a) => [...a, title]);
              }}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
