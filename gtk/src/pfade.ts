// Pfade neben dem gebauten Programm.
// @ts-nocheck
import GLib from "gi://GLib";
export const HIER = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
export const bild = (n: string) => GLib.build_filenamev([HIER, "bilder", n]);
