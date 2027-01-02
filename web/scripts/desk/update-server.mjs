// Ein nachgestelltes „neuestes Release“ für den Test der Updates auf echten Rechnern (echt-windows.ps1, echt-mac.sh).
// Nur das Test-Programm (cargo feature "proben") hört auf DUDELINO_UPDATE und DUDELINO_UPDATE_KEY.
//   node web/scripts/desk/update-server.mjs <paket> <fassung>
//   node web/scripts/desk/update-server.mjs schluessel     (der öffentliche Schlüssel für DUDELINO_UPDATE_KEY)
// http://127.0.0.1:8123/latest, /<v…>/<Name>; /modus/veraendert liefert die Datei mit einem gekippten Bit,
// /modus/unterschrift eine falsche Unterschrift, /modus/gut wieder alles richtig.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

// Ein Schlüssel nur für diesen Test: lauter Siebenen. Dudelino selbst nimmt nur den des Projekts.
const schluessel = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.alloc(32, 7)]), format: 'der', type: 'pkcs8' });
const [datei, fassung] = process.argv.slice(2);
if (datei === 'schluessel') { console.log(createPublicKey(schluessel).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')); process.exit(0); }
const gut = readFileSync(datei);
const schlecht = Buffer.from(gut);
schlecht[schlecht.length >> 1] ^= 1;
const name = datei.endsWith('.exe') ? 'Dudelino-Windows.exe' : 'Dudelino-Mac.dmg';
const summe = createHash('sha256').update(gut).digest('hex');
const liste = Buffer.from(`Dudelino ${fassung}\n${summe}  ${name}\n`);
const unterschrift = (von) => Buffer.from(`${sign(null, von, schluessel).toString('base64')}\n`);
let modus = 'gut';
createServer((req, res) => {
  console.log(req.url, req.headers['user-agent']);
  if (req.url.startsWith('/modus/')) { modus = req.url.slice(7); res.end(modus); return; }
  if (req.url === '/latest') {
    res.end(JSON.stringify({ tag_name: `v${fassung}`, assets: [{ name, size: gut.length, digest: `sha256:${summe}`, browser_download_url: `http://127.0.0.1:8123/v${fassung}/${name}` }] }));
    return;
  }
  const da = {
    [name]: modus === 'veraendert' ? schlecht : gut,
    'Dudelino-Pruefsummen.txt': liste,
    'Dudelino-Pruefsummen.txt.sig': unterschrift(modus === 'unterschrift' ? Buffer.from('etwas anderes') : liste),
  }[req.url.slice(`/v${fassung}/`.length)];
  if (!da || !req.url.startsWith(`/v${fassung}/`)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-length': da.length }).end(da);
}).listen(8123, '127.0.0.1');
