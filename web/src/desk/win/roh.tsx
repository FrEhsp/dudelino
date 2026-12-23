// Die Seiten (src/bs) schreiben an vielen Stellen das Markup von Bootstrap selbst hin (<button class="btn btn-flat">,
// <select class="form-select">, <input type="checkbox" class="form-check-input"> …). Damit src/bs für alle Fassungen gleich
// bleibt, macht die Windows-App daraus beim Zeichnen den Fluent-Baustein: starteRoh() hängt sich an options.vnode von Preact
// und tauscht den Typ dieser Elemente. Fluent selbst schreibt className statt class, seine Elemente bleiben so unberührt.
import { options, toChildArray, type ComponentChildren, type VNode } from 'preact';
import { Badge, Button, Card, Checkbox, Input, Link, ProgressBar, Radio, SearchBox, Select, Slider, Spinner, Switch, Tab, TabList, Textarea } from '@fluentui/react-components';
import { Icon } from './ui';

type P = Record<string, any> & { class: string; children?: ComponentChildren };
const hat = (c: string, w: string) => ` ${c} `.includes(` ${w} `);
const ohne = (c: string, ...w: string[]) => c.split(/\s+/).filter((x) => x && !w.includes(x)).join(' ');

const KACHEL = /quelle-kachel|startkarte-knopf|text-(start|end|nowrap|warning)/;
function RohKnopf({ class: c, children, type, ...rest }: P) {
  // „Link im Text“ als Knopf.
  if (hat(c, 'btn-link')) return <Link as="button" type={type} inline className={ohne(c, 'p-0', 'align-baseline')} {...rest}>{children as any}</Link>;
  // Kacheln und Treffer (nur „btn btn-flat“) bleiben ohne Rand, der Name einer Quelle ist ein Verweis, der Rest sind Knöpfe.
  const verweis = hat(c, 'py-0'), flach = verweis || !ohne(c, 'btn', 'btn-flat', 'active') || KACHEL.test(c);
  const art = hat(c, 'btn-primary') || hat(c, 'btn-danger') ? 'primary' : hat(c, 'btn-secondary') || hat(c, 'btn-light') || (hat(c, 'btn-flat') && !flach) ? 'secondary' : 'subtle';
  return <Button type={type} appearance={art} size={hat(c, 'btn-sm') ? 'small' : 'medium'} className={`${ohne(c, 'rounded-pill')} roh${verweis ? ' verweis' : ''}`} {...rest}>{children as any}</Button>;
}
/** Suchfeld: Lupe und X bringt SearchBox mit. Das X meldet sich wie ein leeres Feld. */
function RohSuche({ class: c, type: _t, onInput, ...rest }: P) {
  return <SearchBox className={c} dismiss={{ 'aria-label': 'Suche leeren' } as any} {...(rest as any)}
    onChange={(e: any, d) => onInput?.(e.type === 'input' ? e : { currentTarget: { value: d.value }, target: { value: d.value } })} />;
}
const RohFeld = ({ class: c, onInput, ...rest }: P) => <Input className={c} {...(rest as any)} onChange={onInput} />;
const RohText = ({ class: c, onInput, ...rest }: P) => <Textarea className={c} resize="vertical" {...rest} onChange={onInput} />;
const RohAuswahl = ({ class: c, children, ...rest }: P) => <Select className={c} {...rest}>{children as any}</Select>;
const RohRegler = ({ class: c, onInput, type: _t, ...rest }: P) => <Slider className={c} {...rest} onChange={onInput} />;
function RohHaken({ class: c, type, role, ...rest }: P) {
  const p = { input: { className: ohne(c, 'm-0', 'ms-0') }, ...rest } as any;
  return role === 'switch' ? <Switch {...p} /> : type === 'radio' ? <Radio {...p} /> : <Checkbox {...p} />;
}
function RohEtikett({ class: c, children, ...rest }: P) {
  const farbe = hat(c, 'text-bg-success') ? 'success' : hat(c, 'text-bg-danger') ? 'danger' : hat(c, 'text-bg-warning') ? 'warning' : hat(c, 'accent') || hat(c, 'text-accent') ? 'brand' : 'informative';
  return <Badge appearance="tint" shape="rounded" color={farbe} className={ohne(c, 'text-bg-success', 'text-bg-danger', 'text-bg-warning', 'text-bg-primary', 'bg-opacity-10', 'text-accent', 'rounded-pill', 'fs-6', 'px-3', 'py-2')} {...rest}>{children as any}</Badge>;
}
const RohKarte = ({ class: c, children, ...rest }: P) => <Card className={c} {...rest}>{children as any}</Card>;
const RohKreisel = ({ class: c, style: _s, ...rest }: P) => <Spinner size="extra-tiny" className={ohne(c, 'spinner-border', 'spinner-border-sm')} {...rest} />;
function RohBalken({ class: c, children, ...rest }: P) {
  const b = (toChildArray(children)[0] as VNode<any> | undefined)?.props?.style?.width;
  return <ProgressBar className={c} thickness="large" value={b ? parseFloat(b) / 100 : undefined} role={rest.role} aria-label={rest['aria-label']} />;
}
const RohSymbol = ({ class: c, ...rest }: P) => { const n = /\bbi-([a-z0-9-]+)/.exec(c)?.[1] ?? ''; return <Icon name={n} class={ohne(c, 'bi', `bi-${n}`)} label={rest['aria-label']} />; };

/** Eine Reihe von Reitern (role="tablist" oder .view-switcher) als TabList; gewählt wird mit Klick oder Pfeiltaste. */
function RohReiter({ class: c, children, role: _r, onKeyDown: _k, ...rest }: P) {
  const k = toChildArray(children).filter((x): x is VNode<any> => typeof x === 'object');
  const an = k.findIndex((x) => x.props['aria-selected'] === true || x.props['aria-pressed'] === true || hat(x.props.class ?? '', 'active'));
  return (
    <TabList className={ohne(c, 'btn-group')} selectedValue={an} selectTabOnFocus {...rest} onTabSelect={(e: any, d: any) => { if (d.value !== an) k[d.value as number]?.props.onClick?.(e); }}>
      {k.map((x, i) => <Tab key={i} value={i} id={x.props.id} aria-controls={x.props['aria-controls']} className={ohne(x.props.class ?? '', 'btn-flat', 'btn-secondary')}><span class="reiter-inhalt">{x.props.children}</span></Tab>)}
    </TabList>
  );
}

function baustein(typ: string, p: P): ((p: any) => any) | null {
  const c = p.class;
  switch (typ) {
    case 'i': return hat(c, 'bi') ? RohSymbol : null;
    case 'button': return hat(c, 'btn') && p.role !== 'tab' ? RohKnopf : null;
    case 'select': return hat(c, 'form-select') ? RohAuswahl : null;
    case 'textarea': return hat(c, 'form-control') ? RohText : null;
    case 'input':
      if (hat(c, 'form-check-input')) return RohHaken;
      if (hat(c, 'form-range')) return RohRegler;
      return hat(c, 'form-control') ? (p.type === 'search' ? RohSuche : RohFeld) : null;
    case 'span': return hat(c, 'badge') && !p.style ? RohEtikett : hat(c, 'spinner-border') ? RohKreisel : null;
    case 'div': return p.role === 'tablist' ? RohReiter : hat(c, 'card') ? RohKarte : hat(c, 'progress') ? RohBalken : null;
    case 'nav': return hat(c, 'view-switcher') ? RohReiter : null;
    default: return null;
  }
}

/** Einmal vor dem ersten Zeichnen (nach allen anderen, die sich an options.vnode hängen). */
export function starteRoh() {
  const danach = options.vnode;
  options.vnode = (v: VNode<any>) => {
    const p = v.props;
    if (typeof v.type !== 'string' || !p || typeof p.class !== 'string' || p.className !== undefined) { danach?.(v); return; }
    const b = baustein(v.type, p as P);
    if (b) {
      // Ein Verweis auf das Element gehört bei einer Komponente zu den Eigenschaften.
      if (v.ref) { p.ref = v.ref; v.ref = null as any; }
      (v as any).type = b;
      danach?.(v);
      return;
    }
    // preact/compat (von Fluent geladen) macht aus onChange an Feldern onInput und aus onBlur focusout, das auch von Kindern
    // kommt. Die Seiten sind für die Bedeutung von Preact geschrieben: für ihre Elemente zurück.
    const { onChange, onBlur, onFocus, onInput } = p;
    danach?.(v);
    if (onBlur || onFocus || onChange) {
      const n = { ...v.props };
      if (onBlur) { delete n.onfocusout; n.onBlur = onBlur; }
      if (onFocus) { delete n.onfocusin; n.onFocus = onFocus; }
      if (onChange) { delete n.oninputCapture; if (!onInput) delete n.oninput; else n.oninput = onInput; delete n.onchange; n.onChange = onChange; }
      v.props = n;
    }
  };
}
