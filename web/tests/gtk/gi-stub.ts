/* eslint-disable @typescript-eslint/no-explicit-any */
/** Stands in for gi://GLib, gi://Gtk and gi://Adw, so gjs/src/arbeitskopie.ts runs under vitest (see linuxAppSources in vite.config.ts). */
export const made: any[] = [];
export const dirs = new Set<string>();
function widgetClass(kind: string) {
  const C = function (this: any, p: any = {}) {
    const t: any = { ...p, _kind: kind, _h: {} as Record<string, () => unknown> };
    made.push(t);
    return new Proxy(t, {
      get(o, k: string) {
        if (k in o) return o[k];
        if (k === 'connect') return (s: string, fn: () => unknown) => { o._h[s] = fn; };
        return () => undefined;
      },
      set(o, k: string, v) { o[k] = v; return true; },
    });
  } as any;
  return new Proxy(C, { get(t, p: string) { if (p === 'new') return (x: any) => x; return p in t ? t[p] : p; } });
}
const ns = () => new Proxy({}, { get(_t, k: string) { return widgetClass(k); } });
export const Gtk = ns();
export const Adw = ns();
export const GLib = {
  UserDirectory: { DIRECTORY_MUSIC: 1 }, FileTest: { IS_DIR: 1, EXISTS: 2 }, PRIORITY_DEFAULT: 0, SOURCE_CONTINUE: true,
  get_user_special_dir: () => '/home/t/Musik', get_home_dir: () => '/home/t',
  build_filenamev: (l: string[]) => l.join('/'),
  file_test: (p: string) => dirs.has(p),
  mkdir_with_parents: (p: string) => { dirs.add(p); },
  timeout_add: () => 0,
  idle_add: (_p: number, fn: () => unknown) => { setTimeout(fn, 0); return 1; },
  source_remove: () => true, Source: { remove: () => true }, SOURCE_REMOVE: false,
};
