/**
 * Felder mit halben Millimetern (Drucker einrichten, weißer Streifen): „1,5“ gilt als 1,5, auch wenn Browser oder
 * System nicht deutsch sind. Ein Zahlenfeld lässt das Komma dort weg, aus 1,5 wurde 15. Die Zeile läuft ohne DOM.
 */
import { describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';

vi.mock('preact/hooks', async (original) => ({
  ...(await original<typeof import('preact/hooks')>()),
  useContext: () => null,
  useId: () => 'feld',
  useRef: <T>(current: T) => ({ current }),
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => undefined],
}));

import { SpinRow as bs } from '../../src/bs/ui';
import { SpinRow as mac } from '../../src/desk/mac/ui';

const feld = (node: unknown): VNode<any> | undefined => {
  if (Array.isArray(node)) return node.map(feld).find(Boolean);
  const v = node as VNode<any> | null;
  if (!v || typeof v !== 'object') return undefined;
  return v.type === 'input' ? v : feld(v.props?.children);
};

describe.each([['Bootstrap', bs], ['Mac', mac]])('SpinRow (%s)', (_name, SpinRow) => {
  const tippe = (text: string, p: { value: number; min: number; step?: number }) => {
    const onChange = vi.fn();
    const input = feld(SpinRow({ title: 'Oben', max: 15, onChange, ...p }))!;
    const el = { value: text };
    input.props.onChange({ currentTarget: el });
    return { typ: input.props.type, zeigt: input.props.value, steht: el.value, gesetzt: onChange.mock.calls.map((c) => c[0]) };
  };

  it('nimmt halbe Millimeter mit Komma und Punkt', () => {
    expect(tippe('1,5', { value: 2.5, min: 0, step: 0.5 })).toEqual({ typ: 'text', zeigt: '2,5', steht: '1,5', gesetzt: [1.5] });
    expect(tippe('1.5', { value: 0, min: 0, step: 0.5 })).toMatchObject({ steht: '1,5', gesetzt: [1.5] });
    expect(tippe('99', { value: 0, min: 0, step: 0.5 })).toMatchObject({ steht: '15', gesetzt: [15] });
  });

  it('lässt stehen, was galt, wenn es keine Zahl ist; leer ist 0, wo 0 geht', () => {
    expect(tippe('abc', { value: 2.5, min: 0, step: 0.5 })).toMatchObject({ steht: '2,5', gesetzt: [] });
    expect(tippe('', { value: 2.5, min: 0, step: 0.5 })).toMatchObject({ steht: '0', gesetzt: [0] });
    expect(tippe('', { value: 3, min: 1 })).toMatchObject({ typ: 'number', steht: '3', gesetzt: [] });
  });
});
