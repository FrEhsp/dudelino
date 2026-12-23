// Ergänzungen zu den GTK-Typen, nur für die Typprüfung.
import '@girs/gtk-4.0';
import '@girs/gio-2.0';
import '@girs/cairo-1.0';
import type Gio from 'gi://Gio';

declare module '@girs/gtk-4.0' {
  namespace Gtk {
    /** Was das Programm an eigene Bausteine hängt (GJS erlaubt das). Neue Namen hier eintragen, dann fallen vertippte auf. */
    interface Widget {
      _album?: any;
      _art?: any;
      _auswahl?: any;
      _auswahlAuf?: any;
      _balken?: any;
      _box?: any;
      _datei?: any;
      _doppelt?: any;
      _folgenZeigen?: any;
      _gruppen?: any;
      _haengt?: any;
      _haken?: any;
      _hoch?: any;
      _id?: any;
      _jetzt?: any;
      _knoepfe?: any;
      _label?: any;
      _lauf?: any;
      _los?: any;
      _meldungWeiter?: any;
      _menueKnopf?: any;
      _mitMenue?: any;
      _mitnehmen?: any;
      _name?: any;
      _neu?: any;
      _neuEinlesen?: any;
      _nr?: any;
      _offen?: any;
      _offeneMeldungen?: any;
      _ohneModus?: any;
      _paare?: any;
      _pfad?: any;
      _pfeil?: any;
      _px?: any;
      _quelle?: any;
      _rollen?: any;
      _rollenAuf?: any;
      _ruht?: any;
      _runter?: any;
      _schluessel?: any;
      _schmal?: any;
      _speichern?: any;
      _suche?: any;
      _text?: any;
      _texte?: any;
      _titel?: any;
      _toast?: any;
      _tun?: any;
      _unfertig?: any;
      _usbAn?: any;
      _veraltet?: any;
      _verlassen?: any;
      _verwerfen?: any;
      _vorgemerktAuf?: any;
      _was?: any;
      _wegVerbunden?: any;
      _wegwerfen?: any;
      _zahlen?: any;
      _zeilen?: any;
      _zurueck?: any;
      /** Setzt die Zeile auf den Wert des Zustands (sticker.ts: wahl, schalter, regler). */
      auffrischen?: (e?: any) => void;
    }
    /** Mit Rückruf, so wie GTK sie anbietet; die Pakete kennen nur die Fassung ohne. */
    interface FileDialog {
      open(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
      open_multiple(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
      select_folder(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
      save(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
    }
    interface FileLauncher {
      launch(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
    }
    interface UriLauncher {
      launch(parent: Window | null, cancellable: Gio.Cancellable | null, callback: Gio.AsyncReadyCallback<this> | null): void;
    }
  }
}

declare module '@girs/gio-2.0' {
  namespace Gio {
    interface Subprocess {
      /** Welcher Plan gerade gezeichnet wird (loetplan.ts). */
      _pfad?: string;
    }
  }
}

declare module '@girs/cairo-1.0' {
  namespace cairo {
    /** Die Zeichenbefehle, die GJS von Hand bereitstellt; die Pakete beschreiben sie nicht. */
    interface Context {
      setSourceRGBA(rot: number, gruen: number, blau: number, deckung: number): void;
      setLineWidth(breite: number): void;
      moveTo(x: number, y: number): void;
      lineTo(x: number, y: number): void;
      newPath(): void;
      closePath(): void;
      rectangle(x: number, y: number, breite: number, hoehe: number): void;
      arc(x: number, y: number, radius: number, von: number, bis: number): void;
      fill(): void;
      stroke(): void;
    }
  }
}
