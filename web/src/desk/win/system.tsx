// Rahmen der Windows-App: Fluent-Thema um alles, links die Navigation (NavDrawer) wie in den Windows-Einstellungen, unten
// die Meldungen als Toast von Fluent.
import { computed, effect, signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import {
  createDOMRenderer, FluentProvider, Hamburger, NavDrawer, NavDrawerBody, NavDrawerFooter, NavDrawerHeader, NavItem, RendererProvider, Toast as FToast, ToastTitle, Tooltip, useArrowNavigationGroup,
} from '@fluentui/react-components';
import {
  BoxFilled, BoxRegular, bundleIcon, CompassNorthwestFilled, CompassNorthwestRegular, ErrorCircleFilled, NavigationRegular, PrintFilled, PrintRegular,
  QuestionCircleFilled, QuestionCircleRegular, SettingsFilled, SettingsRegular, WrenchFilled, WrenchRegular, type FluentIcon,
} from '@fluentui/react-icons';
import type { Platform } from '../../../../src/platform/types';
import { rahmen, TABS, tastenkuerzel } from '../../bs/app';
import { dialoge, menueOffen, obersteZu, seiten, setzeDarueberBis, tab, toastWeg, zeigeEinstellungen, zeigeHilfe, type Tab, type Toast } from '../../bs/fenster';
import { DUNKEL, HELL, themaAnWurzel } from './thema';
import { starteRoh } from './roh';
import { Knopf, seitenBefehle } from './ui';

// ---------- Thema ----------
const dunkel = signal(false);
/** Leiste wie NavigationView in Windows: ab 1200 px mit Namen (früher nähme sie dem Regal eine Spalte), darunter nur Symbole; ☰ klappt sie zu oder legt sie darüber. */
const SCHMAL = 1200, SCHMAL_STICKER = 1500, LEISTE = 248, LEISTE_ENG = 56;
/** So viel braucht „Meine Box“ neben der Leiste, damit neben dem offenen Ordner (320 px) zwei Kacheln je Reihe bleiben. */
const REGAL_UND_ORDNER = 952;
const MERKE = 'dudelino-leiste-zu';
const fensterBreite = signal(typeof window !== 'undefined' ? window.innerWidth : 0);
/** Neben der Liste und dem Blatt braucht „Sticker drucken“ mehr: sonst wären die Sticker dort kleiner als unter Linux, wo die Reiter oben liegen. */
const breit = computed(() => fensterBreite.value >= (tab.value === 'sticker' ? SCHMAL_STICKER : SCHMAL));
const zugeklappt = signal((() => { try { return localStorage.getItem(MERKE) === '1'; } catch { return false; } })());
/** Nur Symbole neben dem Inhalt. */
const eng = computed(() => !breit.value || zugeklappt.value);
/** Im schmalen Fenster aufgeklappt: mit Namen über dem Inhalt. */
const darueber = signal(false);
effect(() => { if (breit.value) darueber.value = false; });
effect(() => setzeDarueberBis(REGAL_UND_ORDNER + (eng.value ? LEISTE_ENG : LEISTE) - 1));
function umklappen() {
  if (!breit.peek()) { darueber.value = !darueber.peek(); return; }
  zugeklappt.value = !zugeklappt.peek();
  try { localStorage.setItem(MERKE, zugeklappt.peek() ? '1' : '0'); } catch { /* dann bis zum nächsten Start */ }
}

// Die Klassen von Fluent stehen ganz vorn im <head>: was stil.css und die CSS der Seiten sagen, gilt dann bei gleichem Gewicht.
let renderer: ReturnType<typeof createDOMRenderer> | undefined;
function griffel() {
  if (renderer) return renderer;
  const marke = document.createElement('meta');
  marke.name = 'fluent';
  document.head.prepend(marke);
  return (renderer = createDOMRenderer(document, { insertionPoint: marke }));
}

/** Um die ganze App: Fluent im Thema der Einstellungen, wechselt ohne Neuladen mit data-bs-theme (main.tsx). */
export function Huelle({ children }: { children: ComponentChildren }) {
  return (
    <RendererProvider renderer={griffel()}>
      <FluentProvider className="huelle" theme={dunkel.value ? DUNKEL : HELL}>{children as any}</FluentProvider>
    </RendererProvider>
  );
}

// ---------- Navigation links ----------
/**
 * Schließt die offenen Unterseiten von oben nach unten, wie der Zurück-Pfeil, danach `dann`. Fragt eine erst (Eingaben
 * verwerfen?) und bleibt offen, bleibt alles, wie es ist. Ein Dialog, der gerade schreibt, liegt ohnehin darüber.
 */
async function seitenSchliessen(dann: () => void) {
  for (;;) {
    const n = seiten.peek().length;
    if (!n) break;
    if (!obersteZu()) return;
    if (seiten.peek().length >= n) {
      // Es kam eine Frage: warten, bis sie beantwortet ist.
      await new Promise<void>((r) => { const aus = dialoge.subscribe((d) => { if (!d.length) setTimeout(() => { aus(); r(); }, 0); }); });
      if (seiten.peek().length >= n) return;
    }
  }
  dann();
}
const zuTab = (t: Tab) => void seitenSchliessen(() => { tab.value = t; });

const PUNKTE: Record<Tab, FluentIcon> = {
  box: bundleIcon(BoxFilled, BoxRegular), sticker: bundleIcon(PrintFilled, PrintRegular), werkstatt: bundleIcon(WrenchFilled, WrenchRegular), entdecken: bundleIcon(CompassNorthwestFilled, CompassNorthwestRegular),
};
const HilfeSymbol = bundleIcon(QuestionCircleFilled, QuestionCircleRegular), EinstSymbol = bundleIcon(SettingsFilled, SettingsRegular);
/** Ein Tab-Halt für die ganze Leiste, er landet auf dem gewählten Punkt; dann Pfeiltasten. */
const HALT = { 'data-tabster': '{"focusable":{"isDefault":true}}' };

function Punkt({ wert, S, text, an, tun }: { wert: string; S: FluentIcon; text: string; an?: boolean; tun: () => void }) {
  const nurBild = eng.value && !darueber.value;
  const p = <NavItem as="button" className="leiste-punkt" value={wert} aria-label={text} icon={<S filled={an} /> as any} onClick={() => { darueber.value = false; tun(); }} {...(an ? HALT : {})}>{nurBild ? null : <span class="leiste-text">{text}</span> as any}</NavItem>;
  return nurBild ? <Tooltip content={{ children: text, className: 'hinweis' } as any} relationship="inaccessible" positioning="after">{p}</Tooltip> : p;
}

function Leiste() {
  const auf = darueber.value, nurBild = eng.value && !auf;
  // Hilfe und Einstellungen sind Unterseiten: liegt eine offen, ist ihr Punkt der gewählte.
  const seite = seiten.value[0]?.tag;
  const wo = seite === 'einstellungen' || seite === 'hilfe' ? seite : tab.value;
  const pfeile = useArrowNavigationGroup({ axis: 'vertical', circular: true, memorizeCurrent: false, unstable_hasDefault: true });
  // Escape und Zurück schließen die aufgeklappte Leiste zuerst, wie ein Menü.
  useLayoutEffect(() => (auf ? menueOffen(() => { darueber.value = false; }) : undefined), [auf]);
  const name = nurBild ? 'Navigation öffnen' : 'Navigation schließen';
  return (
    <>
      <NavDrawer className={`leiste${nurBild ? ' eng' : ''}${auf ? ' darueber' : ''}`} open type="inline" selectedValue={wo} inert={dialoge.value.length > 0} aria-label="Seiten" {...pfeile}>
        <NavDrawerHeader className="leiste-kopf">
          <Tooltip content={{ children: name, className: 'hinweis' } as any} relationship="inaccessible" positioning="after">
            <Hamburger icon={<NavigationRegular /> as any} aria-label={name} aria-expanded={!nurBild} onClick={umklappen} />
          </Tooltip>
        </NavDrawerHeader>
        {/* Die Pfeile gelten für die ganze Leiste, nicht nur für die oberen Punkte. */}
        <NavDrawerBody className="leiste-punkte" {...{ 'data-tabster': undefined }}>
          {TABS.map((t) => <Punkt key={t.id} wert={t.id} S={PUNKTE[t.id]} text={t.titel} an={wo === t.id} tun={() => zuTab(t.id)} />) as any}
        </NavDrawerBody>
        <NavDrawerFooter className="leiste-punkte leiste-fuss">
          <Punkt wert="hilfe" S={HilfeSymbol} text="Hilfe" an={wo === 'hilfe'} tun={() => { if (wo !== 'hilfe') void seitenSchliessen(() => zeigeHilfe()); }} />
          <Punkt wert="einstellungen" S={EinstSymbol} text="Einstellungen" an={wo === 'einstellungen'} tun={() => { if (wo !== 'einstellungen') void seitenSchliessen(zeigeEinstellungen); }} />
        </NavDrawerFooter>
      </NavDrawer>
      {auf ? <div class="leiste-weg" onClick={() => { darueber.value = false; }} /> : null}
    </>
  );
}

// ---------- Zurück ----------
/** Alt+Links und die Zurück-Taste der Maus: dasselbe wie Escape auf einer Unterseite oder einem offenen Ordner, nie in einem Dialog. */
function zurueckTasten() {
  const zurueck = (e: Event) => {
    // Sonst ginge WebView2 selbst einen Schritt zurück.
    e.preventDefault(); e.stopPropagation();
    if (!dialoge.peek().length) obersteZu();
  };
  window.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) zurueck(e); else if (e.key === 'BrowserBack') zurueck(e); }, true);
  window.addEventListener('mousedown', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
  window.addEventListener('mouseup', (e) => { if (e.button === 3) zurueck(e); else if (e.button === 4) e.preventDefault(); }, true);
}

// ---------- Meldungen ----------
function Meldung({ t }: { t: Toast }) {
  return (
    <FToast className={`toast-adw${t.fehler ? ' fehler' : ''}`} role={t.fehler ? 'alert' : 'status'}>
      <ToastTitle
        media={t.fehler ? <ErrorCircleFilled /> as any : null as any}
        action={<span class="toast-knoepfe">
          {t.knopf ? <Knopf art="flat" onClick={() => { toastWeg(t.id); t.knopf!.tun(); }}>{t.knopf.label}</Knopf> : null}
          <Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => toastWeg(t.id)} />
        </span> as any}
      ><span class="toast-text">{t.text}</span></ToastTitle>
    </FToast>
  );
}

/** Vor dem ersten Zeichnen: Farben an :root, Fluent-Bausteine für das Markup der Seiten, Leiste und Meldungen. */
export function starteRahmen(_p: Platform) {
  themaAnWurzel();
  griffel();
  starteRoh();
  const wurzel = document.documentElement;
  const lies = () => { dunkel.value = wurzel.getAttribute('data-bs-theme') === 'dark'; };
  lies();
  new MutationObserver(lies).observe(wurzel, { attributes: true, attributeFilter: ['data-bs-theme'] });
  window.addEventListener('resize', () => { fensterBreite.value = window.innerWidth; });
  zurueckTasten();
  rahmen.Leiste = Leiste;
  rahmen.Meldung = Meldung;
  // „Meine Box“ und jede Unterseite haben ihren Titel schon; Sticker, Werkstatt und Entdecken nennt im Web nur der Reiter.
  rahmen.Titel = ({ children }) => <div class="headerbar seiten-kopf reiter-titel"><h1 class="window-title">{children}</h1></div>;
  // Die Tastenkürzel standen im Hauptmenü der Web-Version, das es hier nicht gibt.
  seitenBefehle.Hilfe = () => <Knopf art="flat" onClick={tastenkuerzel}>Tastenkürzel</Knopf>;
}
