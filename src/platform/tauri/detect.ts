/**
 * Runtime check without any Tauri imports, so the app can call it before
 * deciding which platform to load (only in the desktop build; the web build
 * leaves the desktop platform out, see __DESKTOP_BUILD__):
 *
 *   const p = isTauri() ? (await import('./platform/tauri')).createTauriPlatform() : …;
 */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !== undefined;
}
