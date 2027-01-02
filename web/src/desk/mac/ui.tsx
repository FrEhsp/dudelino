// Die Bausteine der Mac-App (vite.desk.config.ts tauscht src/bs/ui.tsx dagegen aus): dieselben Eigenschaften und
// Klassen wie im Original, das Aussehen kommt von macOS (stil.css: Bedienelemente von WebKit, Systemfarben) und die
// Menüs sind echte (NSMenu, nativ.ts). Was hier nicht steht, ist das Original in den Farben und Maßen von stil.css.
import { options, type ComponentChildren, type ComponentProps, type VNode } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import appIcon from '../../bs/bilder/dudelo-icon.svg';
import { card } from '../../../../src/app/state';
import { EbenenKontext, pop, seiten, setzeFrageDialog, useSchliesser, type FrageArgs } from '../../bs/fenster';
import { HeaderBar, Icon, feldZahl, KontextMenue as KontextMenueHtml, Menu as MenuHtml, Page as PageOriginal, kontextMenue, type DialogGroesse, type KnopfProps, type MenuItem, type Option } from '../../bs/ui';
import { NATIV, zeigeMenue } from './nativ';

export * from '../../bs/ui';

// ---------- Tasten und Schalter ----------
/** „Strg+Umschalt+Z“ in den Texten von src/bs heißt auf dem Mac „⇧⌘Z“. */
const aufMac = (t: string) => t.replace(/Strg\+Umschalt\+(\w)\b/g, '⇧⌘$1').replace(/Strg\+(\w)\b/g, '⌘$1').replace(/Strg\+/g, '⌘ + ').replace(/Strg/g, '⌘');
const TASTEN: Record<string, string> = { Strg: '⌘', Umschalt: '⇧', Entf: '⌫', Eingabe: '↩', Esc: 'esc' };
const vorher = options.vnode;
options.vnode = (v) => {
  if (typeof v.type === 'string') {
    const p = v.props as Record<string, any>;
    if (v.type === 'kbd') p.children = TASTEN[p.children] ?? p.children;
    // Der Schalter des Systems (WebKit ab Safari 17.4), auch wo eine Seite ihr eigenes <input role="switch"> hat.
    else if (v.type === 'input' && p.role === 'switch') p.switch = true;
    for (const k of ['title', 'aria-label', 'children']) {
      const t = p[k];
      if (typeof t === 'string') { if (t.includes('Strg')) p[k] = aufMac(t); } else if (Array.isArray(t) && t.some((x) => typeof x === 'string' && x.includes('Strg'))) p[k] = t.map((x) => (typeof x === 'string' ? aufMac(x) : x));
    }
  }
  vorher?.(v);
};

// ---------- Unterseite ----------
/** Punkte der Seitenleiste (system.tsx): Orte wie „Meine Box“, ohne Zurück-Pfeil, solange sie nicht über einer anderen Seite liegen. */
const ORTE = ['hilfe', 'einstellungen'];
export function Page({ titel, children, end, zurueck = pop, fest, breit, zweispaltig, voll, ohneScroll, unten }: ComponentProps<typeof PageOriginal>) {
  useSchliesser(zurueck, fest);
  const e = useContext(EbenenKontext);
  const ort = e?.art === 'seite' && ORTE.includes(e.tag ?? '') && seiten.value[0]?.id === e.id;
  return (
    <>
      <HeaderBar start={ort ? undefined : <Knopf art="flat" icon="chevron-left" label="Zurück" disabled={fest} onClick={zurueck} />} title={titel} end={end} />
      {ohneScroll ? children : (
        <div class="scroller">
          <div class={`clamp${breit ? ' wide' : ''}${zweispaltig ? ' zweispaltig' : ''}${voll ? ' full' : ''}`}>{children}</div>
        </div>
      )}
      {unten}
    </>
  );
}

// ---------- Knopf ----------
/**
 * Ein Knopf mit Wort hat auf dem Mac kein Symbol, einer in der Symbolleiste oder in einer Zeile nur das Symbol.
 * `flat` mit Wort ist ein gewöhnlicher Knopf: Text ohne Rand liest sich auf dem Mac nicht als Knopf. `pill`: groß.
 */
export function Knopf({ art = 'default', pill, icon, label, busy, children, class: cls, circular, disabled, ...rest }: KnopfProps) {
  const nurSymbol = !children && !!icon;
  // Ein Symbolknopf, dessen Wort nur bei Platz dasteht („Ganzes Blatt“, seiten.css).
  const mitSymbol = !!icon && String(cls ?? '').startsWith('btn-icon');
  const c = ['btn', art === 'suggested' ? 'btn-primary' : art === 'destructive' ? 'btn-danger' : art === 'flat' ? 'btn-flat' : 'btn-secondary', pill && 'gross', nurSymbol ? 'btn-icon' : mitSymbol ? '' : 'mit-wort', circular && 'circular', cls].filter(Boolean).join(' ');
  return (
    <button type="button" class={c} title={nurSymbol ? label : undefined} aria-label={nurSymbol ? label : undefined} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span class="spinner-border spinner-border-sm" aria-hidden="true" /> : nurSymbol || mitSymbol ? <Icon name={icon!} /> : null}
      {children ?? (!nurSymbol ? label : null)}
    </button>
  );
}

// ---------- Zeilen ----------
let feldNr = 0;
const useFeldId = () => useRef(`m${++feldNr}`).current;

let messen: CanvasRenderingContext2D | null = null;
const textBreite = (t: string, font: string) => {
  messen ??= document.createElement('canvas').getContext('2d');
  if (!messen) return 0;
  messen.font = font;
  return messen.measureText(t).width;
};
/** Wie useAuswahlBreite im Original; das Aufklappmenü des Systems braucht für Rand und Pfeile feste 36 px. */
function useAuswahlBreite(label: string) {
  const zeile = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const z = zeile.current, sel = z?.querySelector<HTMLSelectElement>('select'), text = z?.querySelector<HTMLElement>('.row-title');
    if (!z || !sel) return;
    const cs = getComputedStyle(sel);
    const w = Math.ceil(textBreite(label, cs.font) + (NATIV ? 36 : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4));
    sel.style.width = `${w}px`;
    const pruefe = () => {
      const zs = getComputedStyle(z);
      const prefix = z.querySelector<HTMLElement>('.row-prefix')?.offsetWidth ?? 0;
      const platz = z.clientWidth - parseFloat(zs.paddingLeft) - parseFloat(zs.paddingRight) - prefix;
      const titel = text ? Math.min(textBreite(text.textContent ?? '', getComputedStyle(text).font), 160) : 0;
      z.classList.toggle('umgebrochen', w + 12 + titel > platz);
    };
    pruefe();
    const ro = new ResizeObserver(pruefe);
    ro.observe(z);
    return () => ro.disconnect();
  }, [label]);
  return zeile;
}

export function ComboRow<T extends string | number>({ title, subtitle, value, options: wahl, onChange, disabled, icon }: { title: ComponentChildren; subtitle?: ComponentChildren; value: T; options: Option<T>[]; onChange: (v: T) => void; disabled?: boolean; icon?: string }) {
  const id = useFeldId();
  const i = wahl.findIndex((o) => o.value === value);
  const zeile = useAuswahlBreite(wahl[i]?.label ?? '');
  return (
    <div ref={zeile} class={`list-group-item row-item combo-row${disabled ? ' disabled-row' : ''}`}>
      {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
      <label class="row-text" for={id}>
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </label>
      <select id={id} class="form-select" value={String(i)} disabled={disabled} onChange={(e) => onChange(wahl[Number(e.currentTarget.value)].value)}>
        {wahl.map((o, k) => <option key={k} value={String(k)} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Zahlenfeld mit den Pfeilen des Systems; ohne macOS stehen dort zwei kleine Knöpfe. */
export function SpinRow({ title, subtitle, value, min, max, step = 1, onChange, disabled, einheit }: { title: ComponentChildren; subtitle?: ComponentChildren; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; disabled?: boolean; einheit?: string }) {
  const id = useFeldId();
  const setze = (v: number) => { const n = Math.min(max, Math.max(min, Math.round(v / step) * step)); onChange(n); return n; };
  // 1,5 mm: Ein Zahlenfeld nimmt das Komma nur, wenn Browser oder System deutsch sind, sonst wird 15 daraus.
  const halbe = !Number.isInteger(step);
  const zeige = (v: number) => (halbe ? String(v).replace('.', ',') : String(v));
  return (
    <div class={`list-group-item row-item${disabled ? ' disabled-row' : ''}`}>
      <label class="row-text" for={id}>
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </label>
      <span class="row-suffix">
        <input id={id} {...(halbe ? { type: 'text', inputMode: 'decimal' as const } : { type: 'number', min, max, step })} class="form-control text-end numeric mac-zahl" value={zeige(value)} disabled={disabled} onChange={(e) => {
          // Leer ist keine Zahl: die alte bleibt, wo 0 nicht geht. Und im Feld steht immer, was gilt.
          const f = e.currentTarget;
          const v = feldZahl(f.value);
          f.value = zeige(v === null && (min > 0 || f.value.trim()) ? value : setze(v ?? 0));
        }} />
        {NATIV && !halbe ? null : (
          <span class="mac-stepper">
            <Knopf icon="chevron-down" label="Weniger" disabled={disabled || value <= min} onClick={() => setze(value - step)} />
            <Knopf icon="chevron-up" label="Mehr" disabled={disabled || value >= max} onClick={() => setze(value + step)} />
          </span>
        )}
        {einheit ? <span class="dim-label">{einheit}</span> : null}
      </span>
    </div>
  );
}

/** Aufklappzeile: der Pfeil steht vorn, zu zeigt er nach rechts, offen nach unten. */
export function ExpanderRow({ title, subtitle, icon, children, offen: start = false, suffix, knoepfe }: { title: ComponentChildren; subtitle?: ComponentChildren; icon?: string; children: ComponentChildren; offen?: boolean; suffix?: ComponentChildren; knoepfe?: ComponentChildren }) {
  const [offen, setOffen] = useState(start);
  const kopf = (
    <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
      <span class="row-prefix"><Icon name={offen ? 'chevron-down' : 'chevron-right'} class="auf-pfeil dim-label" />{icon ? <Icon name={icon} /> : null}</span>
      <span class="row-text">
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </span>
      {suffix ? <span class="row-suffix">{suffix}</span> : null}
    </button>
  );
  return (
    <>
      {knoepfe ? <div class="expander-kopf">{kopf}{offen ? <span class="expander-knoepfe">{knoepfe}</span> : null}</div> : kopf}
      {offen ? <div class="list-group-item p-0 expander-body"><div class="list-group list-group-flush">{children}</div></div> : null}
    </>
  );
}

export function Progress({ wert, label }: { wert?: number; label?: string }) {
  return <progress class="mac-fortschritt" aria-label={label} {...(wert === undefined ? {} : { max: 1, value: Math.max(0, Math.min(1, wert)) })} />;
}

// ---------- Menüs ----------
/** Knopf mit Menü; mit Wort ein Aufklappknopf wie im Finder (Wort und Pfeil nach unten). */
export function Menu(p: { icon?: string; label: string; text?: ComponentChildren; items: MenuItem[]; end?: boolean; art?: KnopfProps['art']; circular?: boolean; class?: string }) {
  const [offen, setOffen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  if (!NATIV) return <MenuHtml {...p} icon={p.text ? 'chevron-down' : p.icon} class={`${p.class ?? ''}${p.text ? ' mit-wort' : ''}`} art={p.text ? 'default' : p.art} />;
  const { icon = 'three-dots-vertical', label, text, items, art = 'flat', circular, class: cls } = p;
  const auf = () => {
    const k = ref.current?.querySelector<HTMLElement>(':scope > button');
    if (!k || offen) return;
    const r = k.getBoundingClientRect();
    setOffen(true);
    // Erst der Fokus zurück an den Knopf: ein Dialog, der aufgeht, gibt ihn beim Schließen dorthin zurück.
    const punkte = items.map((it) => (it.onClick ? { ...it, onClick: () => { k.focus(); it.onClick!(); } } : it));
    void zeigeMenue(punkte, r.left, r.bottom + 4).catch((e) => console.error(e)).finally(() => setOffen(false));
  };
  const pfeil = <Icon name="chevron-down" class="menue-pfeil" />;
  return (
    <div class={`dropdown${text ? ' mit-wort' : ''}${cls ? ' ' + cls : ''}`} ref={ref}>
      <Knopf art={text ? 'default' : art} icon={text ? undefined : icon} label={label} circular={circular} {...(text && text !== label ? { 'aria-label': label, title: label } : {})} aria-haspopup="menu" aria-expanded={offen} onClick={auf}>{text ? <>{text}{pfeil}</> : undefined}</Knopf>
    </div>
  );
}

export function KontextMenue() {
  const k = kontextMenue.value;
  useEffect(() => {
    if (!NATIV || !k) return;
    // Seine Punkte meinen, was beim Öffnen da war: Wurde die SD-Karte inzwischen neu eingelesen, tun sie nichts.
    const punkte = k.items.map((it) => (it.onClick ? { ...it, onClick: () => { if (card.peek()?.scan === k.scan) it.onClick!(); } } : it));
    void zeigeMenue(punkte, k.x, k.y).catch((e) => console.error(e)).finally(() => { if (kontextMenue.peek() === k) { kontextMenue.value = null; if (document.activeElement === document.body) k.zurueck?.focus(); } });
  }, [k]);
  return NATIV ? null : <KontextMenueHtml />;
}

// ---------- Dialog ----------
const tippen = () => matchMedia('(pointer: coarse)').matches;
/** Wie im Original: der Fokus zurück, wo er vorher war, sonst in die oberste Ebene. */
function fokusZurueck(vorher: HTMLElement | null) {
  if (vorher?.isConnected) vorher.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    if (vorher?.isConnected && !vorher.closest('[inert]') && !vorher.matches(':disabled')) { vorher.focus({ preventScroll: true }); if (document.activeElement === vorher) return; }
    const oben = [...document.querySelectorAll<HTMLElement>('.modal-content')].at(-1) ?? [...document.querySelectorAll<HTMLElement>('.nav-page:not([hidden])')].at(-1);
    (oben ?? document.querySelector<HTMLElement>('.app-body .split-sidebar[tabindex]'))?.focus({ preventScroll: true });
  });
}
/** Zweiter Klick eines Doppelklicks, der den Dialog eben geöffnet hat: tut nichts im Dialog. */
const doppelklickWeg = (auf: number) => (e: MouseEvent) => { if (e.detail > 1 && Date.now() - auf < 700) { e.preventDefault(); e.stopPropagation(); } };
function titelText(titel: ComponentChildren): string | undefined {
  if (typeof titel === 'string') return titel;
  const p = (titel as any)?.props;
  return typeof p?.t === 'string' ? [p.t, p.u].filter(Boolean).join(', ') : undefined;
}
const einzeilig = (t: EventTarget | null) => t instanceof HTMLInputElement && ['text', 'number', 'url', 'email'].includes(t.type);

/** Knöpfe, mit denen ein Dialog von sich aus zugeht: dann braucht er keinen weiteren. */
const ZU_WORT = /^(Abbrechen|Schließen|Fertig|Später|Nicht jetzt|Nein|Nein, .+|OK)$/;
/**
 * Dialoge haben auf dem Mac kein X. Wo das Original keins hätte (`fest`, `ohneX`) oder unten schon ein Knopf zum
 * Schließen steht, kommt nichts dazu, sonst „Abbrechen“ (neben einem Hauptknopf, auch bei „Titel hinzufügen“, wo er im Dialog steht) oder „Schließen“.
 */
function useSchliessWort(ref: { current: HTMLElement | null }, aus: boolean): string | null {
  const [wort, setWort] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || aus) { setWort(null); return; }
    const pruefe = () => {
      const k = [...el.querySelectorAll<HTMLElement>('.modal-footer button:not(.mac-zu)')];
      setWort(k.some((b) => ZU_WORT.test(b.textContent?.trim() ?? '')) ? null : k.some((b) => b.matches('.btn-primary, .btn-danger')) || el.querySelector('.ablage') ? 'Abbrechen' : 'Schließen');
    };
    pruefe();
    const mo = new MutationObserver(pruefe);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [aus]);
  return wort;
}

/**
 * Dialog wie ein Mac-Fenster vor dem Fenster: Titel links ohne X, unten rechts die Knöpfe, ganz rechts der Hauptknopf,
 * unten links, was im Original oben links steht. Verhalten wie im Original (Escape über fenster.tsx, Fokus, `enter`);
 * dazu drückt Enter den Hauptknopf auch, wenn der Fokus auf keinem Feld oder Knopf steht.
 */
export function Dialog({ titel, zu, children, footer, groesse = 'md', start, end, fest, flush, ohneKopf, ohneX, ariaLabel, enter, rollbar }: { rollbar?: boolean; enter?: () => void; titel: ComponentChildren; zu: () => void; children: ComponentChildren; footer?: ComponentChildren; groesse?: DialogGroesse; start?: ComponentChildren; end?: ComponentChildren; fest?: boolean; flush?: boolean; ohneKopf?: boolean; ohneX?: boolean; ariaLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const auf = useRef(Date.now());
  useSchliesser(zu, fest);
  const ebene = useContext(EbenenKontext);
  useLayoutEffect(() => {
    // Tritt dieser Dialog an die Stelle eines anderen, gilt, was vor dem ersten war (wie im Original).
    const vorher = ebene?.davor ?? (document.activeElement as HTMLElement | null);
    if (ebene) ebene.davor = vorher;
    // Nur Textfelder: auf dem Mac nehmen Kästchen, Auswahlpunkte und Aufklappmenüs den Fokus nicht von selbst.
    const wahl = tippen() ? '[autofocus]:not(input):not(textarea):not(:disabled), .btn-primary:not(:disabled)'
      : '[autofocus]:not(:disabled), input:not([type=hidden], [type=checkbox], [type=radio], [type=range]):not(:disabled), textarea:not(:disabled), .btn-primary:not(:disabled)';
    (ref.current?.querySelector<HTMLElement>(wahl) ?? ref.current)?.focus({ preventScroll: true });
    const el = ref.current;
    if (el && !el.getAttribute('aria-label')) {
      const h = el.querySelector<HTMLElement>('.modal-body h1, .modal-body h2');
      if (h) { h.id ||= `m${++feldNr}`; el.setAttribute('aria-labelledby', h.id); }
    }
    return () => fokusZurueck(vorher);
  }, []);
  const wort = useSchliessWort(ref, !!fest || !!ohneX);
  // Der Zurück-Pfeil eines Dialogs mit Schritten bleibt vor dem Titel; ein Menü steht unten links.
  const zurueck = (start as VNode<any> | undefined)?.props?.icon === 'chevron-left';
  const links = zurueck ? null : start;
  const taste = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat) return;
    const t = e.target as HTMLElement;
    if (enter && einzeilig(t) && t.closest('.modal-body')) { e.preventDefault(); enter(); return; }
    if (t !== ref.current && !t.matches('input[type=checkbox], input[type=radio], input[type=range]')) return;
    const haupt = [...ref.current!.querySelectorAll<HTMLButtonElement>('.modal-footer .btn-primary')].at(-1);
    if (haupt && !haupt.disabled) { e.preventDefault(); haupt.click(); }
  };
  return (
    <div class="modal d-block" tabIndex={-1} onClickCapture={doppelklickWeg(auf.current)}>
      <div class={`modal-dialog sheet modal-${groesse}2`}>
        <div class="modal-content" role="dialog" aria-modal="true" aria-label={ariaLabel ?? (titelText(titel) || undefined)} ref={ref} tabIndex={-1} onKeyDown={taste}>
          {ohneKopf ? null : <HeaderBar class="modal-header flat" flat start={zurueck ? start : undefined} title={titel} />}
          <div class={`modal-body${flush ? ' flush' : ''}`} {...(rollbar ? { tabIndex: 0, autofocus: true } : {})}>{children}</div>
          {footer || links || end || wort ? (
            <div class="modal-footer">
              {links ? <div class="fuss-links">{links}</div> : null}
              {end ? <div class="fuss-rechts">{end}</div> : null}
              {footer}
              {wort ? <Knopf class="mac-zu" onClick={zu}>{wort}</Knopf> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Frage wie NSAlert: Zeichen der App, Text mittig, zwei gleich breite Knöpfe. Fokus und Tasten wie im Original. */
function FrageDialog({ a, zu }: { a: FrageArgs; zu: (w?: boolean) => void }): VNode {
  const ref = useRef<HTMLDivElement>(null);
  const auf = useRef(Date.now());
  useSchliesser(() => zu(false));
  const art = a.art ?? 'suggested';
  useLayoutEffect(() => {
    const vorher = document.activeElement as HTMLElement | null;
    const feld = tippen() ? null : ref.current?.querySelector<HTMLElement>('input, textarea, select');
    const knopf = ref.current?.querySelector<HTMLElement>(art === 'destructive' ? '.modal-footer .btn:first-child' : '.modal-footer .btn:last-child');
    (feld ?? knopf ?? ref.current)?.focus({ preventScroll: true });
    return () => fokusZurueck(vorher);
  }, []);
  return (
    <div class="modal d-block alert-dialog" tabIndex={-1} onClickCapture={doppelklickWeg(auf.current)}>
      <div class="modal-dialog modal-sm2">
        <div class={`modal-content${a.extra ? ' mit-extra' : ''}`} role="alertdialog" aria-modal="true" aria-label={a.titel} ref={ref} tabIndex={-1}>
          <div class="modal-body">
            <img class="alert-zeichen" src={appIcon} alt="" />
            <div class="alert-heading">{a.titel}</div>
            {a.text ? <div class="alert-text text-pre">{a.text}</div> : null}
            {a.extra ? <div class="alert-extra" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); /* Ein Zahlenfeld meldet seinen Wert erst beim Verlassen. */ (e.target as HTMLElement).blur(); zu(true); } }}>{a.extra()}</div> : null}
          </div>
          <div class="modal-footer">
            <Knopf pill onClick={() => zu(false)}>{a.nein ?? 'Abbrechen'}</Knopf>
            <Knopf pill art={art} onClick={() => zu(true)}>{a.ja}</Knopf>
          </div>
        </div>
      </div>
    </div>
  );
}
setzeFrageDialog(FrageDialog);
