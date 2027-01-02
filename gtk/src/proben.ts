// Nur im Bau mit PROBEN=1 (baue.mjs), nie im Paket: öffnet beim Start eine Seite für Bildschirmfotos und Klicktests.
//   --foto SEITE[:ARG] ORDNER     ORDNER statt SD-Karte, meldet BEREIT auf stderr
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
import { card, updateSettings } from '../../src/app/state';
import { memories, showMemory, rememberNow } from '../../src/app/remembered';
import { loetplanSeite } from './loetplan';
import { hinzufuegen } from './hinzufuegen';
import { cdDialog } from './cd';
import { cd } from '../../src/features/add/cdImport';
import { wortkarteDialog } from './wortkarte';
import { vieleKarten } from './viele';
import { karteEinrichten } from './karte';
import { tastenzettel, tastenSticker } from './zettel';
import { logbuch } from './bastler';
import { kartenleser } from './leser';
import { teileTesten } from './teile';
import { boxTesten } from './boxpruefen';
import { boxEinstellen } from './boxeinstellen';
import { firmwareAufspielen, fotoWizard } from './firmware';
import { systemAnsagen } from './ansagen';
import { usbHilfe } from './usbhilfe';
import { quelleOeffnen } from './entdecken';
import { alleCoverDialog, coverDialog } from './fachdialoge';
import { spezialkarten, spezialkarteDialog } from './spezialkarten';
import { hilfeSeite } from './hilfe';
import { gesundheit } from './gesundheit';
import { karteAufbauen } from './aufbauen';
import { inhaltsliste } from './inhaltsliste';
import { aufAndereKarte } from './kopieren';
import { gruendlichPruefen } from './gruendlich';
import { kartentest } from './kartentest';
import { druckerEinrichten } from './ausrichten';
import { einstellungenSeite } from './einstellungen';
import { cardItems, selectAll } from '../../src/features/cards/items';
import { currentIndex, searchText } from '../../src/features/sources/state';

export function vorfuehren(f: any, foto: string, ordner: string | null): void {
  const warte = (dann: () => void) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { if (ordner && card.value?.status !== 'ready') return true; dann(); return false; });
  warte(() => {
    const [seite, arg] = foto.split(':');
    if (seite === 'spiel') {
      // Test: ersten Titel von Fach 1 abspielen, nach 4 s sagen, wie weit er ist.
      const c = card.value, fo = c.scan.folders[0], t = fo.tracks[0];
      const pfad = GLib.build_filenamev([c.volume.root.path, fo.name, t.name]);
      f.spiele(pfad, new Gtk.Button());
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => { const m = f.spieler; printerr('SPIEL', pfad, m?.timestamp, m?.playing, m?.error?.message); return false; });
    }
    else if (seite === 'gemerkt') {
      // Test: Karte merken, dann ohne Karte die Liste (oder mit arg die gemerkte Box im Regal).
      updateSettings({ rememberBoxes: true });
      void rememberNow().then(() => { card.value = null; if (arg) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { void showMemory(memories.peek()[0].id).then(() => { if (arg === 's') { f.stack.set_visible_child_name('sticker'); selectAll(cardItems.value, true); } }); return false; }); });
    }
    else if (seite === 'fach') f.zeigeFach(Number(arg ?? 9));
    else if (seite === 'logbuch') { f.bastler(); logbuch(f); }
    else if (seite === 'leser') { f.bastler(); kartenleser(f); }
    else if (seite === 'teile') { f.bastler(); teileTesten(f); }
    else if (seite === 'boxtest') { f.bastler(); boxTesten(f); }
    else if (seite === 'einstellen') { boxEinstellen(f); }
    else if (seite === 'ansagen') { systemAnsagen(f); }
    else if (seite === 'usb') { usbHilfe(f); }
    else if (seite === 'pruefen') gesundheit(f);
    else if (seite === 'inhalt') inhaltsliste(f);
    else if (seite === 'allecover') alleCoverDialog(f);
    else if (seite === 'drucker') druckerEinrichten(f);
    else if (seite === 'cover') coverDialog(f, 0, arg ?? '', () => undefined);
    else if (seite === 'kopieren') aufAndereKarte(f);
    else if (seite === 'gruendlich') gruendlichPruefen(f, () => gesundheit(f));
    else if (seite === 'kartentest') kartentest(f, () => gesundheit(f));
    else if (seite === 'aufbauen') karteAufbauen(f, (arg as any) || 'rebuild');
    else if (seite === 'hilfe') { hilfeSeite(f); if (arg) hilfeSeite(f, arg); }
    else if (seite === 'spezial') { spezialkarten(f); if (arg === 'neu') spezialkarteDialog(f); }
    else if (seite === 'entdecken') { f.stack.set_visible_child_name('entdecken'); if (arg) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { if (!currentIndex.peek()) return true; if (arg.startsWith('suche=')) searchText.value = arg.slice(6); else quelleOeffnen(f, arg); return false; }); }
    else if (seite === 'firmware') { if (arg) fotoWizard(arg); firmwareAufspielen(f); }
    else if (seite === 'dlg') { f.zeigeFach(2); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f._fachAkt?.(arg); return false; }); }
    else if (seite === 'hinzufuegen') hinzufuegen(f);
    else if (seite === 'cd') {
      // Test: „Von einer CD“ (Probelaufwerk: DUDELINO_CD_PROBE). „cd:lesen“ liest sie ein, „cd:karte“ bringt sie auf die Karte.
      cdDialog(f, undefined, (nr) => hinzufuegen(f, nr));
      if (arg) {
        let n = 0;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
          const s = cd.peek();
          if (n === 0 && s.disc && s.disc.lookup !== 'busy') { n = 1; (f as any)._cdTest.einlesen(); }
          else if (n === 1 && s.taken.length) { if (arg === 'lesen') { printerr('BEREIT'); return false; } n = 2; (f as any)._cdTest.weiter(); }
          else if (n === 2 && f._test?.stufe() === 'review') { if (arg === 'ansehen') { printerr('BEREIT'); return false; } n = 3; f._test.los(); }
          else if (n === 3 && f._test.stufe() === 'done') { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => { printerr('BEREIT'); return false; }); return false; }
          return true;
        });
        return;
      }
    }
    else if (seite === 'importieren' || seite === 'uebertragen') {
      // Test: Ordner aus TONUINO_IMPORT wählen, ansehen, bei "uebertragen" auch auf die Karte.
      hinzufuegen(f); if ((__PROBEN__ ? GLib.getenv('TONUINO_DATEIEN') : null)) f._test.dateien(); else f._test.ordner();
      let los = false;
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        const st = f._test.stufe();
        if (seite === 'uebertragen' && st === 'review' && !los) { los = true; f._test.los(); const ab = Number((__PROBEN__ ? GLib.getenv('TONUINO_ABBRECHEN') : null) ?? 0); if (ab) GLib.timeout_add(GLib.PRIORITY_DEFAULT, ab, () => { printerr('TEST: Abbrechen'); f._test.abbrechen(); return false; }); }
        if ((seite === 'importieren' && st === 'review') || st === 'done') { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => { printerr('BEREIT'); return false; }); return false; }
        return true;
      });
      return;
    }
    else if (seite === 'sticker') { f.stack.set_visible_child_name('sticker'); if (arg) f.sticker.teil(arg as any); }
    else if (seite === 'pdf') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => { f.sticker.speichern(); return false; }); }
    else if (seite === 'druck') { f.stack.set_visible_child_name('sticker'); f.sticker.drucken(); }
    else if (seite === 'karte') { const ns = karteEinrichten(f, 5); if (arg) { const i = ['reader', 'box', 'qr', 'wifi'].indexOf(arg); f._karte.wegWahl.selected = Math.max(0, i); } }
    else if (seite === 'tastenzettel') { f.bastler(); tastenzettel(f); }
    else if (seite === 'tastensticker') { f.bastler(); tastenSticker(f); }
    else if (seite === 'viele') { if (arg) selectAll(cardItems.value, true); vieleKarten(f); if (arg) f._viele?.(arg); }
    else if (seite === 'wortkarte') { f.stack.set_visible_child_name('sticker'); wortkarteDialog(f); }
    else if (seite === 'anpassen') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f.stickerAnpassenFuer(Number(arg) || 1); return false; }); }
    else if (seite === 'bogen') { f.stack.set_visible_child_name('sticker'); f.stickerSplit.show_content = true; }
    else if (seite === 'stickerliste') { f.stack.set_visible_child_name('sticker'); f.sticker.teil('sticker'); }
    else if (seite === 'menue') f.menue.popup();
    else if (seite === 'bastler') f.bastler();
    else if (seite === 'loetplan') { f.bastler(); f.nav.push(loetplanSeite(arg, f)); }
    else if (seite === 'einstellungen') einstellungenSeite(f);
    else if (seite === 'werkstatt') f.stack.set_visible_child_name('werkstatt');
    else if (seite === 'hilfe') f.hilfe();
    else if (seite === 'ueber') f.ueber();
    else if (seite === 'umbenennen') f.boxUmbenennen();
    else if (seite === 'name') f.nameAendern(f.regalDaten[0]);
    else if (seite === 'loeschen') f.loeschen(f.regalDaten[0]);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, /sticker|druck|pdf|karte|tasten/.test(seite) ? 5000 : 1500, () => { const m = (w) => w.measure(Gtk.Orientation.HORIZONTAL, -1)[0]; printerr('BREITE', f.win.get_width(), f.regal.measure(Gtk.Orientation.HORIZONTAL, -1)[1], f.regal.get_first_child()?.measure(Gtk.Orientation.HORIZONTAL, -1), m(f.toast), m(f.split), m(f.regalStack), m(f.seitenleiste), m(f.regal)); printerr('BEREIT'); return false; });
  });
}
