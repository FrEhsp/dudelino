/**
 * A sticker clicked on Meine Box (prototype of the 7 agents, 5.11.2026): the
 * Fach on the right shows it small, its name, „9 Titel · 23 Min.“ and only
 * buttons, no state text: „Titel neu durchzählen“ (only when a title is
 * missing), „Karte einrichten“, „Sticker drucken“. „9 Titel“ opens the title
 * list (the folder's page), with order, löschen and „Titel hinzufügen“.
 */
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ShelfItem } from '../../core/tonuino/catalog';
import { buildFolderQuery } from '../../core/stickers/bulkcover';
import { Button } from '../../ui/components/controls';
import { formatDuration, plural } from '../../app/format';
import { navigate, routeToHash } from '../../app/router';
import { selection } from '../../app/state';
import { extraSelection } from '../cards/items';
import { ShelfSticker } from '../covers/ShelfSticker';
import { CoverDialog } from './CoverDialog';
import type { Todo } from './BoxPage';

export function Fach({ item, todos, onFix, onClose, blatt }: { item: ShelfItem; todos: Todo[]; onFix: (t: Todo) => void; onClose: () => void; blatt?: boolean }) {
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  const [cover, setCover] = useState(false);
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.dialog')) latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useLayoutEffect(() => {
    ref.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [item.number]);
  const sticker = () => {
    // Only this one on the sheet: what one clicked is what one wants to print.
    selection.value = new Set([item.number]);
    extraSelection.value = new Set();
    navigate({ page: 'sticker' });
  };
  const folderPage = routeToHash({ page: 'folder', folder: item.number });
  const fixable = todos.filter((t) => t.issue.fix);
  return (
    <aside class={`fach fach-sache ${blatt ? 'fach-blatt' : ''}`} aria-labelledby={titleId} ref={ref}>
      <div class="fach-oben">
        <button type="button" class="link-button" onClick={onClose}>
          Schließen
        </button>
      </div>
      <div class="tile-cover sticker fach-sticker" data-frame-seed={item.number}>
        <ShelfSticker folder={item.number} title={item.title} size={320} />
      </div>
      <h2 id={titleId} tabIndex={-1}>
        {item.title}
      </h2>
      <p class="fach-fakten">
        <a href={folderPage}>{plural(item.trackCount, 'Titel', 'Titel')}</a>
        {item.durationSec ? ` · ${item.durationSec >= 3600 ? formatDuration(item.durationSec) : `${Math.max(1, Math.round(item.durationSec / 60))} Min.`}` : ''}
      </p>
      <div class="fach-knoepfe">
        {/* Narrower than the Fach column (a sheet over the page): the first one is the main button (prototype). */}
        {fixable.map((t, i) => (
          <Button key={t.key} variant={blatt && i === 0 ? 'primary' : undefined} onClick={() => onFix(t)}>
            {fixWords(t)}
          </Button>
        ))}
        <Button variant={blatt && !fixable.length ? 'primary' : undefined} onClick={() => navigate({ page: 'karte', folder: item.number })}>
          Karte einrichten
        </Button>
        <Button onClick={sticker}>Sticker drucken</Button>
      </div>
      <p class="fach-links">
        <button type="button" class="link-button" onClick={() => setCover(true)}>
          Bild ändern
        </button>
        <a href={folderPage}>Mehr …</a>
      </p>
      {cover ? <CoverDialog folder={item.number} query={(item.entry && buildFolderQuery(item.entry)) || item.title} onClose={() => setCover(false)} /> : null}
    </aside>
  );
}

/** The words of a repair button: the prototype's „Titel neu durchzählen“ for a missing title. */
export function fixWords(t: Todo): string {
  const kind = t.issue.id.split(':')[0];
  if (kind === 'gap') return 'Titel neu durchzählen';
  if (kind === 'unfinished-tracks' || kind === 'empty-tracks') return 'Halbe Titel löschen';
  return t.issue.fixLabel ?? 'Reparieren';
}
