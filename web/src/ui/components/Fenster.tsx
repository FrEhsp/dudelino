/**
 * A window over Meine Box (7-agenten prototype: „Titel hinzufügen“, „Karte einrichten“):
 * the box stays dimmed behind it, „Schließen“ and Escape go back to it.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { usePageShown } from '../../app/pageAlive';

export function Fenster({ title, id, klein, onClose, close = 'Schließen', children, foot, cls }: { title: string; id: string; klein?: boolean; onClose: () => void; close?: string; children: ComponentChildren; foot?: ComponentChildren; cls?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = usePageShown();
  useEffect(() => {
    if (!shown) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.dialog, .menu')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, onClose]);
  useEffect(() => {
    if (shown) ref.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [shown]);
  return (
    <>
      <div class="fenster-dimm" aria-hidden="true" onClick={onClose} />
      <div class={`fenster${klein ? ' klein' : ''}${cls ? ` ${cls}` : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div class="fenster-kopf">
          <h1 id={id} tabIndex={-1}>
            {title}
          </h1>
          <button type="button" class="link-button" onClick={onClose}>
            {close}
          </button>
        </div>
        {children}
        {foot ? <div class="fenster-fuss">{foot}</div> : null}
      </div>
    </>
  );
}
