// Sammelt die Lizenztexte aller Pakete, die im Programm stecken (npm und Rust), in eine Datei:
//   node gtk/lizenztexte.mjs ZIEL
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = fileURLToPath(new URL('..', import.meta.url));
const texte = (ordner) => readdirSync(ordner, { withFileTypes: true })
  .filter((d) => d.isFile() && /^(licen[cs]e|copying|notice|unlicense)/i.test(d.name)).map((d) => d.name).sort()
  .map((name) => readFileSync(join(ordner, name), 'utf8').trim());

const pakete = [];
const sperre = JSON.parse(readFileSync(join(wurzel, 'package-lock.json'), 'utf8'));
for (const [pfad, p] of Object.entries(sperre.packages)) {
  const ordner = join(wurzel, pfad);
  if (!pfad || p.dev || !existsSync(ordner)) continue;
  pakete.push({ name: `${pfad.replace(/^.*node_modules\//, '')} ${p.version}`, lizenz: p.license, ordner });
}
const rust = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-unknown-linux-gnu',
  '--manifest-path', join(wurzel, 'src-tauri/Cargo.toml')], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }));
const dabei = new Set(rust.resolve.nodes.map((n) => n.id));
for (const p of rust.packages) if (p.source && dabei.has(p.id)) pakete.push({ name: `${p.name} ${p.version}`, lizenz: p.license, ordner: dirname(p.manifest_path) });

// Gleiche Texte stehen nur einmal da.
const gruppen = new Map();
for (const p of pakete) for (const t of texte(p.ordner).length ? texte(p.ordner) : ['']) gruppen.set(t, [...(gruppen.get(t) ?? []), `${p.name} (${p.lizenz ?? 'siehe Text'})`]);
const strich = '='.repeat(80);
writeFileSync(process.argv[2], [`Dudelino enthält Pakete anderer Projekte. Ihre Lizenzen:`,
  ...[...gruppen].map(([t, namen]) => `${strich}\n${[...new Set(namen)].sort().join('\n')}\n${strich}\n\n${t || 'Das Paket bringt keinen eigenen Lizenztext mit, es gilt die genannte Lizenz (Text unter https://spdx.org/licenses/).'}`)].join('\n\n') + '\n');
console.log(`${pakete.length} Pakete, ${gruppen.size} Texte`);
