// Die Bausteine der Windows-App: dieselben Namen, Eigenschaften und Klassen-Haken wie src/bs/ui.tsx, gebaut aus Fluent UI
// React v9 von Microsoft. vite.desk.config.ts gibt den Seiten diese Datei; hier kommt mit '../../bs/ui' das Original.
// Was hier nicht steht (ZoomBild, Befehl, useKontext …), kommt unverändert von dort; dessen Knöpfe und Symbole macht roh.tsx
// zu Fluent-Bausteinen, ebenso die übrigen <button class="btn">, <select class="form-select"> … der Seiten.
import { createContext, type ComponentChildren, type VNode } from 'preact';
import { effect } from '@preact/signals';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  Accordion, AccordionHeader, AccordionItem, AccordionPanel, Button, Checkbox, Dialog as FDialog, DialogActions, DialogContent, DialogSurface, DialogTitle, Input, Menu as FMenu,
  MenuDivider, MenuGroup, MenuGroupHeader, MenuItem as FMenuItem, MenuItemRadio, MenuList, MenuPopover, MenuTrigger, MessageBar, MessageBarActions, MessageBarBody, ProgressBar,
  Radio, Select, Slider, SpinButton, Spinner as FSpinner, Switch, Textarea, Tooltip,
} from '@fluentui/react-components';
import { PROBEN } from '../../bs/foto';
import {
  kontextMenue, type DialogGroesse, type KnopfProps, type MenuItem, type Option, type RowProps,
} from '../../bs/ui';
import { card } from '../../../../src/app/state';
import { EbenenKontext, ebeneGeoeffnet, menueOffen, pop, seiten, setzeFrageDialog, useSchliesser, type FrageArgs } from '../../bs/fenster';
import { SYMBOLE } from './symbole';

export * from '../../bs/ui';

const klassen = (...k: (string | false | null | undefined)[]) => k.filter(Boolean).join(' ');

// ---------- Symbole und Knöpfe ----------
const gemeldet = new Set<string>();
export function Icon({ name, class: cls, label }: { name: string; class?: string; label?: string }) {
  const S = SYMBOLE[name] as any;
  if (!S) {
    if (PROBEN && !gemeldet.has(name)) { gemeldet.add(name); console.error(`Symbol „${name}“ fehlt in src/desk/win/symbole.ts`); }
    return null;
  }
  return <S className={klassen('bi', `bi-${name}`, cls)} aria-label={label} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} />;
}

/**
 * Escape, während ein Hinweis zu sehen ist: Fluent verschluckt die Taste und schließt nur den Hinweis. In Windows schließt
 * sie Dialog oder Seite trotzdem. Fluent hört an document in der Fangphase zu, also davor und danach.
 */
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.hinweis')) e.preventDefault = () => undefined; }, true);
  document.documentElement.addEventListener('keydown', (e) => { if (e.key === 'Escape') delete (e as { preventDefault?: () => void }).preventDefault; }, true);
}

/** Hinweis beim Darüberfahren; ohne Text nur das Kind. */
export function Hinweis({ text, children }: { text?: string; children: VNode }) {
  return text ? <Tooltip content={{ children: text, className: 'hinweis' } as any} relationship="inaccessible" withArrow={false}>{children as any}</Tooltip> : children;
}

/** Button von Fluent: grau (default), lila (suggested), rot (destructive). „flat“ ist nur als Symbol ohne Rand, mit Text sieht
 *  es wie die anderen aus, damit man es als Knopf erkennt. Rund und Pille gibt es hier nicht. */
export function Knopf({ art = 'default', pill: _pill, circular: _rund, icon, label, busy, children, class: cls, disabled, title, ...rest }: KnopfProps) {
  const nurSymbol = !children && !!icon;
  const c = klassen('btn', art === 'suggested' ? 'btn-primary' : art === 'destructive' ? 'btn-danger' : art === 'flat' ? 'btn-flat' : 'btn-secondary', nurSymbol && 'btn-icon', cls as string);
  // Ein grauer Knopf bekommt keine Mausereignisse, der Hinweis von Fluent bliebe aus: der Grund steht dann als title da.
  const grau = !!disabled && !!title;
  const knopf = (
    <Button
      type="button" className={c} title={grau ? title as string : undefined} disabled={(disabled as boolean) || busy} aria-busy={busy || undefined} aria-label={nurSymbol ? label : undefined}
      appearance={art === 'suggested' || art === 'destructive' ? 'primary' : art === 'flat' && (nurSymbol || String(cls ?? '').startsWith('btn-icon')) ? 'subtle' : 'secondary'}
      icon={busy ? <FSpinner size="tiny" aria-hidden /> as any : icon ? <Icon name={icon} /> as any : undefined}
      {...(rest as any)}
    >
      {(children ?? (!nurSymbol ? label : null)) as any}
    </Button>
  );
  return <Hinweis text={grau ? undefined : (title as string) ?? (nurSymbol ? label : undefined)}>{knopf}</Hinweis>;
}

// ---------- Kopf einer Seite ----------
/** Links Titel (davor der Pfeil zurück), rechts die Befehle, wie in den Windows-Einstellungen. */
export function HeaderBar({ start, title, end, flat, class: cls }: { start?: ComponentChildren; title?: ComponentChildren; end?: ComponentChildren; flat?: boolean; class?: string }) {
  return (
    <header class={klassen('headerbar', flat && 'flat', cls)}>
      {start ? <div class="hb-start">{start}</div> : null}
      <div class="headerbar-title">{title !== undefined ? (typeof title === 'string' ? <span class="window-title">{title}</span> : title) : null}</div>
      <div class="hb-end">{end}</div>
    </header>
  );
}

/** Zusätzliche Befehle im Kopf einer Seite, nach ihrem Titel (system.tsx: Tastenkürzel auf „Hilfe“). */
export const seitenBefehle: Record<string, () => VNode> = {};

export function Page({ titel, children, end, zurueck = pop, fest, breit, zweispaltig, voll, ohneScroll, unten }: { titel: string; children: ComponentChildren; end?: ComponentChildren; zurueck?: () => void; /** lässt sich gerade nicht verlassen */ fest?: boolean; breit?: boolean; zweispaltig?: boolean; voll?: boolean; ohneScroll?: boolean; unten?: ComponentChildren; ohneMenue?: boolean }) {
  useSchliesser(zurueck, fest);
  const Mehr = seitenBefehle[titel];
  // „Hilfe“ und „Einstellungen“ sind Punkte der Leiste: dorthin und zurück geht es über sie, wie bei den Reitern.
  const e = useContext(EbenenKontext);
  const punkt = e?.art === 'seite' && (e.tag === 'hilfe' || e.tag === 'einstellungen') && seiten.value[0]?.id === e.id;
  return (
    <>
      <HeaderBar class={klassen('seiten-kopf', (voll || ohneScroll) && 'voll')} start={punkt ? undefined : <Knopf art="flat" icon="arrow-left" label="Zurück" disabled={fest} onClick={zurueck} />} title={titel} end={<>{end}{Mehr ? <Mehr /> : null}</>} />
      {ohneScroll ? children : (
        <div class="scroller">
          <div class={klassen('clamp', breit && 'wide', zweispaltig && 'zweispaltig', voll && 'full')}>{children}</div>
        </div>
      )}
      {unten}
    </>
  );
}

// ---------- Gruppen und Zeilen (wie die Karten der Windows-Einstellungen) ----------
let feldNr = 0;
const useFeldId = () => useRef(`w${++feldNr}`).current;

const toneClass = (t?: RowProps['iconTone']) => (t === 'warning' ? 'text-warning-adw' : t === 'accent' ? 'text-accent' : t === 'success' ? 'text-success-adw' : t === 'danger' ? 'text-danger-adw' : '');
const Texte = ({ title, subtitle, titleClass }: { title: ComponentChildren; subtitle?: ComponentChildren; titleClass?: string }) => (
  <>
    <span class={klassen('row-title', titleClass)}>{title}</span>
    {subtitle ? <span class="row-sub">{subtitle}</span> : null}
  </>
);

export function Row({ title, subtitle, icon, iconTone, prefix, suffix, onClick, onDblClick, onRowClick, chevron, extern, disabled, property, active, class: cls, titleClass, attrs, knopfAttrs }: RowProps) {
  const inhalt = (
    <>
      {icon || prefix ? <span class="row-prefix">{icon ? <Icon name={icon} class={toneClass(iconTone)} /> : null}{prefix}</span> : null}
      <span class="row-text"><Texte title={title} subtitle={subtitle} titleClass={titleClass} /></span>
      {suffix || chevron || extern ? (
        <span class="row-suffix">
          {suffix}
          {chevron ? <Icon name="chevron-right" /> : null}
          {extern ? <Icon name="box-arrow-up-right" class="dim-label" /> : null}
        </span>
      ) : null}
    </>
  );
  const c = klassen('list-group-item row-item', property && 'property', active && 'active', disabled && 'disabled-row', cls);
  if (onClick) return <button type="button" class={`${c} list-group-item-action`} onClick={onClick} disabled={disabled} aria-current={active || undefined} {...(knopfAttrs as object)}>{inhalt}</button>;
  return <div class={c} onClick={onRowClick} onDblClick={onDblClick} {...attrs}>{inhalt}</div>;
}

/** Ein Feld wie in Windows: die Beschriftung darüber, darunter Input oder Textarea von Fluent. */
export function EntryRow({ title, value, onInput, onBlur, onEnter, type = 'text' as any, multiline, suffix, placeholder, autoFocus, disabled, maxLength }: { title: string; value: string; onInput: (v: string) => void; onBlur?: () => void; onEnter?: () => void; type?: any; multiline?: boolean; suffix?: ComponentChildren; placeholder?: string; autoFocus?: boolean; disabled?: boolean; maxLength?: number }) {
  const id = useFeldId();
  const gleich = { id, value, placeholder, disabled, autoFocus, maxLength, onBlur, onChange: (_e: unknown, d: { value: string }) => onInput(d.value) } as any;
  return (
    <div class="list-group-item row-item entry-row">
      <span class="entry-wrap">
        <label for={id}>{title}</label>
        <span class="entry-feld">
          {multiline ? <Textarea {...gleich} rows={3} resize="vertical" />
            : <Input {...gleich} type={type} onKeyDown={(e: any) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />}
          {suffix ? <span class="row-suffix">{suffix}</span> : null}
        </span>
      </span>
    </div>
  );
}

export function SwitchRow({ title, subtitle, checked, onChange, disabled, icon, tooltip }: { title: ComponentChildren; subtitle?: ComponentChildren; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; icon?: string; tooltip?: string }) {
  const id = useFeldId();
  return (
    <label class={klassen('list-group-item row-item list-group-item-action', disabled && 'disabled-row')} for={id} title={tooltip}>
      {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
      <span class="row-text"><Texte title={title} subtitle={subtitle} /></span>
      <span class="row-suffix"><Switch id={id} checked={checked} disabled={disabled} onChange={(_e, d) => onChange(d.checked)} /></span>
    </label>
  );
}

/** Kästchen oder Auswahlpunkt am Anfang der Zeile. */
export function CheckRow({ title, subtitle, checked, onChange, radio, name, disabled, suffix }: { title: ComponentChildren; subtitle?: ComponentChildren; checked: boolean; onChange: (v: boolean) => void; radio?: boolean; name?: string; disabled?: boolean; suffix?: ComponentChildren }) {
  const id = useFeldId();
  const gleich = { id, name, checked, disabled, onChange: (e: any) => onChange(e.currentTarget.checked) } as any;
  return (
    <label class={klassen('list-group-item row-item list-group-item-action', radio && 'radio-zeile', disabled && 'disabled-row')} for={id}>
      <span class="row-prefix">{radio ? <Radio {...gleich} value="" /> : <Checkbox {...gleich} />}</span>
      <span class="row-text"><Texte title={title} subtitle={subtitle} /></span>
      {suffix ? <span class="row-suffix">{suffix}</span> : null}
    </label>
  );
}

export function ComboRow<T extends string | number>({ title, subtitle, value, options, onChange, disabled, icon }: { title: ComponentChildren; subtitle?: ComponentChildren; value: T; options: Option<T>[]; onChange: (v: T) => void; disabled?: boolean; icon?: string }) {
  const id = useFeldId();
  const i = options.findIndex((o) => o.value === value);
  return (
    <div class={klassen('list-group-item row-item combo-row', disabled && 'disabled-row')}>
      {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
      <label class="row-text" for={id}><Texte title={title} subtitle={subtitle} /></label>
      <Select id={id} value={String(i)} disabled={disabled} onChange={(_e, d) => onChange(options[Number(d.value)].value)}>
        {options.map((o, k) => <option key={k} value={String(k)} disabled={o.disabled}>{o.label}</option>) as any}
      </Select>
    </div>
  );
}

export function SpinRow({ title, subtitle, value, min, max, step = 1, onChange, disabled, einheit }: { title: ComponentChildren; subtitle?: ComponentChildren; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; disabled?: boolean; einheit?: string }) {
  const id = useFeldId();
  // Getipptes kommt als displayValue; was keine Zahl ist, lässt den Wert, wie er war.
  const setze = (d: { value?: number | null; displayValue?: string }) => {
    const v = d.value ?? Number(String(d.displayValue ?? '').replace(',', '.').trim() || NaN);
    if (!Number.isFinite(v)) return value;
    const n = Math.min(max, Math.max(min, Math.round(v / step) * step));
    onChange(n);
    return n;
  };
  return (
    <div class={klassen('list-group-item row-item', disabled && 'disabled-row')}>
      <label class="row-text" for={id}><Texte title={title} subtitle={subtitle} /></label>
      {/* Übernehmen auch beim change des Felds, nicht erst, wenn Fluent den Fokus gehen sieht. */}
      <span class="row-suffix" onChange={(e: any) => { if (e.target instanceof HTMLInputElement) setze({ displayValue: e.target.value }); }}>
        <SpinButton id={id} className="numeric" value={value} min={min} max={max} step={step} disabled={disabled} incrementButton={{ 'aria-label': 'Mehr' }} decrementButton={{ 'aria-label': 'Weniger' }} onChange={(_e, d) => setze(d)} />
        {einheit ? <span class="dim-label">{einheit}</span> : null}
      </span>
    </div>
  );
}

/** Zeile mit Schieberegler darunter. */
export function ScaleRow({ title, subtitle, value, min, max, step = 1, onChange, anzeige, disabled }: { title: ComponentChildren; subtitle?: ComponentChildren; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; anzeige?: string; disabled?: boolean }) {
  const id = useFeldId();
  return (
    <div class={klassen('list-group-item scale-row', disabled && 'disabled-row')}>
      <label class="d-flex gap-2 align-items-baseline" for={id}>
        <span class="row-text flex-grow-1"><Texte title={title} subtitle={subtitle} /></span>
        {anzeige !== undefined ? <span class="numeric dim-label">{anzeige}</span> : null}
      </label>
      <Slider id={id} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(_e, d) => onChange(d.value)} />
    </div>
  );
}

/** `knoepfe`: Knöpfe rechts in der Zeile, nur solange sie aufgeklappt ist. */
export function ExpanderRow({ title, subtitle, icon, children, offen: start = false, suffix, knoepfe }: { title: ComponentChildren; subtitle?: ComponentChildren; icon?: string; children: ComponentChildren; offen?: boolean; suffix?: ComponentChildren; knoepfe?: ComponentChildren }) {
  const [offen, setOffen] = useState(start);
  return (
    <Accordion className={klassen('expander', offen && 'offen')} collapsible openItems={offen ? ['x'] : []} onToggle={() => setOffen(!offen)}>
      <AccordionItem value="x">
        <div class="expander-kopf">
          <AccordionHeader expandIconPosition="end" button={{ className: 'list-group-item list-group-item-action row-item' } as any}>
            {icon ? <span class="row-prefix"><Icon name={icon} /></span> : null}
            <span class="row-text"><Texte title={title} subtitle={subtitle} /></span>
            {suffix ? <span class="row-suffix">{suffix}</span> : null}
          </AccordionHeader>
          {knoepfe && offen ? <span class="expander-knoepfe">{knoepfe}</span> : null}
        </div>
        <AccordionPanel className="expander-body"><div class="list-group list-group-flush">{children}</div></AccordionPanel>
      </AccordionItem>
    </Accordion>
  );
}

// ---------- Seiten ohne Inhalt, Hinweise ----------
export function StatusPage({ icon, img, bild, title, desc, children, compact, class: cls }: { icon?: string; img?: string; bild?: ComponentChildren; title: ComponentChildren; desc?: ComponentChildren; children?: ComponentChildren; compact?: boolean; class?: string }) {
  return (
    <div class={klassen('status-page', compact && 'compact', cls)}>
      {bild ?? (img ? <img class="status-img" src={img} alt="" /> : icon ? <Icon name={icon} class="status-icon" /> : null)}
      <h1 class={compact ? 'title-2' : 'title-1'}>{title}</h1>
      {desc ? <p class="status-desc text-pre">{desc}</p> : null}
      {children ? <div class="status-child">{children}</div> : null}
    </div>
  );
}

const INTENT = { info: 'info', warning: 'warning', danger: 'error', success: 'success' } as const;
export function Callout({ tone = 'info', children, icon }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ComponentChildren; icon?: string }) {
  return (
    <MessageBar className={`alert alert-${tone}`} intent={INTENT[tone]} layout="multiline" role={tone === 'danger' ? 'alert' : 'status'} {...(icon ? { icon: <Icon name={icon} /> as any } : {})}>
      <MessageBarBody className="alert-text">{children as any}</MessageBarBody>
    </MessageBar>
  );
}

export function Banner({ children, knopf }: { children: ComponentChildren; knopf?: ComponentChildren }) {
  return (
    <MessageBar className="banner-adw" intent="info" layout="singleline">
      <MessageBarBody>{children as any}</MessageBarBody>
      {knopf ? <MessageBarActions>{knopf as any}</MessageBarActions> : null}
    </MessageBar>
  );
}

export function Spinner({ gross }: { gross?: boolean }) {
  return <FSpinner size={gross ? 'extra-large' : 'tiny'} className="spinner" role="status" aria-label="Bitte warten" />;
}

export function Progress({ wert, label }: { wert?: number; label?: string }) {
  return <ProgressBar className="progress" thickness="large" value={wert === undefined ? undefined : Math.max(0, Math.min(1, wert))} aria-label={label} />;
}

// ---------- Menü ----------
/** Der Dialog, in dem etwas steht: seine Menüs hängen in ihm (Seiten suchen dort nach dem offenen Menü). */
export const DialogOrt = createContext<HTMLElement | null>(null);

function Eintrag({ it, tun, gruppe }: { it: MenuItem; tun: (f?: () => void) => void; gruppe?: string }) {
  const c = klassen('dropdown-item', it.danger && 'text-danger-adw');
  const symbol = it.icon ? <Icon name={it.icon} /> as any : undefined;
  if (it.zahl) return <MenueZahl label={it.label ?? ''} zahl={it.zahl} />;
  if (it.checked !== undefined) return <MenuItemRadio className={c} name={gruppe!} value={it.label!} disabled={it.disabled} icon={symbol} onClick={() => tun(it.onClick)}>{it.label}</MenuItemRadio>;
  return <FMenuItem className={c} disabled={it.disabled} icon={symbol} secondaryContent={it.kuerzel} onClick={() => tun(it.onClick)}>{it.label}</FMenuItem>;
}
/** „Anzahl − 3 +“: eine Zahl zum Ändern, das Menü bleibt offen. */
function MenueZahl({ label, zahl }: { label: string; zahl: NonNullable<MenuItem['zahl']> }) {
  const n = zahl.wert();
  return (
    <div role="group" aria-label={label} class="menue-zahl">
      <span class="flex-grow-1">{label}</span>
      <Button size="small" appearance="subtle" className="btn" role="menuitem" icon={<Icon name="dash-lg" /> as any} aria-label="Weniger" disabled={n <= zahl.min} onClick={() => zahl.onWert(n - 1)} />
      <span class="numeric text-center" aria-live="polite">{n}</span>
      <Button size="small" appearance="subtle" className="btn" role="menuitem" icon={<Icon name="plus-lg" /> as any} aria-label="Mehr" disabled={n >= zahl.max} onClick={() => zahl.onWert(n + 1)} />
    </div>
  );
}
/** Der Inhalt eines Menüs; Einträge mit `checked` gehören bis zum nächsten Abschnitt zusammen. */
function Liste({ items, tun }: { items: MenuItem[]; tun: (f?: () => void) => void }) {
  const an: Record<string, string[]> = {};
  // Jeder Abschnitt mit Überschrift ist eine Gruppe, die nach ihr heißt.
  const gruppen: { strich?: boolean; kopf?: string; teile: VNode[] }[] = [{ teile: [] }];
  items.forEach((it, i) => {
    if (it.divider) { gruppen.push({ strich: true, teile: [] }); return; }
    if (it.header) { const l = gruppen.at(-1)!; if (l.teile.length || l.kopf) gruppen.push({ kopf: it.header, teile: [] }); else l.kopf = it.header; return; }
    const g = `g${gruppen.length}`;
    if (it.checked) an[g] = [it.label!];
    gruppen.at(-1)!.teile.push(<Eintrag key={i} it={it} tun={tun} gruppe={g} />);
  });
  return (
    <MenuList hasIcons={items.some((i) => i.icon)} hasCheckmarks={items.some((i) => i.checked !== undefined)} checkedValues={an}>
      {gruppen.map((g, i) => [
        g.strich ? <MenuDivider key={`s${i}`} /> : null,
        g.kopf ? <MenuGroup key={`g${i}`}><MenuGroupHeader className="dropdown-header">{g.kopf}</MenuGroupHeader>{g.teile as any}</MenuGroup> : g.teile,
      ]) as any}
    </MenuList>
  );
}

export function Menu({ icon = 'three-dots-vertical', label, text, items, end = true, art = 'flat', class: cls }: { icon?: string; label: string; text?: ComponentChildren; items: MenuItem[]; end?: boolean; art?: KnopfProps['art']; circular?: boolean; class?: string }) {
  const [offen, setOffen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ort = useContext(DialogOrt);
  const knopf = () => ref.current?.querySelector<HTMLElement>(':scope > button');
  // Erst der Fokus zurück an den Knopf: ein Dialog, der aufgeht, gibt ihn beim Schließen dorthin zurück.
  const tun = (f?: () => void) => { knopf()?.focus(); setOffen(false); f?.(); };
  useLayoutEffect(() => (offen ? menueOffen(() => { setOffen(false); knopf()?.focus(); }) : undefined), [offen]);
  return (
    <div class={klassen('dropdown', cls)} ref={ref}>
      <FMenu open={offen} onOpenChange={(_e: any, d: any) => { if (d.open) ebeneGeoeffnet(); setOffen(d.open); }} mountNode={ort ?? undefined} positioning={{ position: 'below', align: end ? 'end' : 'start', autoSize: 'height-always', overflowBoundaryPadding: 8 } as any}>
        <MenuTrigger disableButtonEnhancement>
          <Knopf art={art} icon={icon} label={label} {...(text && text !== label ? { 'aria-label': label, title: label } : {})}>{text}</Knopf>
        </MenuTrigger>
        <MenuPopover className="dropdown-menu show"><Liste items={items} tun={tun} /></MenuPopover>
      </FMenu>
    </div>
  );
}

/** Kontextmenü (Rechtsklick) an der Stelle des Zeigers. */
export function KontextMenue() {
  const k = kontextMenue.value;
  const zu = (fokus: boolean) => { const z = kontextMenue.peek()?.zurueck; kontextMenue.value = null; if (fokus) z?.focus(); };
  useLayoutEffect(() => { if (!k) return; ebeneGeoeffnet(); return menueOffen(() => zu(false)); }, [k]);
  // Seine Punkte meinen, was beim Öffnen da war: Wer weggeht oder die SD-Karte neu einliest, öffnet es neu.
  useEffect(() => {
    if (!k) return;
    const weg = () => { if (kontextMenue.peek() === k) kontextMenue.value = null; };
    window.addEventListener('blur', weg);
    document.addEventListener('visibilitychange', weg);
    const folgen = effect(() => { if (card.value?.scan !== k.scan) weg(); });
    return () => { folgen(); window.removeEventListener('blur', weg); document.removeEventListener('visibilitychange', weg); };
  }, [k]);
  if (!k) return null;
  const punkt = { getBoundingClientRect: () => ({ x: k.x, y: k.y, left: k.x, top: k.y, right: k.x, bottom: k.y, width: 0, height: 0, toJSON: () => null }) };
  return (
    <FMenu
      key={`${k.x},${k.y},${k.items.length}`} open closeOnScroll mountNode={k.zurueck?.closest<HTMLElement>('.modal-ort') ?? undefined}
      positioning={{ target: punkt as any, position: 'below', align: 'start', overflowBoundaryPadding: 8 }}
      onOpenChange={(e: any, d: any) => {
        // Rechtsklick auf etwas anderes: dort ist schon das nächste Kontextmenü auf.
        if (d.open || kontextMenue.peek() !== k || (e.type === 'contextmenu' && e.defaultPrevented)) return;
        zu(d.type === 'menuPopoverKeyDown' && e.key === 'Escape');
      }}
    >
      <MenuPopover className="dropdown-menu show kontext-menue" onContextMenu={(e: any) => e.preventDefault()}><Liste items={k.items} tun={(f) => { zu(false); f?.(); }} /></MenuPopover>
    </FMenu>
  );
}

// ---------- Dialog ----------
const tippen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Wie im Original: der Fokus zurück, wo er vorher war, sonst in die oberste Ebene. */
function fokusZurueck(vorher: HTMLElement | null) {
  // Ging ein Dialog auf, während nichts den Fokus hatte, wäre „zurück“ die leere Seite: dann in die Ebene darunter.
  if (vorher === document.body) vorher = null;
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
/** Aus einer Reihe von Auswahlpunkten der gewählte, nicht der erste. */
const gewaehlt = (e: HTMLElement | null) => (e instanceof HTMLInputElement && e.type === 'radio' && e.name ? document.querySelector<HTMLElement>(`input[name="${CSS.escape(e.name)}"]:checked`) : null) ?? e;
const einzeilig = (t: EventTarget | null) => t instanceof HTMLInputElement && ['text', 'number', 'url', 'email'].includes(t.type);

/**
 * Hülle beider Dialoge: Fluent-Dialog, der in seiner Ebene hängen bleibt (app.tsx macht alles darunter inert und legt die
 * Dialoge übereinander), statt am Ende der Seite. Escape geht nicht an Fluent, sondern an fenster.tsx (useSchliesser).
 * `anfang`: was den Fokus bekommt.
 */
function Fenster({ children, klasse, art, name, anfang }: { children: ComponentChildren; klasse: string; art: 'modal' | 'alert'; name?: string; anfang: (el: HTMLElement) => HTMLElement | null | undefined }) {
  const [ort] = useState(() => { const d = document.createElement('div'); d.className = 'modal-ort'; return d; });
  const ref = useRef<HTMLDivElement>(null);
  const auf = useRef(Date.now());
  const ziel = useRef<HTMLElement | null>(null);
  const ebene = useContext(EbenenKontext);
  useLayoutEffect(() => {
    // Tritt dieser Dialog an die Stelle eines anderen, gilt, was vor dem ersten war (wie im Original).
    const vorher = ebene?.davor ?? (document.activeElement as HTMLElement | null);
    if (ebene) ebene.davor = vorher;
    // Fluent nimmt alles außer dem Dialog den Vorlesern weg; „Rückgängig“ in einer Meldung muss erreichbar bleiben.
    document.querySelector('.toast-stack')?.setAttribute('data-tabster-never-hide', '');
    const el = ref.current;
    ziel.current = (el && anfang(el)) ?? el;
    ziel.current?.focus({ preventScroll: true });
    // Ohne Titel (Über Dudelino): der Name für Vorleser ist die erste Überschrift.
    if (el && !name && !el.querySelector('.modal-header')) {
      const h = el.querySelector<HTMLElement>('.modal-body h1, .modal-body h2');
      if (h) { h.id ||= `w${++feldNr}`; el.setAttribute('aria-labelledby', h.id); }
    }
    return () => fokusZurueck(vorher);
  }, []);
  // Fluent setzt den Fokus nach dem Zeichnen auf das erste Bedienelement (oft das X): danach noch einmal dorthin, wo er hin
  // soll. Wessen Effekt zuerst läuft, ist nicht sicher, darum auch im nächsten Bild.
  useEffect(() => {
    const hin = () => { const z = ziel.current; if (z?.isConnected && document.activeElement !== z && !document.querySelector('.modal-ort .dropdown-menu')) z.focus({ preventScroll: true }); };
    hin();
    const r = requestAnimationFrame(hin);
    return () => cancelAnimationFrame(r);
  }, []);
  return (
    <div class={klassen('modal d-block', art === 'alert' && 'alert-dialog')} ref={(n) => { if (n && ort.parentNode !== n) n.append(ort); }} onClickCapture={doppelklickWeg(auf.current)}>
      <DialogOrt.Provider value={ort}>
        <FDialog open modalType="alert">
          <DialogSurface
            ref={ref} mountNode={ort} className={klassen('modal-content', klasse)} role={art === 'alert' ? 'alertdialog' : 'dialog'} aria-label={name}
            // Fluent soll Escape nicht nehmen: es geht weiter ans Fenster, das weiß, ob etwas zu speichern ist.
            onKeyDown={(e: any) => { if (e.key === 'Escape') Object.defineProperty(e, 'isDefaultPrevented', { value: () => true, configurable: true }); }}
          >
            {children as any}
          </DialogSurface>
        </FDialog>
      </DialogOrt.Provider>
    </div>
  );
}

/**
 * Reihenfolge der Knöpfe unten wie in Windows: erst der Hauptknopf, dann die anderen, „Abbrechen“ zuletzt. Nur wo zu sehen
 * (order), im DOM bleibt sie, wie die Seite sie schreibt; Tab folgt dem Bild (reading-flow in stil.css). „Zurück“ in einem
 * Ablauf und was links steht, bleiben vorn.
 */
function useKnopfFolge() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const k = [...(ref.current?.children ?? [])] as HTMLElement[];
    const text = (e: HTMLElement) => e.textContent?.trim();
    const haupt = k.some((e) => e.matches('.btn-primary')), verwerfen = k.some((e) => text(e) === 'Verwerfen');
    for (const e of k) {
      const o = !e.matches('.btn') || e.matches('.btn-flat, .me-auto') || (text(e) === 'Zurück' && !verwerfen) ? 0 : e.matches('.btn-primary') ? 1 : e.matches('.btn-danger') ? (haupt ? 2 : 1) : ['Abbrechen', 'Schließen'].includes(text(e) ?? '') ? 4 : 3;
      e.style.order = o ? String(o) : '';
    }
  });
  return ref;
}

export function Dialog({ titel, zu, children, footer, groesse = 'md', start, end, fest, flush, ohneKopf, ohneX, ariaLabel, enter, rollbar }: { rollbar?: boolean; enter?: () => void; titel: ComponentChildren; zu: () => void; children: ComponentChildren; footer?: ComponentChildren; groesse?: DialogGroesse; start?: ComponentChildren; end?: ComponentChildren; fest?: boolean; flush?: boolean; ohneKopf?: boolean; ohneX?: boolean; ariaLabel?: string }) {
  useSchliesser(zu, fest);
  const fuss = useKnopfFolge();
  // „Karte einrichten“ hat statt des X „Fertig“ oben rechts; in Windows gehört ein Knopf, der abschließt, nach unten.
  const unten = ohneX && end ? <>{end}{footer}</> : footer;
  const anfang = (el: HTMLElement) => gewaehlt(el.querySelector<HTMLElement>(tippen() ? '[data-autofocus], [autofocus]:not(input):not(textarea):not(:disabled), .btn-primary:not(:disabled)'
    : '[data-autofocus], [autofocus]:not(:disabled), input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), .btn-primary:not(:disabled)'));
  return (
    <Fenster art="modal" klasse={`modal-${groesse}2`} name={ariaLabel ?? (titelText(titel) || undefined)} anfang={anfang}>
      {ohneKopf ? null : (
        <div class="modal-header headerbar flat">
          {start ? <div class="hb-start">{start}</div> : null}
          <DialogTitle className="headerbar-title" action={null as any}>{typeof titel === 'string' ? <span class="window-title">{titel}</span> : titel as any}</DialogTitle>
          <div class="hb-end">{ohneX ? null : end}{fest || ohneX ? null : <Knopf art="flat" icon="x-lg" label="Schließen" onClick={zu} />}</div>
        </div>
      )}
      <DialogContent className={klassen('modal-body', flush && 'flush')} {...(rollbar ? { tabIndex: 0, 'data-autofocus': '' } as any : {})} onKeyDown={enter ? (e: any) => { if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && !e.repeat && einzeilig(e.target)) { e.preventDefault(); enter(); } } : undefined}>{children as any}</DialogContent>
      {unten ? <DialogActions ref={fuss} className="modal-footer">{unten as any}</DialogActions> : null}
    </Fenster>
  );
}

/** Die Ja/Nein-Frage (über frage() in fenster.tsx). Bei einer zerstörenden Frage steht der Fokus auf „Abbrechen“. */
function FrageDialog({ a, zu }: { a: FrageArgs; zu: (w?: boolean) => void }): VNode {
  useSchliesser(() => zu(false));
  const art = a.art ?? 'suggested';
  const fuss = useKnopfFolge();
  const anfang = (el: HTMLElement) => (tippen() ? null : el.querySelector<HTMLElement>('input, textarea, select'))
    ?? el.querySelector<HTMLElement>(art === 'destructive' ? '.modal-footer .btn:first-child' : '.modal-footer .btn:last-child');
  return (
    <Fenster art="alert" klasse="modal-sm2" name={a.titel} anfang={anfang}>
      <DialogContent className="modal-body">
        <DialogTitle className="alert-heading" action={null as any}>{a.titel}</DialogTitle>
        {a.text ? <div class="text-pre">{a.text}</div> : null}
        {/* Ein Zahlenfeld meldet seinen Wert erst beim Verlassen. */}
        {a.extra ? <div class="alert-extra" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); (e.target as HTMLElement).blur(); zu(true); } }}>{a.extra()}</div> : null}
      </DialogContent>
      <DialogActions ref={fuss} className="modal-footer">
        <Knopf onClick={() => zu(false)}>{a.nein ?? 'Abbrechen'}</Knopf>
        <Knopf art={art} onClick={() => zu(true)}>{a.ja}</Knopf>
      </DialogActions>
    </Fenster>
  );
}
setzeFrageDialog(FrageDialog);
