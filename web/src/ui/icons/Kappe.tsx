import type { CapColor } from './caps';

/**
 * An arcade button seen from above, without a sign in it (prototype of the 7
 * agents, Frank 5.11.2026 18:42: „die vorherigen Arcade Buttons, das sah
 * geiler aus“): ink rim, a darker ring, a light lip on top. Drawn with CSS
 * (prototyp.css .kappe); the word beside it says where it goes. Pressed, only
 * the inner disc goes down, the ring stays (Frank 6.11.2026), 70 ms.
 */
export function Kappe({ color, size = 30 }: { color: CapColor; size?: number }) {
  return <i class={`kappe ${color}`} style={size === 30 ? undefined : { width: `${size}px`, height: `${size}px` }} aria-hidden="true" />;
}
