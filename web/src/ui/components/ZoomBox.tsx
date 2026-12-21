/**
 * Zoom for a picture in a fixed box (Frank 6.11.2026: „Ein Zoomen ist beim
 * Lötplan und bei den Stickern weiterhin nicht möglich“): the mouse wheel and
 * two fingers zoom where they are, + and − in steps, „Ganz“ back to the whole
 * picture. Zoomed in, the box scrolls (scroll bars, one finger, the touchpad).
 *
 * The box only says how far in; the child draws itself that much larger, so
 * canvases and SVGs stay sharp (no CSS scale): `{(zoom) => <Bild zoom={zoom} />}`.
 * With `merken`, the level is kept in this browser for the next visit.
 * Used by Sticker drucken (Preview.tsx) and meant for the Lötplan too, so both
 * work and look the same.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
/** One press of + or −. */
const STEP = 1.25;

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return ZOOM_MIN;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
}

/** The next level for + (`dir` 1) or − (`dir` -1); close to the whole picture it snaps to it. */
export function stepZoom(z: number, dir: 1 | -1): number {
  const next = clampZoom(dir > 0 ? z * STEP : z / STEP);
  return next < 1.08 ? 1 : next;
}

/** The scroll position that keeps the point under (x, y) in place when the zoom goes from `from` to `to`. */
export function anchorScroll(scroll: { left: number; top: number }, at: { x: number; y: number }, from: number, to: number): { left: number; top: number } {
  const f = to / from;
  return { left: Math.max(0, (scroll.left + at.x) * f - at.x), top: Math.max(0, (scroll.top + at.y) * f - at.y) };
}

function readLevel(key: string | undefined): number {
  if (!key) return 1;
  try {
    return clampZoom(Number(localStorage.getItem(`zoom:${key}`) ?? '1'));
  } catch {
    return 1;
  }
}

function keepLevel(key: string | undefined, z: number) {
  if (!key) return;
  try {
    localStorage.setItem(`zoom:${key}`, String(z));
  } catch {
    /* private window: the level is not kept */
  }
}

export function ZoomBox({ width, height, merken, label = 'Ansicht', cls, children }: { width?: number; height?: number; merken?: string; label?: string; cls?: string; children: (zoom: number) => ComponentChildren }) {
  const [zoom, setZoomState] = useState(() => readLevel(merken));
  const flaeche = useRef<HTMLDivElement>(null);
  // Where to hold the picture still while the zoom changes (in the box, CSS px).
  const anchor = useRef<{ x: number; y: number; from: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const setZoom = (to: number, at?: { x: number; y: number }) => {
    const from = zoomRef.current;
    const z = clampZoom(to);
    if (z === from) return;
    const el = flaeche.current;
    anchor.current = { ...(at ?? (el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 0, y: 0 })), from };
    zoomRef.current = z;
    setZoomState(z);
    keepLevel(merken, z);
  };

  // After the child has drawn itself at the new size: scroll so the point under the pointer stays.
  useLayoutEffect(() => {
    const el = flaeche.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    if (zoom === 1) {
      el.scrollLeft = 0;
      el.scrollTop = 0;
      return;
    }
    const s = anchorScroll({ left: el.scrollLeft, top: el.scrollTop }, a, a.from, zoom);
    el.scrollLeft = s.left;
    el.scrollTop = s.top;
  }, [zoom]);

  // Wheel and two fingers. Not passive: the page must not scroll or zoom itself at the same time.
  useEffect(() => {
    const el = flaeche.current;
    if (!el) return undefined;
    const at = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect();
      return { x: cx - r.left, y: cy - r.top };
    };
    const onWheel = (e: WheelEvent) => {
      // Shift + wheel scrolls sideways, as everywhere.
      if (e.shiftKey) return;
      e.preventDefault();
      // A touchpad pinch comes as wheel with Ctrl and small steps; a mouse wheel as about 100 per notch.
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      setZoom(zoomRef.current * f, at(e.clientX, e.clientY));
    };
    let pinch: { d: number; z: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zoomRef.current };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const mid = at((e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
      setZoom((pinch.z * dist(e.touches)) / pinch.d, mid);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  return (
    <div class={`zoom-box${zoom > 1 ? ' gezoomt' : ''}${cls ? ` ${cls}` : ''}`} style={{ width: width ? `${width}px` : undefined, height: height ? `${height}px` : undefined }}>
      <div class="zoom-flaeche" ref={flaeche}>
        {children(zoom)}
      </div>
      <div class="zoom-knoepfe" role="group" aria-label={`${label} vergrößern`}>
        <button type="button" onClick={() => setZoom(stepZoom(zoom, -1))} disabled={zoom <= ZOOM_MIN} aria-label="Kleiner">
          −
        </button>
        <button type="button" onClick={() => setZoom(stepZoom(zoom, 1))} disabled={zoom >= ZOOM_MAX} aria-label="Größer">
          +
        </button>
        {zoom > 1 ? (
          <button type="button" class="zoom-ganz" onClick={() => setZoom(1)}>
            Ganz
          </button>
        ) : null}
      </div>
    </div>
  );
}
