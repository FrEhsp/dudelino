// @ts-nocheck
import './shim';
import './leinwand';
import './netz';
import GLib from 'gi://GLib';
import { vergleich } from './vergleich';
const loop = GLib.MainLoop.new(null, false);
vergleich().then((l) => { l.forEach((b, i) => GLib.file_set_contents(`/tmp/vg/gjs-${i}.png`, GLib.base64_decode(b))); printerr('fertig'); }, (e) => printerr('FEHLER ' + e + e.stack)).finally(() => loop.quit());
loop.run();
