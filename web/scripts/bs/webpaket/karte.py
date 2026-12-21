#!/usr/bin/env python3
"""Dudelino, Web-Version: kleiner Webserver nur fuer diesen Rechner.

Zeigt die App und schreibt fuer sie direkt auf die SD-Karte, auch in Firefox
(Firefox laesst Webseiten nicht selbst auf Ordner schreiben). Nur Python 3,
nichts zu installieren.

Sicherheit: lauscht nur auf 127.0.0.1. Auf die Karte darf nur, wer den
Schluessel kennt, den starten.sh beim Start auswuerfelt und der App in der
Adresse mitgibt; fremde Seiten kennen ihn nicht. Der Host-Kopf muss
127.0.0.1:PORT sein (gegen DNS-Rebinding). Pfade bleiben unter dem
Einhaengepunkt der Karte.

SD-Karten: alles unter /media, /run/media und /mnt mit FAT, exFAT oder
FUSE-Dateisystem. TONUINO_KARTEN=/pfad1:/pfad2 nennt weitere Ordner (Tests).
"""
import errno
import json
import os
import secrets
import shutil
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PORT = int(os.environ.get("PORT", "8765"))
SCHLUESSEL = os.environ.get("TONUINO_SCHLUESSEL") or secrets.token_urlsafe(24)
FS = {"vfat", "msdos", "exfat", "fuseblk", "ntfs3"}
WURZELN = ("/media/", "/run/media/", "/mnt/")
CHUNK = 1024 * 1024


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


def karten():
    gefunden = []
    try:
        with open("/proc/mounts", encoding="utf-8", errors="replace") as f:
            for zeile in f:
                teile = zeile.split()
                if len(teile) < 4:
                    continue
                mp, fs = unescape_mount(teile[1]), teile[2]
                if fs in FS and mp.startswith(WURZELN):
                    gefunden.append((mp, fs, "ro" in teile[3].split(",")))
    except OSError:
        pass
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


def ziel(q, schluessel="pfad"):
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
    return voll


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
        return bool(SCHLUESSEL) and self.headers.get("X-Karte-Schluessel") == SCHLUESSEL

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
    def get_karten(self, q):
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
        start, ende = 0, groesse - 1
        bereich = self.headers.get("Range", "")
        if bereich.startswith("bytes="):
            a, _, b = bereich[6:].partition("-")
            start = int(a or 0)
            ende = min(groesse - 1, int(b)) if b else groesse - 1
        laenge = max(0, ende - start + 1)
        with open(p, "rb") as f:
            self.send_response(206 if bereich else 200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(laenge))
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
        p = ziel(q)
        if os.path.isdir(p):
            raise Fehler("falsche-art", 409)
        dazu = (q.get("dazu") or ["0"])[0] == "1"
        fertig = (q.get("fertig") or ["0"])[0] == "1"
        rest = int(self.headers.get("Content-Length", "0"))
        with open(p, "ab" if dazu else "wb") as f:
            while rest > 0:
                stueck = self.rfile.read(min(CHUNK, rest))
                if not stueck:
                    break
                f.write(stueck)
                rest -= len(stueck)
            f.flush()
            if fertig:
                os.fsync(f.fileno())
        self._json(200, {"ok": True})

    def post_ordner(self, q):
        p = ziel(q)
        if os.path.isfile(p):
            raise Fehler("falsche-art", 409)
        os.makedirs(p, exist_ok=True)
        self._json(200, {"ok": True})

    def delete_eintrag(self, q):
        p = ziel(q)
        if p == os.path.realpath((q.get("karte") or [""])[0]):
            raise Fehler("pfad", 400)
        if os.path.isdir(p) and not os.path.islink(p):
            if (q.get("rekursiv") or ["0"])[0] == "1":
                shutil.rmtree(p)
            else:
                os.rmdir(p)
        else:
            os.remove(p)
        self._json(200, {"ok": True})

    def post_umbenennen(self, q):
        von, nach = ziel(q, "von"), ziel(q, "nach")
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
    global PORT
    ordner = os.path.dirname(os.path.abspath(__file__))
    os.chdir(ordner)
    server = None
    for port in range(PORT, PORT + 20):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), lambda *a, **k: Handler(*a, directory=ordner, **k))
            PORT = port
            break
        except OSError:
            continue
    if server is None:
        print("Kein freier Port gefunden.")
        return 1
    url = f"http://127.0.0.1:{PORT}/index.html?karte={SCHLUESSEL}"
    print(f"Dudelino läuft auf http://127.0.0.1:{PORT}/. Zum Beenden dieses Fenster schließen oder Strg+C drücken.")
    if os.environ.get("TONUINO_KEIN_BROWSER") != "1":
        webbrowser.open(url)
    else:
        print(url, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
