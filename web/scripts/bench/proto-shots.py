"""
Bilder des Prototyps der 7 Agenten in WebKitGTK (wie die Linux-App), zum
Vergleich Seite für Seite mit scripts/bench/shots.py.

    python3.12 scripts/bench/proto-shots.py AUSGABE GRÖSSEN SEITEN [dunkel]

SEITEN: Adressen nach dem # des Prototyps, z. B. "box,box/09,neu,hilfe".
PROTO: Ordner des Prototyps (Vorgabe: design/7-agenten/ergebnis/prototyp im Projektordner).
"""
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import webkit as W  # noqa: E402
from gi.repository import WebKit2  # noqa: E402

out, sizes, routes = sys.argv[1], sys.argv[2], sys.argv[3]
dark = len(sys.argv) > 4 and sys.argv[4] == 'dunkel'
proto = os.environ.get('PROTO', 'design/prototyp')
os.makedirs(out, exist_ok=True)


def grab(page, path):
    gw = page.win.get_window()
    _, ox, oy = gw.get_origin()
    w, h = gw.get_width(), gw.get_height()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', f'{w}x{h}', '-i', f"{os.environ['DISPLAY']}+{ox},{oy}", '-frames:v', '1', path], check=True)


for size in sizes.split(','):
    w, h = (int(x) for x in size.split('x'))
    for route in routes.split(','):
        base = f'/tmp/tonuino-bench/webkit-profile-proto-{os.getpid()}'
        shutil.rmtree(base, ignore_errors=True)
        dm = WebKit2.WebsiteDataManager(base_data_directory=base + '/data', base_cache_directory=base + '/cache')
        p = W.Page(dm, '', w, h, 'default')
        p.open(f'file://{proto}/index.html' + ('?dunkel=1' if dark else '') + '#' + route)
        W.pump(lambda: False, 2.5)
        name = 'proto-' + route.strip('/').replace('/', '-') + f'-{size}' + ('-dunkel' if dark else '')
        grab(p, os.path.join(out, name + '.png'))
        print(name, flush=True)
        p.close()
        shutil.rmtree(base, ignore_errors=True)
