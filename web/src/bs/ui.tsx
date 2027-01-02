// Bausteine der Web-Version: Bootstrap-Markup in der Form der Adwaita-Bausteine der Linux-App.
// GTK-Baustein → hier:
//   Adw.HeaderBar → HeaderBar        Adw.PreferencesGroup → Group     Adw.ActionRow → Row
//   Adw.EntryRow → EntryRow          Adw.SwitchRow → SwitchRow        Adw.ComboRow → ComboRow
//   Gtk.CheckButton (Radio) → CheckRow   Adw.SpinRow → SpinRow        Adw.ExpanderRow → ExpanderRow
//   Adw.StatusPage → StatusPage      Adw.Dialog → Dialog              Gtk.MenuButton → Menu
//   Adw.NavigationPage → Page        Adw.Clamp → Clamp                Adw.Banner → Banner
// Symbole: Bootstrap Icons (<Icon name="printer" />).
import type { ButtonHTMLAttributes, ComponentChildren, HTMLAttributes, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState, useContext } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { card } from '../../../src/app/state';
import { entpackt } from './entpacken';
import { kopiereText } from './zwischenablage';
import { ebeneGeoeffnet, fehlerText, meldeFehler, menueOffen, pop, setzeFrageDialog, useSchliesser, type FrageArgs, EbenenKontext, flach, schmal } from './fenster';

export function Icon({ name, class: cls, label }: { name: string; class?: string; label?: string }) {
  return <i class={`bi bi-${name}${cls ? ' ' + cls : ''}`} aria-hidden={label ? undefined : 'true'} aria-label={label} role={label ? 'img' : undefined} />;
}

type Knopfart = 'suggested' | 'destructive' | 'flat' | 'default';
const knopfKlasse = (art: Knopfart = 'default') => (art === 'suggested' ? 'btn-primary' : art === 'destructive' ? 'btn-danger' : art === 'flat' ? 'btn-flat' : 'btn-secondary');

export interface KnopfProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'icon' | 'label'> {
  art?: Knopfart;
  pill?: boolean;
  icon?: string;
  /** Nur Symbol: dann ist label der Tooltip und der Name für Screenreader. */
  label?: string;
  busy?: boolean;
  disabled?: boolean;
  circular?: boolean;
}
/** Gtk.Button: grau (default), lila (suggested), rot (destructive), flach (flat), rund (pill). */
export function Knopf({ art, pill, icon, label, busy, children, class: cls, circular, disabled, ...rest }: KnopfProps) {
  const nurSymbol = !children && !!icon;
  const c = ['btn', knopfKlasse(art), pill && 'rounded-pill', nurSymbol && 'btn-icon', circular && 'circular', cls].filter(Boolean).join(' ');
  return (
    <button type="button" class={c} title={nurSymbol ? label : undefined} aria-label={nurSymbol ? label : undefined} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span class="spinner-border spinner-border-sm" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children ?? (!nurSymbol ? label : null)}
    </button>
  );
}

// ---------- Kopfleiste ----------
export function HeaderBar({ start, title, end, flat, class: cls }: { start?: ComponentChildren; title?: ComponentChildren; end?: ComponentChildren; flat?: boolean; class?: string }) {
  return (
    <header class={`headerbar${flat ? ' flat' : ''}${cls ? ' ' + cls : ''}`}>
      <div class="hb-start">{start}</div>
      <div class="headerbar-title">{title !== undefined ? (typeof title === 'string' ? <span class="window-title">{title}</span> : title) : null}</div>
      <div class="hb-end">{end}</div>
    </header>
  );
}

// Das Hauptmenü kommt aus app.tsx (wie setzeFrageDialog: ui.tsx kennt app.tsx nicht).
let Hauptmenue: () => VNode | null = () => null;
export function setzeHauptmenue(f: typeof Hauptmenue) { Hauptmenue = f; }

/** Unterseite mit Kopfleiste und Zurück-Knopf (Adw.NavigationPage). Der Inhalt scrollt. Rechts das Hauptmenü
 *  wie in der Linux-App, außer `ohneMenue`. Escape und Zurück im Browser tun dasselbe wie der Zurück-Knopf. */
export function Page({ titel, children, end, zurueck = pop, fest, breit, zweispaltig, voll, ohneScroll, unten, ohneMenue }: { titel: string; children: ComponentChildren; end?: ComponentChildren; zurueck?: () => void; /** lässt sich gerade nicht verlassen */ fest?: boolean; breit?: boolean; /** ab 1000 px breit, für zwei Spalten (.zwei-spalten) */ zweispaltig?: boolean; voll?: boolean; ohneScroll?: boolean; unten?: ComponentChildren; ohneMenue?: boolean }) {
  useSchliesser(zurueck, fest);
  return (
    <>
      <HeaderBar start={<Knopf art="flat" icon="chevron-left" label="Zurück" disabled={fest} onClick={zurueck} />} title={titel} end={<>{end}{ohneMenue ? null : <Hauptmenue />}</>} />
      {ohneScroll ? children : (
        <div class="scroller">
          <div class={`clamp${breit ? ' wide' : ''}${zweispaltig ? ' zweispaltig' : ''}${voll ? ' full' : ''}`}>{children}</div>
        </div>
      )}
      {unten}
    </>
  );
}

export function Clamp({ children, breit, class: cls }: { children: ComponentChildren; breit?: boolean; class?: string }) {
  return <div class={`clamp${breit ? ' wide' : ''}${cls ? ' ' + cls : ''}`}>{children}</div>;
}

// ---------- Gruppen und Zeilen ----------
export function Group({ title, desc, suffix, children, class: cls, ohneListe }: { title?: ComponentChildren; desc?: ComponentChildren; suffix?: ComponentChildren; children?: ComponentChildren; class?: string; ohneListe?: boolean }) {
  return (
    <section class={`pref-group${cls ? ' ' + cls : ''}`}>
      {title || desc || suffix ? (
        <div class="pref-group-head">
          <div class="head-text">
            {title ? <h2 class="pref-group-title">{title}</h2> : null}
            {desc ? <p class="pref-group-desc">{desc}</p> : null}
          </div>
          {suffix}
        </div>
      ) : null}
      {ohneListe ? children : <div class="list-group boxed">{children}</div>}
    </section>
  );
}

export interface RowProps {
  title: ComponentChildren;
  subtitle?: ComponentChildren;
  icon?: string;
  /** Farbe des Symbols: warning, accent, success, danger */
  iconTone?: 'warning' | 'accent' | 'success' | 'danger';
  prefix?: ComponentChildren;
  suffix?: ComponentChildren;
  onClick?: (e: MouseEvent) => void;
  /** Only for a row without onClick (a div). */
  onDblClick?: (e: MouseEvent) => void;
  /** A click anywhere on a row without onClick (a div), buttons inside included. */
  onRowClick?: (e: MouseEvent) => void;
  /** Pfeil rechts: führt zu einer Unterseite */
  chevron?: boolean;
  /** Pfeil schräg: öffnet etwas außerhalb */
  extern?: boolean;
  disabled?: boolean;
  /** Adw „property“: kleiner Titel oben, Wert groß */
  property?: boolean;
  active?: boolean;
  class?: string;
  titleClass?: string;
  /** Weitere Attribute für eine Zeile ohne onClick (div): Fokus, Tasten, Rolle. */
  attrs?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | number | undefined>;
  /** Weitere Attribute für eine Zeile mit onClick (Knopf): Kontextmenü, Kennung. */
  knopfAttrs?: HTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string | number | undefined>;
}
const toneClass = (t?: RowProps['iconTone']) => (t === 'warning' ? 'text-warning-adw' : t === 'accent' ? 'text-accent' : t === 'success' ? 'text-success-adw' : t === 'danger' ? 'text-danger-adw' : '');
export function Row({ title, subtitle, icon, iconTone, prefix, suffix, onClick, onDblClick, onRowClick, chevron, extern, disabled, property, active, class: cls, titleClass, attrs, knopfAttrs }: RowProps) {
  const inhalt = (
    <>
      {icon || prefix ? <span class="row-prefix">{icon ? <Icon name={icon} class={toneClass(iconTone)} /> : null}{prefix}</span> : null}
      <span class="row-text">
        <span class={`row-title${titleClass ? ' ' + titleClass : ''}`}>{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </span>
      {suffix || chevron || extern ? (
        <span class="row-suffix">
          {suffix}
          {chevron ? <Icon name="chevron-right" /> : null}
          {extern ? <Icon name="box-arrow-up-right" class="dim-label" /> : null}
        </span>
      ) : null}
    </>
  );
  const c = `list-group-item row-item${property ? ' property' : ''}${active ? ' active' : ''}${disabled ? ' disabled-row' : ''}${cls ? ' ' + cls : ''}`;
  if (onClick) return <button type="button" class={`${c} list-group-item-action`} onClick={onClick} disabled={disabled} aria-current={active || undefined} {...(knopfAttrs as object)}>{inhalt}</button>;
  return <div class={c} onClick={onRowClick} onDblClick={onDblClick} {...attrs}>{inhalt}</div>;
}

let feldNr = 0;
const FELD = 'f';
const useFeldId = () => useRef(`${FELD}${++feldNr}`).current;

export function EntryRow({ title, value, onInput, onBlur, onEnter, type = 'text' as any, multiline, suffix, placeholder, autoFocus, disabled, maxLength }: { title: string; value: string; onInput: (v: string) => void; onBlur?: () => void; onEnter?: () => void; type?: any; multiline?: boolean; suffix?: ComponentChildren; placeholder?: string; autoFocus?: boolean; disabled?: boolean; maxLength?: number }) {
  const id = useFeldId();
  return (
    <div class="list-group-item row-item entry-row">
      <span class="entry-wrap">
        <label for={id}>{title}</label>
        {multiline ? (
          <textarea id={id} rows={3} value={value} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} onInput={(e) => onInput(e.currentTarget.value)} onBlur={onBlur} />
        ) : (
          <input id={id} type={type} value={value} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} maxLength={maxLength} onBlur={onBlur} onInput={(e) => onInput(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />
        )}
      </span>
      {suffix ? <span class="row-suffix">{suffix}</span> : null}
    </div>
  );
}

export function SwitchRow({ title, subtitle, checked, onChange, disabled, icon, tooltip }: { title: ComponentChildren; subtitle?: ComponentChildren; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; icon?: string; tooltip?: string }) {
  const id = useFeldId();
  return (
    <label class={`list-group-item row-item list-group-item-action${disabled ? ' disabled-row' : ''}`} for={id} style={{ cursor: 'pointer' }} title={tooltip}>
      {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
      <span class="row-text">
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </span>
      <span class="row-suffix form-check form-switch m-0 p-0">
        <input class="form-check-input ms-0" type="checkbox" role="switch" id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.currentTarget.checked)} />
      </span>
    </label>
  );
}

/** Kästchen oder Auswahlpunkt am Anfang der Zeile (Gtk.CheckButton als Präfix). */
export function CheckRow({ title, subtitle, checked, onChange, radio, name, disabled, suffix }: { title: ComponentChildren; subtitle?: ComponentChildren; checked: boolean; onChange: (v: boolean) => void; radio?: boolean; name?: string; disabled?: boolean; suffix?: ComponentChildren }) {
  const id = useFeldId();
  return (
    <label class={`list-group-item row-item list-group-item-action${disabled ? ' disabled-row' : ''}`} for={id} style={{ cursor: 'pointer' }}>
      <span class="row-prefix">
        <input class="form-check-input" type={(radio ? 'radio' : 'checkbox') as any} name={name as any} id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.currentTarget.checked)} />
      </span>
      <span class="row-text">
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </span>
      {suffix ? <span class="row-suffix">{suffix}</span> : null}
    </label>
  );
}

export interface Option<T> { value: T; label: string; disabled?: boolean }
let messen: CanvasRenderingContext2D | null = null;
const textBreite = (t: string, font: string) => {
  messen ??= typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (!messen) return 0;
  messen.font = font;
  return messen.measureText(t).width;
};
/**
 * Breite der Auswahl nach dem gewählten Wert (der Browser nähme die längste Möglichkeit) und ob sie unter die
 * Beschriftung muss: dann in voller Breite der Zeile.
 */
function useAuswahlBreite(label: string) {
  const zeile = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const z = zeile.current, sel = z?.querySelector<HTMLSelectElement>('select'), text = z?.querySelector<HTMLElement>('.row-title');
    if (!z || !sel || typeof ResizeObserver === 'undefined') return;
    const cs = getComputedStyle(sel);
    const w = Math.ceil(textBreite(label, cs.font) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4);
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

export function ComboRow<T extends string | number>({ title, subtitle, value, options, onChange, disabled, icon }: { title: ComponentChildren; subtitle?: ComponentChildren; value: T; options: Option<T>[]; onChange: (v: T) => void; disabled?: boolean; icon?: string }) {
  const id = useFeldId();
  const i = options.findIndex((o) => o.value === value);
  const zeile = useAuswahlBreite(options[i]?.label ?? '');
  return (
    <div ref={zeile} class={`list-group-item row-item combo-row${disabled ? ' disabled-row' : ''}`}>
      {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
      <label class="row-text" for={id}>
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </label>
      <select id={id} class="form-select" value={String(i)} disabled={disabled} onChange={(e) => onChange(options[Number(e.currentTarget.value)].value)}>
        {options.map((o, k) => <option key={k} value={String(k)} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Zahl aus einem Feld, mit Komma oder Punkt. Was keine ist, gibt null. */
export function feldZahl(text: string): number | null {
  const t = text.trim().replace(',', '.');
  return t && Number.isFinite(Number(t)) ? Number(t) : null;
}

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
        <input id={id} {...(halbe ? { type: 'text', inputMode: 'decimal' as const } : { type: 'number', min, max, step })} class="form-control text-end numeric" style={{ width: '5.5em' }} value={zeige(value)} disabled={disabled} onChange={(e) => {
          // Leer ist keine Zahl: die alte bleibt, wo 0 nicht geht. Und im Feld steht immer, was gilt (99 wird 12).
          const f = e.currentTarget;
          const v = feldZahl(f.value);
          f.value = zeige(v === null && (min > 0 || f.value.trim()) ? value : setze(v ?? 0));
        }} />
        {einheit ? <span class="dim-label">{einheit}</span> : null}
        <span class="btn-group">
          <Knopf icon="dash" label="Weniger" disabled={disabled || value <= min} onClick={() => setze(value - step)} />
          <Knopf icon="plus" label="Mehr" disabled={disabled || value >= max} onClick={() => setze(value + step)} />
        </span>
      </span>
    </div>
  );
}

/** Zeile mit Schieberegler darunter (Gtk.Scale in einer Zeile). */
export function ScaleRow({ title, subtitle, value, min, max, step = 1, onChange, anzeige, disabled }: { title: ComponentChildren; subtitle?: ComponentChildren; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; anzeige?: string; disabled?: boolean }) {
  const id = useFeldId();
  return (
    <div class={`list-group-item${disabled ? ' disabled-row' : ''}`} style={{ paddingTop: 10, paddingBottom: 10 }}>
      <label class="d-flex gap-2 align-items-baseline" for={id}>
        <span class="flex-grow-1">{title}{subtitle ? <span class="d-block row-sub dim-label" style={{ fontSize: '0.875rem' }}>{subtitle}</span> : null}</span>
        {anzeige !== undefined ? <span class="numeric dim-label">{anzeige}</span> : null}
      </label>
      <input id={id} type="range" class="form-range" min={min} max={max} step={step} value={value} disabled={disabled} onInput={(e) => onChange(Number(e.currentTarget.value))} />
    </div>
  );
}

/** `knoepfe`: Knöpfe rechts in der Zeile, nur solange sie aufgeklappt ist. */
export function ExpanderRow({ title, subtitle, icon, prefix, children, offen: start = false, suffix, knoepfe }: { title: ComponentChildren; subtitle?: ComponentChildren; icon?: string; prefix?: ComponentChildren; children: ComponentChildren; offen?: boolean; suffix?: ComponentChildren; knoepfe?: ComponentChildren }) {
  const [offen, setOffen] = useState(start);
  const kopf = (
    <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
      {icon || prefix ? <span class="row-prefix">{icon ? <Icon name={icon} /> : prefix}</span> : null}
      <span class="row-text">
        <span class="row-title">{title}</span>
        {subtitle ? <span class="row-sub">{subtitle}</span> : null}
      </span>
      <span class="row-suffix">{suffix}<Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
    </button>
  );
  return (
    <>
      {knoepfe ? <div class="expander-kopf">{kopf}{offen ? <span class="expander-knoepfe">{knoepfe}</span> : null}</div> : kopf}
      {offen ? <div class="list-group-item p-0 expander-body"><div class="list-group list-group-flush">{children}</div></div> : null}
    </>
  );
}

/** Eine Aufklappzeile mit Knopf daneben (kein Knopf im Knopf); wird es eng, rutscht der Knopf unter den Titel. */
export function Aufklapp({ title, subtitle, prefix, knopf, children, offen: start = false, onAuf }: { title: ComponentChildren; subtitle?: ComponentChildren; prefix?: ComponentChildren; knopf?: ComponentChildren; children: ComponentChildren; offen?: boolean; onAuf?: (offen: boolean) => void }) {
  const [offen, setOffen] = useState(start);
  return (
    <>
      <div class="list-group-item row-item gesund-zeile">
        <button type="button" class="gesund-auf" aria-expanded={offen} onClick={() => { setOffen(!offen); onAuf?.(!offen); }}>
          {prefix ? <span class="row-prefix">{prefix}</span> : null}
          <span class="row-text"><span class="row-title">{title}</span>{subtitle ? <span class="row-sub">{subtitle}</span> : null}</span>
          <Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" />
        </button>
        {knopf ? <span class="gesund-knopf">{knopf}</span> : null}
      </div>
      {offen ? <div class="list-group-item p-0 expander-body"><div class="list-group list-group-flush">{children}</div></div> : null}
    </>
  );
}

// ---------- Seiten ohne Inhalt, Hinweise ----------
/** Die Ziffer vor einer nummerierten Zeile: überall gleich, lila in eigener Spalte. */
export const SchrittNr = ({ n }: { n: number }) => <span class="zeilen-nr title-3 text-accent numeric">{n}</span>;

export function StatusPage({ icon, img, bild, title, desc, children, compact, class: cls }: { icon?: string; img?: string; bild?: ComponentChildren; title: ComponentChildren; desc?: ComponentChildren; children?: ComponentChildren; compact?: boolean; class?: string }) {
  return (
    <div class={`status-page${compact ? ' compact' : ''}${cls ? ' ' + cls : ''}`}>
      {bild ?? (img ? <img class="status-img" src={img} alt="" /> : icon ? <Icon name={icon} class="status-icon" /> : null)}
      <h1 class={compact ? 'title-2' : 'title-1'}>{title}</h1>
      {desc ? <p class="status-desc text-pre">{desc}</p> : null}
      {children ? <div class="status-child">{children}</div> : null}
    </div>
  );
}

export function Callout({ tone = 'info', children, icon }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ComponentChildren; icon?: string }) {
  const sym = icon ?? (tone === 'warning' ? 'exclamation-triangle' : tone === 'danger' ? 'exclamation-octagon' : tone === 'success' ? 'check-circle' : 'info-circle');
  return (
    <div class={`alert alert-${tone} d-flex gap-2 align-items-start mb-3`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={sym} class={tone === 'warning' ? 'text-warning-adw mt-1' : tone === 'danger' ? 'text-danger-adw mt-1' : tone === 'success' ? 'text-success-adw mt-1' : 'mt-1'} />
      <div class="min-w-0 flex-grow-1">{children}</div>
    </div>
  );
}

export function Banner({ children, knopf }: { children: ComponentChildren; knopf?: ComponentChildren }) {
  return <div class="banner-adw">{children}{knopf}</div>;
}

export function Spinner({ gross }: { gross?: boolean }) {
  return <span class="spinner-border" style={gross ? { width: 48, height: 48 } : undefined} role="status" aria-label="Bitte warten" />;
}

export function Progress({ wert, label }: { wert?: number; label?: string }) {
  const unbestimmt = wert === undefined;
  return (
    <div class="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={unbestimmt ? undefined : Math.round(wert! * 100)}>
      <div class={`progress-bar${unbestimmt ? ' progress-bar-striped progress-bar-animated w-100' : ''}`} style={unbestimmt ? undefined : { width: `${Math.round(Math.max(0, Math.min(1, wert!)) * 100)}%` }} />
    </div>
  );
}

// ---------- Menü ----------
/** Oberer und unterer Rand, zwischen denen ein Menü an `el` ganz zu sehen ist (im Fenster, im rollenden Bereich, über
 *  der Reiterleiste unten). */
function menuPlatz(el: HTMLElement): [number, number] {
  let oben = 0, unten = innerHeight;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const st = getComputedStyle(p);
    if (/(auto|scroll|hidden|clip)/.test(st.overflowY)) {
      const r = p.getBoundingClientRect();
      oben = Math.max(oben, r.top);
      unten = Math.min(unten, r.bottom);
      break;
    }
  }
  const leiste = document.querySelector<HTMLElement>('.view-switcher-bar');
  if (leiste && !el.closest('.modal')) {
    const t = leiste.getBoundingClientRect().top;
    if (t > oben + 120) unten = Math.min(unten, t);
  }
  return [oben, unten];
}
export interface MenuItem { label?: string; onClick?: () => void; danger?: boolean; disabled?: boolean; divider?: boolean; icon?: string; checked?: boolean; header?: string; /** Taste dafür; zeigt nur das Menü von Windows */ kuerzel?: string; /** nur im KontextMenue: eine Zahl zum Ändern, das Menü bleibt offen */ zahl?: { wert: () => number; min: number; max: number; onWert: (n: number) => void } }
/** Einträge in Abschnitte teilen: ein { header } beginnt einen, der nächste { header } oder { divider } endet ihn. Vorleser nennen seinen Namen (role="group"). */
function abschnitte(items: MenuItem[]): { titel?: string; items: { it: MenuItem; i: number }[] }[] {
  const out: { titel?: string; items: { it: MenuItem; i: number }[] }[] = [{ items: [] }];
  items.forEach((it, i) => {
    if (it.header) out.push({ titel: it.header, items: [] });
    else { if (it.divider && out.at(-1)!.titel) out.push({ items: [] }); out.at(-1)!.items.push({ it, i }); }
  });
  return out;
}

/**
 * Gtk.MenuButton mit Menü. Abschnitte trennt ein Eintrag { divider: true }, { header } ist ihre Überschrift. Das Menü klappt nach oben, wenn unten
 * kein Platz ist, und rollt, wenn es auch dort nicht passt. Am Handy kommt es als Blatt von unten über die ganze Breite, sonst
 * fehlten dort Einträge. Escape schließt es, der Fokus geht an den Knopf zurück.
 */
export function Menu({ icon = 'three-dots-vertical', label, text, items, end = true, art = 'flat', circular, class: cls }: { icon?: string; label: string; text?: ComponentChildren; items: MenuItem[]; end?: boolean; art?: Knopfart; circular?: boolean; class?: string }) {
  const [offen, setOffen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const knopf = () => ref.current?.querySelector<HTMLElement>(':scope > button');
  // Als Popover liegt das Blatt über allem, auch aus Kopfleiste, Seitenleiste und Dialog heraus. Alte Browser ohne Popover: wie am Computer.
  const blatt = (schmal.value || flach.value) && 'popover' in HTMLElement.prototype;
  // Sofort beim Aufklappen (nicht erst nach dem Zeichnen): eine schnelle Escape-Taste trifft schon das Menü.
  useLayoutEffect(() => {
    if (!offen) return;
    // Der zweite Klick eines Doppelklicks auf den Knopf klappt es nicht gleich wieder zu (fenster.tsx).
    ebeneGeoeffnet();
    const weg = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOffen(false); };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setOffen(false); knopf()?.focus(); }
      else if (e.key === 'Tab') setOffen(false);
    };
    document.addEventListener('pointerdown', weg, true);
    window.addEventListener('keydown', taste, true);
    ref.current?.querySelector<HTMLElement>('.dropdown-item:not(:disabled)')?.focus();
    const abmelden = menueOffen(() => { setOffen(false); knopf()?.focus(); });
    return () => { abmelden(); document.removeEventListener('pointerdown', weg, true); window.removeEventListener('keydown', taste, true); };
  }, [offen]);
  useLayoutEffect(() => {
    const m = ref.current?.querySelector<HTMLElement>('.dropdown-menu');
    const k = knopf();
    if (!m || !k) return;
    if (blatt) { m.parentElement!.showPopover(); return; }
    // Unten zu wenig Platz und oben mehr: nach oben klappen; die Höhe höchstens so groß wie der Platz. Platz ist bis
    // zum Rand dessen, was rollt (das Menü in der Seitenleiste von Sticker drucken endet über ihrer Fußleiste) und
    // über der Reiterleiste unten, nicht die Fensterhöhe.
    const kb = k.getBoundingClientRect();
    const [rand0, rand1] = menuPlatz(ref.current!);
    const unten = rand1 - kb.bottom - 8, oben = kb.top - rand0 - 8;
    const hoch = m.scrollHeight;
    if (hoch > unten && oben > unten) {
      Object.assign(m.style, { top: 'auto', bottom: '100%', marginTop: '0', marginBottom: '4px', maxHeight: `${Math.round(oben)}px` });
    } else m.style.maxHeight = `${Math.round(Math.max(Math.min(120, hoch), unten))}px`;
    // Ragt das Menü über den Rand, rückt es so weit, dass es ganz zu sehen ist.
    const b = m.getBoundingClientRect();
    const dx = b.right > innerWidth - 8 ? innerWidth - 8 - b.right : b.left < 8 ? 8 - b.left : 0;
    if (dx) m.style.transform = `translateX(${Math.round(dx)}px)`;
  }, [offen, blatt]);
  // Pfeile hoch und runter, Pos1 und Ende springen zum ersten und letzten Eintrag.
  const pfeile = (e: KeyboardEvent) => {
    if (!offen || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const alle = [...(ref.current?.querySelectorAll<HTMLElement>('.dropdown-item:not(:disabled)') ?? [])];
    const i = alle.indexOf(document.activeElement as HTMLElement);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? alle.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : alle.length - 1)) % alle.length;
    alle[n]?.focus();
  };
  const liste = () => (
    <ul class={`dropdown-menu show${end ? ' dropdown-menu-end' : ''}`} role="menu" style={blatt ? undefined : { position: 'absolute', [end ? 'right' : 'left']: 0, top: '100%', marginTop: 4 }}>
      {abschnitte(items).flatMap(({ titel, items: teil }) => { const zeilen = teil.map(({ it, i }) =>
        it.divider ? <li key={i} role="none"><hr class="dropdown-divider" /></li> : (
          <li key={i} role="none">
            {/* Erst der Fokus zurück an den Knopf: ein Dialog, der aufgeht, gibt ihn beim Schließen dorthin zurück. */}
            <button type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} class={`dropdown-item d-flex align-items-center gap-2${it.danger ? ' text-danger-adw' : ''}`} disabled={it.disabled} onClick={() => { knopf()?.focus(); setOffen(false); it.onClick?.(); }}>
              {it.icon ? <Icon name={it.icon} /> : null}
              <span class="flex-grow-1">{it.label}</span>
              {it.checked ? <Icon name="check-lg" /> : null}
            </button>
          </li>
        ),
      ); return titel ? [<li key={titel} role="none"><div class="dropdown-header" aria-hidden="true">{titel}</div><ul class="list-unstyled" role="group" aria-label={titel}>{zeilen}</ul></li>] : zeilen; })}
    </ul>
  );
  return (
    <div class={`dropdown${cls ? ' ' + cls : ''}`} ref={ref} onKeyDown={pfeile}>
      <Knopf art={art} icon={icon} label={label} circular={circular} {...(text && text !== label ? { 'aria-label': label, title: label } : {})} aria-haspopup="menu" aria-expanded={offen} onClick={() => setOffen(!offen)}>{text}</Knopf>
      {!offen ? null : blatt ? <div class="menu-blatt" popover="manual" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === e.currentTarget) { e.stopPropagation(); setOffen(false); knopf()?.focus(); } }}>{liste()}</div> : liste()}
    </div>
  );
}

// ---------- Dialog ----------
export type DialogGroesse = 'sm' | 'md' | 'lg' | 'xl';
/** Bedienung mit dem Finger: dann geht der Fokus nicht von selbst in ein Textfeld (die Tastatur ginge sofort auf). */
const tippen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/**
 * Ein Dialog geht zu: der Fokus zurück, wo er vorher war. Ist das nicht mehr da (die Seite darunter hat sich geändert,
 * z. B. nach fertiger Übertragung), in die oberste Ebene statt auf die Seite.
 */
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

/**
 * Adw.Dialog: Kopfleiste mit Titel und X, Inhalt scrollt, Knöpfe unten (footer) oder oben (start/end wie in GTK:
 * „Abbrechen“ links, Hauptknopf rechts). Escape und Zurück im Browser schließen ihn (über fenster.tsx), außer `fest`.
 * Ein Klick daneben schließt nicht (wie GTK): sonst wäre Getipptes ohne Rückfrage weg.
 */
/** Name des Dialogs für Vorleser: der Titel als Text, bei einem zweizeiligen Titel (Eigenschaften t, u) beide Zeilen. */
function titelText(titel: ComponentChildren): string | undefined {
  if (typeof titel === 'string') return titel;
  const p = (titel as any)?.props;
  return typeof p?.t === 'string' ? [p.t, p.u].filter(Boolean).join(', ') : undefined;
}
/** Ein einzeiliges Feld, in dem Enter den Dialog übernimmt (nicht Schalter, Regler, Suche und mehrzeiliger Text). */
const einzeilig = (t: EventTarget | null) => t instanceof HTMLInputElement && ['text', 'number', 'url', 'email'].includes(t.type);
export function Dialog({ titel, zu, children, footer, groesse = 'md', start, end, fest, flush, ohneKopf, ohneX, ariaLabel, enter, rollbar }: { /** Nur Text zum Lesen: der Inhalt bekommt den Fokus und rollt mit den Pfeiltasten */ rollbar?: boolean; /** Enter in einem Textfeld: wie der Hauptknopf (nur angeben, solange er sich drücken lässt) */ enter?: () => void; titel: ComponentChildren; zu: () => void; children: ComponentChildren; footer?: ComponentChildren; groesse?: DialogGroesse; start?: ComponentChildren; end?: ComponentChildren; fest?: boolean; flush?: boolean; ohneKopf?: boolean; /** Kein X oben (der Dialog hat „Fertig“); Escape und Zurück schließen trotzdem */ ohneX?: boolean; /** Name für Vorleser, wenn der Titel kein Text ist */ ariaLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const auf = useRef(Date.now());
  const ebene = useContext(EbenenKontext);
  useSchliesser(zu, fest);
  useLayoutEffect(() => {
    // Tritt dieser Dialog an die Stelle eines anderen („Titel hinzufügen“: Wählen, dann Ansehen), gilt, was vor dem ersten war.
    const vorher = ebene?.davor ?? (document.activeElement as HTMLElement | null);
    if (ebene) ebene.davor = vorher;
    // Ein gesperrtes Feld nimmt keinen Fokus: dann das nächste.
    const wahl = tippen() ? '[autofocus]:not(input):not(textarea):not(:disabled), .btn-primary:not(:disabled)'
      : '[autofocus]:not(:disabled), input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), .btn-primary:not(:disabled)';
    (ref.current?.querySelector<HTMLElement>(wahl) ?? ref.current)?.focus({ preventScroll: true });
    // Ohne Titel als Text (Über Dudelino): der Name für Vorleser ist die erste Überschrift.
    const el = ref.current;
    if (el && !el.getAttribute('aria-label')) {
      const h = el.querySelector<HTMLElement>('.modal-body h1, .modal-body h2');
      if (h) { h.id ||= `${FELD}${++feldNr}`; el.setAttribute('aria-labelledby', h.id); }
    }
    return () => fokusZurueck(vorher);
  }, []);
  // Der Inhalt hat gewechselt und der Knopf mit dem Fokus ist weg („Dateien werden gelesen …“): der Fokus bleibt im Dialog.
  useLayoutEffect(() => {
    if (document.activeElement === document.body && [...document.querySelectorAll('.modal-content')].at(-1) === ref.current) ref.current?.focus({ preventScroll: true });
  });
  // Rollt der Inhalt, trennt eine Linie die Knöpfe unten von ihm (.fuss-linie); sonst stieße er abgeschnitten an sie.
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(':scope > .modal-body');
    if (!footer || !el || typeof ResizeObserver === 'undefined') return;
    const masse = new ResizeObserver(() => ref.current?.classList.toggle('fuss-linie', el.scrollHeight > el.clientHeight + 1));
    const alle = () => { masse.disconnect(); masse.observe(el); for (const k of el.children) masse.observe(k); };
    const kinder = new MutationObserver(alle);
    kinder.observe(el, { childList: true });
    alle();
    return () => { masse.disconnect(); kinder.disconnect(); };
  }, [!!footer]);
  return (
    <div class="modal d-block" tabIndex={-1} onClickCapture={doppelklickWeg(auf.current)}>
      <div class={`modal-dialog modal-dialog-centered modal-dialog-scrollable sheet modal-${groesse}2`}>
        <div class="modal-content" role="dialog" aria-modal="true" aria-label={ariaLabel ?? (titelText(titel) || undefined)} ref={ref} tabIndex={-1}>
          {ohneKopf ? null : (
            <HeaderBar
              class="modal-header flat"
              flat
              start={start}
              title={titel}
              end={<>{end}{fest || ohneX ? null : <Knopf art="flat" circular icon="x-lg" label="Schließen" onClick={zu} />}</>}
            />
          )}
          <div class={`modal-body${flush ? ' flush' : ''}`} {...(rollbar ? { tabIndex: 0, autofocus: true } : {})} onKeyDown={enter ? (e) => { if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && !e.repeat && einzeilig(e.target)) { e.preventDefault(); enter(); } } : undefined}>{children}</div>
          {footer ? <div class="modal-footer">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}

/** Adw.AlertDialog (über frage() in fenster.tsx). Bei einer zerstörenden Frage steht der Fokus auf „Abbrechen“. */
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
      <div class="modal-dialog modal-dialog-centered modal-sm2">
        <div class="modal-content" role="alertdialog" aria-modal="true" aria-label={a.titel} ref={ref} tabIndex={-1}>
          <div class="modal-body">
            <div class="alert-heading">{a.titel}</div>
            {a.text ? <div class="text-pre">{a.text}</div> : null}
            {a.extra ? <div class="alert-extra" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); /* Ein Zahlenfeld meldet seinen Wert erst beim Verlassen. */ (e.target as HTMLElement).blur(); zu(true); } }}>{a.extra()}</div> : null}
          </div>
          <div class="modal-footer">
            <Knopf onClick={() => zu(false)}>{a.nein ?? 'Abbrechen'}</Knopf>
            <Knopf art={art === 'default' ? 'default' : art} onClick={() => zu(true)}>{a.ja}</Knopf>
          </div>
        </div>
      </div>
    </div>
  );
}
setzeFrageDialog(FrageDialog);

// ---------- Bild mit Zoom ----------

/**
 * Die Vektorfassung eines Bilds (Lötplan als .svgz, bleibt beim Zoomen scharf). .svgz ist gzip-gepackt; ein Server ohne
 * „Content-Encoding: gzip“ liefert es gepackt, darum hier entpacken. Kommt es schon entpackt an, geht es so. Klappt
 * etwas nicht (ohne Netz, Datei fehlt), bleibt das PNG. `wartet`: noch nicht da und auch nicht gescheitert.
 */
/** An SVG without the parts (groups with partID) in `ids`, e.g. the direct speaker wires of a Lötplan (as GTK lp-zeichnen.js). */
export function ohneTeile(svg: string, ids: string[]): string {
  const weg = new Set(ids);
  return svg.replace(/<g(\s[^>]*?partID="(\d+)"[^>]*?)>/g, (ganz, attr: string, id: string) => (weg.has(id) ? `<g${attr} display="none">` : ganz));
}
function useVektor(url?: string, ohne?: string[], versuch = 0): { url?: string; wartet: boolean; weg: () => void } {
  const [bild, setBild] = useState<{ von: string; url?: string } | null>(null);
  const von = `${url}?${ohne?.join(',') ?? ''}#${versuch}`;
  useEffect(() => {
    if (!url) return;
    let an = true;
    let fertig: string | undefined;
    (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      const text = await entpackt(new Uint8Array(await r.arrayBuffer()));
      if (!an) return;
      fertig = URL.createObjectURL(new Blob([ohne?.length ? ohneTeile(new TextDecoder().decode(text), ohne) : (text as BlobPart)], { type: 'image/svg+xml' }));
      setBild({ von, url: fertig });
    })().catch(() => { if (an) setBild({ von }); });
    return () => { an = false; if (fertig) URL.revokeObjectURL(fertig); };
  }, [von]);
  return { url: bild?.von === von ? bild.url : undefined, wartet: !!url && bild?.von !== von, weg: () => setBild({ von }) };
}
const ZOOM_MAX = 8;
/**
 * Bild, das per Zoom größer wird (Lötplan, Stickerblatt), wie der Plan in loetplan.ts der Linux-App: 100 % = passt ganz
 * in den Platz (`start="width"`: passt in die Breite), bis 800 %. Unter dem Bild Prozent, „Kleiner“, „Ganz zeigen“,
 * „Größer“; Strg+Mausrad (auch zwei Finger am Touchpad) zoomt um den Zeiger, Doppelklick wechselt zwischen ganz und
 * groß, Ziehen mit der Maus schiebt, + − 0 auf der Tastatur, zwei Finger zoomen das Bild. `vektor`: dasselbe Bild als .svgz (scharf beim Zoomen); `src` ist dann nur der Rückfall. `behalten`: Zoom und Stelle bleiben, wenn das Bild wechselt (Schritte eines Plans). `blatt`: das Bild liegt
 * auf einem weißen Blatt (Lötplan), die Leiste darunter auf dem Fenster. Ist es kleiner als der Platz, steht es in der
 * Mitte. Lädt das Bild nicht, steht der Zustand als Text da, mit „Noch einmal“.
 */
export function ZoomBild({ src, vektor, ohne, alt, children, start = 'fit', behalten, blatt, netzGesagt, wartet }: { src?: string; vektor?: string; /** Parts (partID) the vector picture leaves out. */ ohne?: string[]; alt: string; children?: ComponentChildren; start?: 'fit' | 'width'; behalten?: boolean; blatt?: boolean; /** A banner above already says there is no internet: the picture only says it did not load. */ netzGesagt?: boolean; /** `src` is still the previous picture. */ wartet?: boolean }) {
  const [zoom, setZoom] = useState(1);
  const [fehler, setFehler] = useState(false);
  const [versuch, setVersuch] = useState(0);
  const svg = useVektor(vektor, ohne, versuch);
  // Die großen PNGs der Gesamtpläne liegen nirgends bei. Darum immer auf das Vektorbild warten und das PNG erst nehmen,
  // wenn das nicht geht. Sonst meldet das fehlende PNG „Bild nicht gefunden“, bevor der Plan da ist.
  const zuletzt = useRef<string | undefined>(undefined);
  const zeigt = svg.url ?? (svg.wartet ? (behalten ? zuletzt.current : undefined) : src);
  // Nur ein Vektorbild bleibt stehen, bis das nächste da ist; ein gescheitertes PNG nicht.
  zuletzt.current = svg.url ?? (svg.wartet ? zuletzt.current : undefined);
  const finger = useRef(new Map<number, { x: number; y: number }>());
  const zwei = useRef<{ d0: number; z0: number } | null>(null);
  const [natur, setNatur] = useState<[number, number] | null>(null);
  const [platz, setPlatz] = useState<[number, number]>([0, 0]);
  const box = useRef<HTMLDivElement>(null);
  const jetzt = useRef(1);
  jetzt.current = zoom;
  const anker = useRef<{ fx: number; fy: number; x: number; y: number } | null>(null);
  const zieht = useRef<{ x: number; y: number; l: number; t: number; id: number } | null>(null);
  const ersterSrc = useRef(true);
  useEffect(() => {
    if (ersterSrc.current) { ersterSrc.current = false; return; }
    setFehler(false);
    if (!behalten) { setZoom(1); box.current?.scrollTo(0, 0); }
  }, [src]);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    const messen = () => setPlatz([b.clientWidth, b.clientHeight]);
    messen();
    const ro = new ResizeObserver(messen);
    ro.observe(b);
    // Strg+Mausrad: nicht passiv, sonst zoomt der Browser die ganze Seite.
    const rad = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = b.getBoundingClientRect();
      // Nach der Stärke der Drehung: Touchpads und fein rastende Mausräder schicken viele kleine Schritte,
      // die sonst jeder 15 % zählten, das Bild sprang dann in großen Sätzen. Eine Raste = 15 %.
      const schritt = e.deltaMode === 1 ? -e.deltaY / 3 : e.deltaMode === 2 ? -e.deltaY : -e.deltaY / 100;
      zoomeUm(jetzt.current * Math.pow(1.15, Math.max(-3, Math.min(3, schritt))), e.clientX - r.left, e.clientY - r.top);
    };
    b.addEventListener('wheel', rad, { passive: false });
    return () => { ro.disconnect(); b.removeEventListener('wheel', rad); };
  }, []);
  const zoomeUm = (neu: number, x?: number, y?: number) => {
    neu = Math.min(ZOOM_MAX, Math.max(1, neu));
    const b = box.current;
    if (!b || Math.abs(neu - jetzt.current) < 0.001) return;
    const px = x ?? b.clientWidth / 2, py = y ?? b.clientHeight / 2;
    // Was unter dem Zeiger liegt, bleibt dort liegen.
    anker.current = { fx: (b.scrollLeft + px) / Math.max(1, b.scrollWidth), fy: (b.scrollTop + py) / Math.max(1, b.scrollHeight), x: px, y: py };
    jetzt.current = neu;
    setZoom(neu);
  };
  useLayoutEffect(() => {
    const b = box.current, a = anker.current;
    if (!b || !a) return;
    anker.current = null;
    b.scrollLeft = a.fx * b.scrollWidth - a.x;
    b.scrollTop = a.fy * b.scrollHeight - a.y;
  }, [zoom]);

  const RAND = 12;
  const basis = natur && platz[0] > 2 * RAND ? (start === 'width' ? (platz[0] - 2 * RAND) / natur[0] : Math.min((platz[0] - 2 * RAND) / natur[0], (platz[1] - 2 * RAND) / natur[1])) : 0;
  const breite = natur && basis ? Math.max(40, Math.round(natur[0] * basis * zoom)) : undefined;
  const gross = zoom > 1.01;
  const ohneNetz = typeof navigator !== 'undefined' && navigator.onLine === false;

  const taste = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomeUm(zoom * 1.25); }
    else if (e.key === '-') { e.preventDefault(); zoomeUm(zoom / 1.25); }
    else if (e.key === '0') { e.preventDefault(); zoomeUm(1); }
  };
  const abstand = () => { const [a, b] = [...finger.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const runter = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      finger.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (finger.current.size === 2) zwei.current = { d0: abstand(), z0: jetzt.current };
      return;
    }
    if (e.pointerType !== 'mouse' || e.button !== 0 || !gross) return;
    const b = box.current!;
    zieht.current = { x: e.clientX, y: e.clientY, l: b.scrollLeft, t: b.scrollTop, id: e.pointerId };
    b.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const ziehen = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && finger.current.has(e.pointerId)) {
      finger.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = zwei.current, b = box.current;
      if (p && b && finger.current.size === 2) {
        const [a, c] = [...finger.current.values()];
        const r = b.getBoundingClientRect();
        zoomeUm(p.z0 * (abstand() / p.d0), (a.x + c.x) / 2 - r.left, (a.y + c.y) / 2 - r.top);
      }
      return;
    }
    const z = zieht.current, b = box.current;
    if (!z || !b || z.id !== e.pointerId) return;
    b.scrollLeft = z.l - (e.clientX - z.x);
    b.scrollTop = z.t - (e.clientY - z.y);
  };
  const los = (e: PointerEvent) => {
    zieht.current = null;
    finger.current.delete(e.pointerId);
    if (finger.current.size < 2) zwei.current = null;
  };
  const doppel = (e: MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    zoomeUm(gross ? 1 : 2.5, e.clientX - r.left, e.clientY - r.top);
  };

  return (
    <div class="zoom-bild d-flex flex-column h-100 min-w-0">
      <div ref={box} class={`zoom-flaeche flex-grow-1${blatt ? ' blatt' : ''}${gross ? ' gross' : ''}${zieht.current ? ' zieht' : ''}`} tabIndex={0} aria-label={alt} onKeyDown={taste}
        onPointerDown={runter} onPointerMove={ziehen} onPointerUp={los} onPointerCancel={los} onDblClick={doppel}>
        {children ? <div style={{ width: `${zoom * 100}%` }}>{children}</div>
          : fehler ? (
            <div class="status-page compact">
              <Icon name="image" class="status-icon" />
              <p class="title-4">{ohneNetz ? (netzGesagt ? 'Bild nicht geladen' : 'Keine Verbindung zum Internet') : 'Bild nicht gefunden'}</p>
              <Knopf pill onClick={() => { setFehler(false); setVersuch(versuch + 1); }}>Noch einmal versuchen</Knopf>
            </div>
          ) : src && !zeigt ? <Spinner gross /> : src ? (
            <img key={versuch} src={zeigt} data-src={src} alt={alt} draggable={false} aria-busy={svg.wartet || wartet || undefined}
              onLoad={(e) => { const i = e.currentTarget; setFehler(false); if (i.naturalWidth > 0 && i.naturalHeight > 0) setNatur([i.naturalWidth, i.naturalHeight]); else if (!svg.url) setNatur([1, 1]); }}
              onError={() => { if (svg.url) svg.weg(); else if (!svg.wartet) setFehler(true); }}
              style={breite ? { width: breite, maxWidth: 'none' } : { maxWidth: '100%', maxHeight: '100%' }} />
          ) : null}
      </div>
      <div class="zoom-leiste">
        <span class="dim-label numeric flex-grow-1 text-end">{gross ? `${Math.round(zoom * 100)} %` : ''}</span>
        <span class="btn-group">
          <Knopf icon="zoom-out" label="Kleiner" disabled={!gross} onClick={() => zoomeUm(zoom / 1.25)} />
          <Knopf icon="arrows-angle-contract" label="Ganz zeigen" disabled={!gross} onClick={() => zoomeUm(1)} />
          <Knopf icon="zoom-in" label="Größer" disabled={zoom >= ZOOM_MAX} onClick={() => zoomeUm(zoom * 1.25)} />
        </span>
      </div>
    </div>
  );
}

/** Ein Befehl fürs Terminal mit Kopieren-Knopf. */
export function Befehl({ cmd }: { cmd: string }) {
  const [ok, setOk] = useState(false);
  const kopieren = () => kopiereText(cmd).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }, (e) => meldeFehler(`Kopieren ging nicht: ${fehlerText(e)}`));
  return <div class="list-group boxed"><Row title={<code class="text-break">{cmd}</code>} suffix={<Knopf art="flat" icon={ok ? 'check-lg' : 'copy'} label="Kopieren" onClick={kopieren} />} /></div>;
}

// ---------- Auswahlgruppen mit der Tastatur ----------
/**
 * Knöpfe mit role="radio" in einer role="radiogroup" (Umschalter, Aussehen, Farben, Ansicht): die Gruppe ist ein
 * Tab-Halt (der gewählte Knopf), Pfeile wechseln die Wahl, Pos1 und Ende springen zum ersten und letzten, wie es
 * Vorleser von einer Auswahlgruppe erwarten. Echte Radios (CheckRow) macht der Browser selbst.
 */
const RADIO = 'button[role="radio"]';
const radiosIn = (g: Element) => [...g.querySelectorAll<HTMLButtonElement>(RADIO)].filter((b) => b.closest('[role="radiogroup"]') === g);
function tabHalte() {
  for (const g of document.querySelectorAll('[role="radiogroup"]')) {
    const alle = radiosIn(g);
    if (!alle.length) continue;
    const an = alle.find((b) => b.getAttribute('aria-checked') === 'true' && !b.disabled) ?? alle.find((b) => !b.disabled);
    for (const b of alle) {
      const soll = b === an ? '0' : '-1';
      if (b.getAttribute('tabindex') !== soll) b.setAttribute('tabindex', soll);
    }
  }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  let geplant = false;
  const planen = () => {
    if (geplant) return;
    geplant = true;
    queueMicrotask(() => { geplant = false; tabHalte(); });
  };
  new MutationObserver(planen).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'disabled'] });
  document.addEventListener('keydown', (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.(RADIO) as HTMLButtonElement | null;
    const g = b?.closest('[role="radiogroup"]');
    if (!b || !g || e.altKey || e.ctrlKey || e.metaKey) return;
    const schritt = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!schritt && e.key !== 'Home' && e.key !== 'End') return;
    const alle = radiosIn(g).filter((x) => !x.disabled);
    if (!alle.length) return;
    e.preventDefault();
    const i = alle.indexOf(b);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? alle.length - 1 : (i + schritt + alle.length) % alle.length;
    const ziel = alle[n];
    ziel.focus();
    if (ziel.getAttribute('aria-checked') !== 'true') ziel.click();
  });
}

// ---------- Kontextmenü (Rechtsklick, langes Drücken) ----------
/** Das offene Kontextmenü: wo und was darin steht. Es gibt höchstens eins. */
export const kontextMenue = signal<{ x: number; y: number; items: MenuItem[]; zurueck?: HTMLElement | null; scan?: unknown } | null>(null);

/** Öffnet ein Kontextmenü an der Stelle des Zeigers (wie Gtk.PopoverMenu ohne Pfeil). */
export function zeigeKontextMenue(x: number, y: number, items: MenuItem[], zurueck?: HTMLElement | null) {
  kontextMenue.value = { x, y, items, zurueck, scan: card.peek()?.scan };
}

/** Nach `beiLang` baut sich die Liste oft um, das Loslassen träfe dann eine andere Zeile: der nächste Klick zählt nirgends. */
function klickSchlucken() {
  const weg = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); ab(); };
  const ab = () => { clearTimeout(uhr); window.removeEventListener('click', weg, true); window.removeEventListener('pointerdown', ab, true); };
  const uhr = setTimeout(ab, 3000);
  window.addEventListener('click', weg, true);
  window.addEventListener('pointerdown', ab, true);
}

/**
 * Rechtsklick und langes Drücken mit dem Finger (iOS meldet dafür kein contextmenu). Gibt die Handler für ein Element.
 * Nach einem langen Drücken zählt das Loslassen nicht als Klick. `beiLang`: was langes Drücken statt des Menüs tut.
 */
export function useKontext(oeffne: (x: number, y: number, el: HTMLElement) => void, beiLang?: () => void) {
  const lang = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const geoeffnet = useRef(0);
  const weg = () => { if (lang.current) { clearTimeout(lang.current.t); lang.current = null; } };
  return {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      if (Date.now() - geoeffnet.current < 800) return;
      // Android meldet das lange Drücken selbst, oft kurz vor der Uhr unten.
      if (beiLang && (lang.current || (e as PointerEvent).pointerType === 'touch')) { weg(); geoeffnet.current = Date.now(); klickSchlucken(); beiLang(); return; }
      oeffne(e.clientX, e.clientY, e.currentTarget as HTMLElement);
    },
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      weg();
      const el = e.currentTarget as HTMLElement;
      lang.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => { lang.current = null; geoeffnet.current = Date.now(); if (beiLang) { navigator.vibrate?.(10); klickSchlucken(); beiLang(); } else oeffne(e.clientX, e.clientY, el); }, 550) };
    },
    onPointerMove: (e: PointerEvent) => { if (lang.current && Math.hypot(e.clientX - lang.current.x, e.clientY - lang.current.y) > 10) weg(); },
    onPointerUp: weg,
    onPointerCancel: weg,
    onClickCapture: (e: MouseEvent) => { if (Date.now() - geoeffnet.current < 800) { e.preventDefault(); e.stopPropagation(); } },
  };
}

/** „Anzahl − 3 +“ im Kontextmenü (Gtk.SpinButton im PopoverMenu). */
function MenueZahl({ label, zahl }: { label: string; zahl: NonNullable<MenuItem['zahl']> }) {
  const n = zahl.wert(), auf = zahl.onWert;
  return (
    <li role="group" aria-label={label} class="menue-zahl d-flex align-items-center gap-1">
      <span class="flex-grow-1">{label}</span>
      <Knopf art="flat" icon="dash-lg" label="Weniger" role="menuitem" disabled={n <= zahl.min} onClick={() => auf(n - 1)} />
      <span class="numeric text-center" aria-live="polite">{n}</span>
      <Knopf art="flat" icon="plus-lg" label="Mehr" role="menuitem" disabled={n >= zahl.max} onClick={() => auf(n + 1)} />
    </li>
  );
}

export function KontextMenue() {
  const k = kontextMenue.value;
  const ref = useRef<HTMLUListElement>(null);
  const zu = (fokus = true) => { const z = kontextMenue.peek()?.zurueck; kontextMenue.value = null; if (fokus) z?.focus(); };
  useLayoutEffect(() => {
    const m = ref.current;
    if (!k || !m) return;
    ebeneGeoeffnet();
    // Ganz zu sehen: rückt vom rechten und unteren Rand weg.
    const b = m.getBoundingClientRect();
    m.style.left = `${Math.max(8, Math.min(k.x, innerWidth - b.width - 8))}px`;
    m.style.top = `${Math.max(8, k.y + b.height > innerHeight - 8 ? k.y - b.height : k.y)}px`;
    m.querySelector<HTMLElement>('.dropdown-item:not(:disabled)')?.focus();
    const draussen = (e: Event) => { if (!m.contains(e.target as Node)) zu(false); };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); zu(); }
      else if (e.key === 'Tab') zu(false);
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        const alle = [...m.querySelectorAll<HTMLElement>('.dropdown-item:not(:disabled), .menue-zahl button:not(:disabled)')];
        const i = alle.indexOf(document.activeElement as HTMLElement);
        alle[e.key === 'Home' ? 0 : e.key === 'End' ? alle.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : alle.length - 1)) % alle.length]?.focus();
      }
    };
    const rollen = () => zu(false);
    document.addEventListener('pointerdown', draussen, true);
    window.addEventListener('keydown', taste, true);
    window.addEventListener('resize', rollen);
    document.addEventListener('scroll', rollen, true);
    // Seine Punkte meinen, was beim Öffnen da war: Wer weggeht oder die SD-Karte neu einliest, öffnet es neu (daten 3).
    window.addEventListener('blur', rollen);
    document.addEventListener('visibilitychange', rollen);
    const folgen = effect(() => { if (card.value?.scan !== k.scan) rollen(); });
    const abmelden = menueOffen(() => zu());
    return () => { abmelden(); folgen(); window.removeEventListener('blur', rollen); document.removeEventListener('visibilitychange', rollen); document.removeEventListener('pointerdown', draussen, true); window.removeEventListener('keydown', taste, true); window.removeEventListener('resize', rollen); document.removeEventListener('scroll', rollen, true); };
  }, [k]);
  if (!k) return null;
  return (
    <ul ref={ref} class="dropdown-menu show kontext-menue" role="menu" style={{ position: 'fixed', left: k.x, top: k.y, zIndex: 1080 }} onContextMenu={(e) => e.preventDefault()}>
      {k.items.map((it, i) =>
        it.divider ? <li key={i} role="none"><hr class="dropdown-divider" /></li> : it.zahl ? <MenueZahl key={i} label={it.label ?? ''} zahl={it.zahl} /> : (
          <li key={i} role="none">
            <button type="button" role="menuitem" class={`dropdown-item d-flex align-items-center gap-2${it.danger ? ' text-danger-adw' : ''}`} disabled={it.disabled} onClick={() => { zu(false); it.onClick?.(); }}>
              {it.icon ? <Icon name={it.icon} /> : null}
              <span class="flex-grow-1">{it.label}</span>
            </button>
          </li>
        ),
      )}
    </ul>
  );
}
