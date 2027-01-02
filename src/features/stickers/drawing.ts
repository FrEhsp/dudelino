/**
 * The drawing of one sticker, once everything it is drawn with is there: no app state, no storage, no network. So it
 * runs the same on the page and in the workers that draw the print files (drawpool.ts).
 */
import { createCanvas, get2d, type CanvasLike } from '../../core/stickers/image';
import type { StickerGeometry } from '../../core/stickers/layout';
import { motifFrame } from '../../core/stickers/margin';
import type { LabelTemplate } from '../../core/stickers/templates';
import { renderBildkarte, type BildkarteOptions } from './bildkarte';
import { renderSticker, type RenderOptions } from './render';

type Drawn = 'geometry' | 'pxPerMm';

export type DrawJob = {
  /** The label's corners and its white margin (inMargin). */
  frame: { cornerRadiusMm: LabelTemplate['label']['cornerRadiusMm']; marginMm?: number };
  geometry: StickerGeometry;
  pxPerMm: number;
} & ({ kind: 'sticker'; options: Omit<RenderOptions, Drawn> } | { kind: 'bild'; options: Omit<BildkarteOptions, Drawn> });

export function drawJob(job: DrawJob): CanvasLike {
  const { pxPerMm, frame } = job;
  return inMargin({ template: { label: frame }, marginMm: frame.marginMm }, job.geometry, pxPerMm, (geometry) =>
    job.kind === 'bild' ? renderBildkarte({ ...job.options, geometry, pxPerMm }) : renderSticker({ ...job.options, geometry, pxPerMm }),
  );
}

/**
 * Draws a sticker or back side for `geometry` (the label, turned): as it is
 * without a white margin, else drawn for the motif's smaller geometry and put
 * on white, inside the label's shape the margin further in. The result has
 * the size of `geometry` with its bleed either way.
 */
export function inMargin(setup: { template: { label: Pick<LabelTemplate['label'], 'cornerRadiusMm'> }; marginMm?: number }, geometry: StickerGeometry, pxPerMm: number, draw: (g: StickerGeometry) => CanvasLike): CanvasLike {
  const m = setup.marginMm ?? 0;
  if (!(m > 0)) return draw(geometry);
  const frame = motifFrame(geometry, setup.template.label.cornerRadiusMm, m);
  const art = draw(frame.geometry);
  const k = pxPerMm;
  const B = geometry.bleedMm;
  const canvas = createCanvas((geometry.widthMm + 2 * B) * k, (geometry.heightMm + 2 * B) * k);
  const ctx = get2d(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { x, y, width, height } = frame.box;
  const r = frame.radius;
  ctx.save();
  ctx.beginPath();
  if (geometry.shape === 'round') ctx.ellipse((B + x + width / 2) * k, (B + y + height / 2) * k, (width / 2) * k, (height / 2) * k, 0, 0, Math.PI * 2);
  else if (r > 0) {
    // arcTo instead of roundRect: older WebKitGTK versions lack roundRect.
    const [l, t, w, h, rr] = [(B + x) * k, (B + y) * k, width * k, height * k, r * k];
    ctx.moveTo(l + rr, t);
    ctx.arcTo(l + w, t, l + w, t + h, rr);
    ctx.arcTo(l + w, t + h, l, t + h, rr);
    ctx.arcTo(l, t + h, l, t, rr);
    ctx.arcTo(l, t, l + w, t, rr);
    ctx.closePath();
  } else ctx.rect((B + x) * k, (B + y) * k, width * k, height * k);
  ctx.clip();
  ctx.drawImage(art as CanvasImageSource, (B + x) * k, (B + y) * k, width * k, height * k);
  ctx.restore();
  // Nobody else holds the motif: give its memory back now.
  art.width = 0;
  art.height = 0;
  return canvas;
}
