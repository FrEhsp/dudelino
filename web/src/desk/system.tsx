// Was main.tsx von der Oberfläche des Systems braucht; vite.desk.config.ts nimmt dafür win/system.tsx oder mac/system.tsx.
import type { ComponentChildren } from 'preact';
import type { Platform } from '../../../src/platform/types';

/** Um die ganze App (Windows: FluentProvider). */
export function Huelle({ children }: { children: ComponentChildren }) { return <>{children}</>; }
/** Vor dem ersten Zeichnen: Leiste des Fensters, Menüleiste und was sonst zum System gehört. */
export function starteRahmen(_p: Platform) { /* siehe win/ und mac/ */ }
