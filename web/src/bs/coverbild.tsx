// Das Cover auf Kacheln und in Listen: Das Bild kommt erst, wenn die Kachel in die Nähe des Bildschirms kommt. 90 auf
// einmal kosteten beim Start 130 ms am Stück und in „Sticker drucken“ 90 MB (fable-web-2312b, T6 und T7). Eigene kleine
// Fassungen lohnen nicht: Der Browser packt ein JPEG gleich klein aus, sie kosteten bei jedem Start das Dreifache.
import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { card, coverUrlFor } from '../app/state';
import { quietMoment } from '../ui/quiet';

// Die übrigen Adressen in ruhigen Momenten, je Mal ein paar: „Sticker drucken“ braucht alle auf einmal.
effect(() => {
  const c = card.value;
  if (c?.status !== 'ready') return;
  void (async () => {
    const namen = [...c.covers.keys()];
    while (namen.length) {
      await quietMoment();
      if (card.peek()?.covers !== c.covers) return;
      for (const bis = performance.now() + 8; namen.length && performance.now() < bis;) c.coverUrls.get(namen.shift()!);
    }
  })();
});

const wartet = new WeakMap<Element, () => void>();
const waechter = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((alle) => {
  for (const e of alle) if (e.isIntersecting) { waechter!.unobserve(e.target); wartet.get(e.target)?.(); }
}, { rootMargin: '1000px', scrollMargin: '1000px' } as IntersectionObserverInit);

/** Das Cover eines Ordners, der eins hat (hasCover). */
export function Coverbild({ nr, ...sonst }: { nr: number; class?: string; style?: Record<string, string | number> }) {
  const bild = useRef<HTMLImageElement>(null);
  const [nah, setNah] = useState(!waechter);
  useEffect(() => {
    const el = bild.current;
    if (nah || !el || !waechter) return undefined;
    wartet.set(el, () => setNah(true));
    waechter.observe(el);
    return () => waechter.unobserve(el);
  }, [nah]);
  return <img ref={bild} {...sonst} src={nah ? coverUrlFor(nr) : undefined} alt="" decoding="async" />;
}
