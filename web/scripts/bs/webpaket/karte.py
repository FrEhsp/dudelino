#!/usr/bin/env python3
"""Dudelino, Web-Version: kleiner Webserver nur fuer diesen Rechner.

Zeigt die App und schreibt fuer sie direkt auf die SD-Karte, auch in Firefox
(Firefox laesst Webseiten nicht selbst auf Ordner schreiben). Nur Python 3,
nichts zu installieren.

Sicherheit: lauscht nur auf 127.0.0.1. Auf die Karte darf nur, wer den
Schluessel kennt, den der erste Start auswuerfelt und der App in der Adresse
mitgibt; fremde Seiten kennen ihn nicht. Der Host-Kopf muss 127.0.0.1:PORT
sein (gegen DNS-Rebinding). Pfade bleiben unter dem Einhaengepunkt der Karte.
Unter Linux muss die Verbindung ausserdem vom selben Benutzer kommen
(/proc/net/tcp): Nur darum darf der Schluessel ueber den Neustart hinaus gelten
(~/.config/dudelino/schluessel, nur fuer den Benutzer lesbar). Wo das System
das nicht sagt, gilt jeder Schluessel fuer einen Start.

Schreiben: Eine vorhandene Datei wird erst ersetzt, wenn die neue ganz auf der
Karte ist (Hilfsdatei daneben, fsync, umbenennen). Eine neue Datei entsteht
gleich unter ihrem Namen, denn FAT behaelt die Reihenfolge, in der Dateien
angelegt werden, und manche MP3-Player spielen danach. Was abbricht, geht weg.

SD-Karten: alles unter /media, /run/media und /mnt (Mac: /Volumes) mit FAT,
exFAT oder FUSE-Dateisystem. TONUINO_KARTEN=/pfad1:/pfad2 nennt weitere Ordner
(Tests).
"""
import errno
import hmac
import http.client
import json
import os
import re
import secrets
import shutil
import signal
import socket
import stat
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PORT = int(os.environ.get("PORT", "8765"))
SCHLUESSEL = os.environ.get("TONUINO_SCHLUESSEL", "")
ORDNER = os.path.dirname(os.path.abspath(__file__))
FS = {"vfat", "msdos", "exfat", "fuseblk", "ntfs3"}
WURZELN = ("/media/", "/run/media/", "/mnt/")
CHUNK = 1024 * 1024
# Hilfsdatei beim Schreiben: "SD-Karte pruefen" kennt die Endung als Rest eines abgebrochenen Speicherns (sd.ts).
ENDUNG = ".tonuino-tmp"
# So lange (Sekunden) wartet eine Datei auf ihr naechstes Stueck; dann gilt das Schreiben als abgebrochen.
RUHE = 60


def unescape_mount(p):
    # /proc/mounts schreibt Leerzeichen und Co. als \040 usw.
    out, i = [], 0
    while i < len(p):
        if p[i] == "\\" and i + 3 < len(p) and p[i + 1 : i + 4].isdigit():
            out.append(chr(int(p[i + 1 : i + 4], 8)))
            i += 4
        else:
            out.append(p[i])
            i += 1
    return "".join(out)


def mac_laufwerk(zeile):
    # /dev/disk4s1 on /Volumes/TONUINO (msdos, local, nodev, nosuid, read-only, noowners)
    m = re.fullmatch(r"\S+ on (/Volumes/.+) \((\w+)(.*)\)", zeile)
    return (m[1], m[2], "read-only" in m[3]) if m and m[2] in FS else None


def laufwerke():
    """(Pfad, Dateisystem, nur lesen) je Laufwerk, das eine SD-Karte sein kann."""
    try:
        with open("/proc/mounts", encoding="utf-8", errors="replace") as f:
            alle = [z.split() for z in f]
        for teile in alle:
            if len(teile) >= 4 and teile[2] in FS and unescape_mount(teile[1]).startswith(WURZELN):
                yield unescape_mount(teile[1]), teile[2], "ro" in teile[3].split(",")
    except OSError:
        try:
            liste = subprocess.run(["/sbin/mount"], capture_output=True, text=True, timeout=5).stdout
        except (OSError, subprocess.SubprocessError):
            liste = ""
        yield from filter(None, map(mac_laufwerk, liste.splitlines()))


def karten():
    gefunden = list(laufwerke())
    for mp in filter(None, os.environ.get("TONUINO_KARTEN", "").split(":")):
        if os.path.isdir(mp):
            gefunden.append((os.path.abspath(mp), "vfat", False))
    out = []
    for mp, fs, ro in gefunden:
        try:
            st = os.statvfs(mp)
        except OSError:
            continue
        out.append({
            "id": mp,
            "name": os.path.basename(mp.rstrip("/")) or mp,
            "fs": fs,
            "gesamt": st.f_blocks * st.f_frsize,
            "frei": st.f_bavail * st.f_frsize,
            "nurLesen": ro,
            "schreibbar": (not ro) and os.access(mp, os.W_OK),
        })
    return out


class Fehler(Exception):
    def __init__(self, code, status):
        super().__init__(code)
        self.code, self.status = code, status


def os_fehler(e):
    if isinstance(e, FileNotFoundError) or e.errno == errno.ENOENT:
        return Fehler("nicht-gefunden", 404)
    if e.errno in (errno.EACCES, errno.EPERM):
        return Fehler("rechte", 403)
    if e.errno == errno.EROFS:
        return Fehler("gesperrt", 403)
    if e.errno in (errno.ENOSPC, errno.EDQUOT):
        return Fehler("voll", 507)
    if e.errno == errno.EEXIST:
        return Fehler("existiert", 409)
    if e.errno == errno.ENOTEMPTY:
        return Fehler("nicht-leer", 409)
    if e.errno == errno.ENOTDIR or e.errno == errno.EISDIR:
        return Fehler("falsche-art", 409)
    return Fehler("io:" + (e.strerror or str(e.errno)), 500)


def ziel(q, schluessel="pfad", wurzel=True):
    karte = (q.get("karte") or [""])[0]
    if karte not in {k["id"] for k in karten()}:
        raise Fehler("nicht-gefunden", 404)
    rel = (q.get(schluessel) or [""])[0].strip("/")
    teile = [t for t in rel.split("/") if t]
    if any(t in (".", "..") or "\0" in t for t in teile):
        raise Fehler("pfad", 400)
    voll = os.path.join(karte, *teile) if teile else karte
    echt = os.path.realpath(voll)
    basis = os.path.realpath(karte)
    if echt != basis and not echt.startswith(basis + os.sep):
        raise Fehler("pfad", 400)
    if echt == basis and not wurzel:
        raise Fehler("pfad", 400)
    return voll


def bereich(kopf, groesse):
    """(Anfang, Ende) aus "Range: bytes=a-b"; None ohne oder mit unverstaendlichem Bereich (dann die ganze Datei)."""
    m = re.fullmatch(r"bytes=(\d*)-(\d*)", kopf or "", re.ASCII)
    if not m or not (m[1] or m[2]) or (m[1] and m[2] and int(m[2]) < int(m[1])):
        return None
    if not m[1]:
        return max(0, groesse - int(m[2])), groesse - 1
    return int(m[1]), min(groesse - 1, int(m[2])) if m[2] else groesse - 1


# ---------- Schreiben, das jederzeit abbrechen darf ----------

class Schreiben:
    """Eine Datei, die gerade in Stuecken kommt. teil: wohin geschrieben wird, bis alles da ist."""

    def __init__(self, lauf, ziel, wurzel):
        self.lauf, self.ziel = lauf, ziel
        self.neu = not os.path.lexists(ziel)
        # Direkt auf der Karte zaehlt die Reihenfolge der Dateien nicht: dort immer ueber die Hilfsdatei.
        self.teil = ziel if self.neu and not wurzel else ziel + ENDUNG
        self.angelegt = self.laeuft = self.fertig = self.weg = False
        self.zeit = time.monotonic()

    def entfernen(self):
        if self.angelegt and (self.neu or not self.fertig):
            try:
                os.remove(self.ziel if self.fertig else self.teil)
            except OSError:
                pass


OFFEN = {}
SPERRE = threading.Lock()


def aufraeumen(alle=False):
    """Was nicht mehr weitergeht (Tab zu, Absturz des Browsers), geht wieder von der Karte."""
    with SPERRE:
        for p, s in list(OFFEN.items()):
            if alle or (not s.laeuft and time.monotonic() - s.zeit > RUHE):
                if not s.fertig:
                    s.entfernen()
                del OFFEN[p]


def ordner_sichern(p):
    try:
        fd = os.open(os.path.dirname(p), os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError:
        pass


# ---------- Wer darf ----------

def eigene_verbindung(fern, hier):
    """Kommt die Verbindung vom selben Benutzer? None, wo das System es nicht sagt (nur Linux kann es)."""
    def wie_im_kern(adresse):
        return "%08X:%04X" % (int.from_bytes(socket.inet_aton(adresse[0]), sys.byteorder), adresse[1])

    von, nach, gelesen = wie_im_kern(fern), wie_im_kern(hier), False
    for datei in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            with open(datei) as f:
                for zeile in f:
                    t = zeile.split()
                    if len(t) > 7 and t[1].endswith(von) and t[2].endswith(nach):
                        return int(t[7]) == os.getuid()
            gelesen = True
        except OSError:
            pass
    return False if gelesen else None


def schluessel_datei():
    return os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "dudelino", "schluessel")


def schluessel_lesen():
    try:
        fd = os.open(schluessel_datei(), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            st = os.fstat(fd)
            k = f.read(200).decode("ascii", "replace").strip()
    except OSError:
        return ""
    eigen = stat.S_ISREG(st.st_mode) and st.st_uid == os.getuid() and not st.st_mode & 0o077
    return k if eigen and re.fullmatch(r"[A-Za-z0-9_-]{16,}", k) else ""


def schluessel_merken(k):
    datei = schluessel_datei()
    neu = f"{datei}.{os.getpid()}"
    try:
        os.makedirs(os.path.dirname(datei), mode=0o700, exist_ok=True)
        fd = os.open(neu, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(k + "\n")
        os.replace(neu, datei)
    except OSError:
        pass  # Dann gilt er nur fuer diesen Start.


def laeuft_schon(port):
    """Der Ordner des Dudelino, das auf diesem Anschluss schon laeuft und denselben Schluessel hat; sonst None."""
    if not SCHLUESSEL:
        return None
    try:
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        c.request("GET", "/__karte/wer", headers={"X-Karte-Schluessel": SCHLUESSEL})
        r = c.getresponse()
        return json.loads(r.read(10000))["ordner"] if r.status == 200 else None
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return None


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, status, daten):
        body = json.dumps(daten).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _erlaubt(self):
        host = self.headers.get("Host", "")
        herkunft = self.headers.get("Origin")
        eigene = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
        if host not in eigene or (herkunft and herkunft.split("://", 1)[-1] not in eigene):
            return False
        if not SCHLUESSEL or not hmac.compare_digest(self.headers.get("X-Karte-Schluessel", "").encode(), SCHLUESSEL.encode()):
            return False
        return eigene_verbindung(self.client_address, self.connection.getsockname()) is not False

    def _karte(self, methode):
        teile = urlsplit(self.path)
        if not teile.path.startswith("/__karte/"):
            return False
        if not self._erlaubt():
            self._json(403, {"fehler": "schluessel"})
            return True
        q = parse_qs(teile.query)
        was = teile.path[len("/__karte/"):]
        try:
            getattr(self, f"{methode}_{was}".replace("-", "_"), self._unbekannt)(q)
        except Fehler as e:
            self._json(e.status, {"fehler": e.code})
        except OSError as e:
            f = os_fehler(e)
            self._json(f.status, {"fehler": f.code})
        return True

    def _unbekannt(self, q):
        raise Fehler("unbekannt", 404)

    # --- lesen
    def get_wer(self, q):
        self._json(200, {"ordner": ORDNER})

    def get_karten(self, q):
        aufraeumen()
        self._json(200, karten())

    def get_liste(self, q):
        p = ziel(q)
        out = []
        with os.scandir(p) as it:
            for e in it:
                try:
                    if e.is_dir(follow_symlinks=False):
                        out.append({"name": e.name, "kind": "directory"})
                    else:
                        st = e.stat(follow_symlinks=False)
                        out.append({"name": e.name, "kind": "file", "size": st.st_size, "modified": int(st.st_mtime * 1000)})
                except OSError:
                    out.append({"name": e.name, "kind": "file"})
        self._json(200, out)

    def get_datei(self, q):
        p = ziel(q)
        if os.path.isdir(p):
            raise Fehler("falsche-art", 409)
        groesse = os.path.getsize(p)
        teil = bereich(self.headers.get("Range"), groesse)
        start, ende = teil or (0, groesse - 1)
        laenge = max(0, ende - start + 1)
        with open(p, "rb") as f:
            self.send_response(200 if not teil else 206 if laenge else 416)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(laenge))
            if teil:
                self.send_header("Content-Range", f"bytes {start}-{ende}/{groesse}" if laenge else f"bytes */{groesse}")
            self.end_headers()
            f.seek(start)
            rest = laenge
            while rest > 0:
                stueck = f.read(min(CHUNK, rest))
                if not stueck:
                    break
                self.wfile.write(stueck)
                rest -= len(stueck)

    # --- schreiben
    def put_datei(self, q):
        laenge = self.headers.get("Content-Length", "")
        if not (laenge.isascii() and laenge.isdigit()):
            raise Fehler("laenge", 411)
        self.rest = int(laenge)
        self.connection.settimeout(RUHE)
        try:
            p = ziel(q)
            if os.path.isdir(p):
                raise Fehler("falsche-art", 409)
            # Schreibgeschuetzt heisst: nicht ersetzen, auch wenn der Ordner das Umbenennen zuliesse.
            if os.path.lexists(p) and not os.access(p, os.W_OK):
                raise Fehler("rechte", 403)
            lauf = (q.get("lauf") or [""])[0]
            dazu = (q.get("dazu") or ["0"])[0] == "1"
            fertig = (q.get("fertig") or ["0"])[0] == "1"
            self._stueck(p, lauf, dazu, fertig, os.path.dirname(p) == (q.get("karte") or [""])[0])
        except (Fehler, OSError):
            # Den Rest noch annehmen: Bleibt er liegen, bricht die Verbindung ab, bevor der Browser die Antwort liest.
            while self.rest > 0 and self._lies():
                pass
            raise
        self._json(200, {"ok": True})

    def _lies(self):
        try:
            stueck = self.rfile.read(min(CHUNK, self.rest))
        except OSError:
            stueck = b""
        self.rest -= len(stueck)
        return stueck

    def _stueck(self, p, lauf, dazu, fertig, wurzel):
        aufraeumen()
        with SPERRE:
            s = OFFEN.get(p)
            offen = s and not s.fertig
            if dazu:
                if not offen or s.laeuft or s.lauf != lauf:
                    raise Fehler("abgebrochen", 409)
            else:
                if offen and (s.laeuft or s.lauf != lauf):
                    raise Fehler("belegt", 409)
                if offen:
                    s.entfernen()
                s = OFFEN[p] = Schreiben(lauf, p, wurzel)
            s.laeuft = True
        ganz = False
        try:
            if not dazu and s.teil != p and os.path.lexists(s.teil):
                os.remove(s.teil)  # Rest eines frueheren Abbruchs
            fd = os.open(s.teil, os.O_WRONLY | os.O_NOFOLLOW | (os.O_APPEND if dazu else os.O_CREAT | os.O_EXCL), 0o666)
            s.angelegt = True
            with os.fdopen(fd, "wb") as f:
                while self.rest > 0:
                    stueck = self._lies()
                    if not stueck:
                        raise Fehler("abgebrochen", 400)
                    f.write(stueck)
                f.flush()
                if fertig:
                    os.fsync(f.fileno())
            if fertig and not s.weg:
                if s.teil != p:
                    os.replace(s.teil, p)
                    ordner_sichern(p)
                s.fertig = True
            ganz = True
        finally:
            with SPERRE:
                s.laeuft, s.zeit = False, time.monotonic()
                if (s.weg or not ganz) and OFFEN.get(p) is s:
                    s.entfernen()
                    del OFFEN[p]

    def post_verwerfen(self, q):
        """Die App hat das Schreiben abgebrochen: Angefangenes weg, eine vorhandene Datei bleibt, wie sie war."""
        with SPERRE:
            s = OFFEN.get(ziel(q))
            if s and s.lauf == (q.get("lauf") or [""])[0]:
                if s.laeuft:
                    s.weg = True
                else:
                    s.entfernen()
                    del OFFEN[s.ziel]
        self._json(200, {"ok": True})

    def post_ordner(self, q):
        p = ziel(q)
        if os.path.isfile(p):
            raise Fehler("falsche-art", 409)
        os.makedirs(p, exist_ok=True)
        self._json(200, {"ok": True})

    def delete_eintrag(self, q):
        p = ziel(q, wurzel=False)
        if os.path.isdir(p) and not os.path.islink(p):
            if (q.get("rekursiv") or ["0"])[0] == "1":
                shutil.rmtree(p)
            else:
                os.rmdir(p)
        else:
            os.remove(p)
        self._json(200, {"ok": True})

    def post_umbenennen(self, q):
        von, nach = ziel(q, "von", False), ziel(q, "nach", False)
        if os.path.exists(nach) and os.path.normcase(von) != os.path.normcase(nach) and von.lower() != nach.lower():
            raise Fehler("existiert", 409)
        os.rename(von, nach)
        self._json(200, {"ok": True})

    def post_sync(self, q):
        os.sync()
        self._json(200, {"ok": True})

    # --- HTTP
    def do_GET(self):
        if not self._karte("get"):
            super().do_GET()

    def do_HEAD(self):
        super().do_HEAD()

    def do_PUT(self):
        if not self._karte("put"):
            self._json(405, {"fehler": "methode"})

    def do_POST(self):
        if not self._karte("post"):
            self._json(405, {"fehler": "methode"})

    def do_DELETE(self):
        if not self._karte("delete"):
            self._json(405, {"fehler": "methode"})


def main():
    global PORT, SCHLUESSEL
    os.chdir(ORDNER)
    # Nur wo der Server sieht, wem eine Verbindung gehoert, gilt der Schluessel weiter: Er steht in der Befehlszeile des
    # Browsers und in dessen Verlauf.
    merken = not SCHLUESSEL and os.access("/proc/net/tcp", os.R_OK)
    if merken:
        SCHLUESSEL = schluessel_lesen()
    server = None
    for port in range(PORT, PORT + 20):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), lambda *a, **k: Handler(*a, directory=ORDNER, **k))
        except OSError:
            anderes = laeuft_schon(port)
            if anderes and anderes != ORDNER:
                print(f"Ein anderes Dudelino läuft noch, gestartet aus {anderes}. Erst dessen Fenster schließen, dann neu starten.")
                return 1
            if anderes:
                print("Dudelino läuft schon. Die Seite öffnet sich im Browser.")
                oeffnen(port)
                return 0
            continue
        PORT = port
        break
    if server is None:
        print("Kein freier Port gefunden.")
        return 1
    if not SCHLUESSEL:
        SCHLUESSEL = secrets.token_urlsafe(24)
        if merken:
            schluessel_merken(SCHLUESSEL)
    for zeichen in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(zeichen, lambda *_: sys.exit(0))
    try:
        print("Dudelino läuft. Zum Beenden dieses Fenster schließen oder Strg+C drücken.")
        oeffnen(PORT)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        aufraeumen(alle=True)
    return 0


def oeffnen(port):
    url = f"http://127.0.0.1:{port}/index.html?karte={SCHLUESSEL}"
    print(f"Adresse für einen anderen Browser: {url}", flush=True)
    if os.environ.get("TONUINO_KEIN_BROWSER") != "1":
        webbrowser.open(url)


if __name__ == "__main__":
    sys.exit(main())
