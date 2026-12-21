/**
 * A click on a sticker of the shelf (07-entwuerfe 03-ordner-angeklickt):
 * a drawer at the side, on a phone from below, with the big sticker, what
 * is in the folder and the three things one does with it. Everything else
 * about the folder (titles, cover, cutting, sounds) is one link further,
 * on the folder's own page.
 */
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { X } from 'lucide-preact';
import type { ShelfItem } from '../../core/tonuino/catalog';
import { IconButton } from '../../ui/components/controls';
import { ArcadeCap, CapDrucker, CapKarte, CapPlus } from '../../ui/icons/caps';
import { useRootFlag } from '../../ui/rootFlag';
import { formatDuration, plural } from '../../app/format';
import { navigate, routeToHash } from '../../app/router';
import { selection } from '../../app/state';
import { extraSelection } from '../cards/items';
import { useTrackRows } from '../cards/trackTitles';
import { ShelfSticker } from '../covers/ShelfSticker';

/** As many titles as fit beside the sticker without a scroll on a laptop; the rest is on the folder's page. */
const SHOWN_TITLES = 10;

export function FolderDrawer({ item, onClose }: { item: ShelfItem; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useRootFlag('dialog');
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        latest.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);
  const rows = useTrackRows(item.folder, item.entry);
  const go = (to: Parameters<typeof navigate>[0]) => {
    onClose();
    navigate(to);
  };
  const sticker = () => {
    // Only this one on the sheet: what one clicked is what one wants to print.
    selection.value = new Set([item.number]);
    extraSelection.value = new Set();
    go({ page: 'sticker' });
  };
  const facts = [`Ordner ${item.name}`, plural(item.trackCount, 'Titel', 'Titel'), item.durationSec ? formatDuration(item.durationSec) : null].filter(Boolean).join(' · ');
  return (
    <div class="schublade-hinter" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class="schublade" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
        <div class="schublade-kopf">
          <h2 id={titleId}>{item.title}</h2>
          <IconButton label="Schließen" icon={X} size="sm" onClick={onClose} />
        </div>
        <div class="schublade-inhalt">
          {/* The same card as on the shelf, bigger: its sticker drawn by the sticker printer. */}
          <div class="tile-cover sticker schublade-sticker" data-frame-seed={item.number}>
            <ShelfSticker folder={item.number} title={item.title} size={560} />
          </div>
          <p class="muted schublade-fakten">{facts}</p>
          <div class="schublade-taten">
            <button type="button" class="tat" onClick={() => go({ page: 'add', folder: item.number })}>
              <ArcadeCap icon={CapPlus} color="gelb" size={40} />
              <span>Musik dazu</span>
            </button>
            <button type="button" class="tat" onClick={sticker}>
              <ArcadeCap icon={CapDrucker} color="rot" size={40} />
              <span>Sticker drucken</span>
            </button>
            <button type="button" class="tat" onClick={() => go({ page: 'karte', folder: item.number })}>
              <ArcadeCap icon={CapKarte} color="blau" size={40} />
              <span>Karte beschreiben</span>
            </button>
          </div>
          {rows.length ? (
            <ol class="schublade-titel">
              {rows.slice(0, SHOWN_TITLES).map((r) => (
                <li key={r.number}>
                  <span class="nr">{String(r.number).padStart(3, '0')}</span>
                  <span class="name">{r.title}</span>
                  <span class="dauer">{r.durationSec ? formatDuration(r.durationSec) : ''}</span>
                </li>
              ))}
            </ol>
          ) : null}
          <a class="schublade-mehr" href={routeToHash({ page: 'folder', folder: item.number })} onClick={onClose}>
            {rows.length > SHOWN_TITLES ? `Alle ${rows.length} Titel, Cover und mehr …` : 'Titel, Cover und mehr …'}
          </a>
        </div>
      </div>
    </div>
  );
}
