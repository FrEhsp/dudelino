/**
 * „Mehr“ as a page: on a phone the third place of the bar at the bottom.
 * Words only (prototype of the 7 agents, 5.11.2026), the same as the menu
 * „Mehr“ on top of a computer's window, with Hilfe first, which a phone
 * has nowhere else.
 */
import '../ui/styles/workshop.css';
import { useEffect } from 'preact/hooks';
import { useMedia } from '../ui/useMedia';
import { usePageShown } from './pageAlive';
import { kopfMehrAuf, kopfMore } from './Kopf';
import { navigate, routeToHash } from './router';

export function MorePage() {
  // The bar on top is there from 701 px on and not on a phone lying sideways (prototyp.css): only then is „Mehr“ its menu.
  const bottomBar = useMedia('(max-width: 700px)');
  const sideways = useMedia('(max-height: 500px) and (orientation: landscape)');
  const phone = bottomBar || sideways;
  const shown = usePageShown();
  // On a computer „Mehr“ is the menu on top: over Meine Box, as in the prototype.
  useEffect(() => {
    if (shown && !phone) {
      // In place of #/mehr, so „Zurück“ does not open it again.
      // The menu opens once Meine Box is there: a change of page closes open menus.
      window.addEventListener('hashchange', () => setTimeout(() => kopfMehrAuf.value++, 0), { once: true });
      location.replace(routeToHash({ page: 'box' }));
    }
  }, [shown, phone]);
  const items = [{ label: 'Hilfe', onSelect: () => navigate({ page: 'help' }) }, ...kopfMore()];
  return (
    <div class="page mehr-seite">
      <h1>Mehr</h1>
      <ul class="mehr-liste">
        {items.map((m) => (
          <li key={m.label} class={m.separatorBefore ? 'trenn' : undefined}>
            <button type="button" onClick={m.onSelect}>
              {m.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
