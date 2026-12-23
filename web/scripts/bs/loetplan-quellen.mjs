// Quellen je Lötplan (Frank 13.11.: bei jedem Plan die Forum-Beiträge mit Link) für die Web-Version: liest
// loetplan-fritzing/quellen/quellen.json (Lötplan-Thread) und schreibt die schlanke Fassung, die die Seite braucht,
// nach public-bs/bs-loetplan/quellen.json: Plan-Schlüssel → [{ url, titel, art, hinweis }], Belege zuerst.
//   node scripts/bs/loetplan-quellen.mjs [quellen.json]
import { readFileSync, writeFileSync } from 'node:fs';

const von = process.argv[2] ?? new URL('../../../gtk/paket/usr/lib/dudelino/bilder/loetplan/quellen.json', import.meta.url).pathname;
const nach = new URL('../../public-bs/bs-loetplan/quellen.json', import.meta.url).pathname;
const q = JSON.parse(readFileSync(von, 'utf8'));
// Titles in plain words (Audit T7): "„neueste“ Platine, Beitrag 147" instead of "\"neueste\" Platine (#147)".
const lesbar = (t) => t.replace(/"([^"]*)"/g, '„$1“');
const RANG = { quelle: 0, gegenprobe: 1, vergleich: 2, 'vergleich-tng': 3 };
const plaene = {};
for (const [k, v] of Object.entries(q.plaene)) {
  const gesehen = new Set();
  plaene[k] = (v.forum ?? [])
    .filter((f) => f.url && !gesehen.has(f.url) && gesehen.add(f.url))
    .sort((a, b) => (RANG[a.art] ?? 9) - (RANG[b.art] ?? 9))
    .map((f) => ({ url: f.url, titel: f.beitrag ? `${lesbar(f.titel)}, Beitrag ${f.beitrag}` : lesbar(f.titel), art: f.art, ...(f.hinweis ? { hinweis: f.hinweis } : {}) }));
}
// Die Belege der Kabel je Plan (Lötplan-Thread 13.11.: „Belege mit anzeigen, nicht nur die Forum-Liste“): nur die Ids, Text
// und Stufe kommen auf der Seite aus loetplanBelege.ts (dort ohne Dateinamen und Zeilen, Audit T5).
const belege = {};
for (const [k, v] of Object.entries(q.plaene)) if (v.belege?.length) belege[k] = [...new Set(v.belege)];
writeFileSync(nach, JSON.stringify({ stand: '13.11.2026', plaene, belege }));
console.log(`${Object.keys(plaene).length} Pläne, ${Object.values(plaene).flat().length} Beiträge → ${nach}`);
