// Farben und Schrift der Windows-App: die Fluent-Themen aus der Markenfarbe #7b3fa0 (hell und dunkel).
import { createDarkTheme, createLightTheme, type BrandVariants, type Theme } from '@fluentui/react-components';

/** Lila von Dudelino in 16 Stufen (80 ist die Markenfarbe), wie die Vorlage, die Frank ausgesucht hat. */
const LILA: BrandVariants = {
  10: '#060208', 20: '#1d0d29', 30: '#2f1543', 40: '#3e1b59', 50: '#4d2270', 60: '#5d2a87', 70: '#6c339a', 80: '#7b3fa0',
  90: '#8a52ae', 100: '#9865bb', 110: '#a678c7', 120: '#b48bd2', 130: '#c29fdd', 140: '#d0b3e7', 150: '#ddc8f0', 160: '#ebddf8',
};
// Windows 11 bringt „Segoe UI Variable“ mit, Windows 10 „Segoe UI“.
const SCHRIFT = {
  fontFamilyBase: "'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif",
  fontFamilyNumeric: "'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif",
  fontFamilyMonospace: "'Cascadia Mono', Consolas, 'Courier New', monospace",
};

export const HELL: Theme = { ...createLightTheme(LILA), ...SCHRIFT };
/** Im Dunkeln die Akzentschrift, Links und kleine Bedienelemente heller: #6c339a wäre auf #292929 kaum zu lesen. */
export const DUNKEL: Theme = {
  ...createDarkTheme(LILA), ...SCHRIFT,
  colorBrandForeground1: LILA[130], colorBrandForeground2: LILA[130], colorBrandForeground2Hover: LILA[140], colorBrandForeground2Pressed: LILA[150],
  colorBrandForegroundLink: LILA[130], colorBrandForegroundLinkHover: LILA[140], colorBrandForegroundLinkPressed: LILA[120], colorBrandForegroundLinkSelected: LILA[130],
  colorCompoundBrandForeground1: LILA[130], colorCompoundBrandForeground1Hover: LILA[140], colorCompoundBrandForeground1Pressed: LILA[120],
  colorCompoundBrandBackground: LILA[120], colorCompoundBrandBackgroundHover: LILA[130], colorCompoundBrandBackgroundPressed: LILA[110],
  colorCompoundBrandStroke: LILA[120], colorCompoundBrandStrokeHover: LILA[130], colorCompoundBrandStrokePressed: LILA[110],
  colorBrandStroke1: LILA[120], colorBrandStroke2Contrast: LILA[50],
  colorNeutralForeground2BrandHover: LILA[130], colorNeutralForeground2BrandPressed: LILA[120], colorNeutralForeground2BrandSelected: LILA[130],
  colorNeutralForeground3BrandHover: LILA[130], colorNeutralForeground3BrandPressed: LILA[120], colorNeutralForeground3BrandSelected: LILA[130],
};

/** Beide Themen als CSS-Variablen an :root, damit auch die Farben der Seiten (--adw-*, --bs-*) in stil.css daraus kommen. */
export function themaAnWurzel() {
  const satz = (t: Theme) => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(';');
  const s = document.createElement('style');
  s.textContent = `:root{${satz(HELL)}}:root[data-bs-theme='dark']{${satz(DUNKEL)}}`;
  document.head.prepend(s);
}
