// Ein nachgestelltes „neuestes Release“ für den Test von „Jetzt aktualisieren“ auf echten Rechnern (echt-windows.ps1,
// echt-mac.sh). Nur das Test-Programm (cargo feature "proben") hört auf DUDELINO_UPDATE.
//   node scripts/desk/update-server.mjs <paket> <fassung>
// http://127.0.0.1:8123/latest, /<v…>/<Name>; /modus/veraendert liefert die Datei mit einem gekippten Bit, /modus/gut wieder richtig.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const [datei, fassung] = process.argv.slice(2);
const gut = readFileSync(datei);
const schlecht = Buffer.from(gut);
schlecht[schlecht.length >> 1] ^= 1;
const name = datei.endsWith('.exe') ? 'Dudelino-Windows.exe' : 'Dudelino-Mac.dmg';
const digest = `sha256:${createHash('sha256').update(gut).digest('hex')}`;
let modus = 'gut';
createServer((req, res) => {
  console.log(req.url, req.headers['user-agent']);
  if (req.url.startsWith('/modus/')) { modus = req.url.slice(7); res.end(modus); return; }
  if (req.url === '/latest') {
    res.end(JSON.stringify({ tag_name: `v${fassung}`, assets: [{ name, size: gut.length, digest, browser_download_url: `http://127.0.0.1:8123/v${fassung}/${name}` }] }));
    return;
  }
  res.writeHead(req.url === `/v${fassung}/${name}` ? 200 : 404, { 'content-length': gut.length }).end(modus === 'gut' ? gut : schlecht);
}).listen(8123, '127.0.0.1');
