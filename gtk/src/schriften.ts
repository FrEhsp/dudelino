// Die Sticker-Schriften liegen neben dem Programm (schriften/). fontconfig findet sie über eine eigene fonts.conf,
// die die des Systems einbindet. Muss vor der ersten Schrift gesetzt sein, darum ganz zuerst geladen.
// @ts-nocheck
import GLib from 'gi://GLib';
const hier = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const conf = GLib.build_filenamev([hier, 'schriften', 'fonts.conf']);
if (!GLib.getenv('FONTCONFIG_FILE') && GLib.file_test(conf, GLib.FileTest.EXISTS)) GLib.setenv('FONTCONFIG_FILE', conf, true);
