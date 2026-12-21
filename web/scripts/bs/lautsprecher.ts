// Die direkten Lautsprecher-Drähte eines Lötplans, wie lsDraehte() in loetplan.ts der GTK-App (Audit R3, Lötplan 1):
// Hängt der Lautsprecher an einem Extra (Kein Knacken, Kopfhörer erkennen), zeigt der ganze Plan diese Drähte nicht.
// Aus der .fzz (Zip mit der .fz): der Lautsprecher, jeder Draht an ihm und jedes Drahtstück dazwischen. Im SVG heißt ein
// Teil partID = modelIndex × 10.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

/** The .fz text of an .fzz, read from the zip's central directory. */
function fzText(pfad: string): string {
  const b = readFileSync(pfad);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('kein Zip');
  let p = b.readUInt32LE(e + 16);
  const n = b.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const art = b.readUInt16LE(p + 10), groesse = b.readUInt32LE(p + 20), lName = b.readUInt16LE(p + 28), lExtra = b.readUInt16LE(p + 30), lKomm = b.readUInt16LE(p + 32), ab = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + lName);
    if (name.endsWith('.fz')) {
      const start = ab + 30 + b.readUInt16LE(ab + 26) + b.readUInt16LE(ab + 28);
      const roh = b.subarray(start, start + groesse);
      return (art === 8 ? inflateRawSync(roh) : roh).toString('utf8');
    }
    p += 46 + lName + lExtra + lKomm;
  }
  throw new Error('keine .fz in der .fzz');
}

/** The partIDs (as in the SVG) of the wires at the loudspeaker. Empty when there is none or the file cannot be read. */
export function lautsprecherDraehte(fzzPfad: string): string[] {
  let fz: string;
  try { fz = fzText(fzzPfad); } catch { return []; }
  const ls = new Set<string>(), draht = new Map<string, string[]>();
  for (const m of fz.matchAll(/<instance moduleIdRef="([^"]*)" modelIndex="(\d+)"[^>]*>([\s\S]*?)<\/instance>/g)) {
    const [, mod, mi, rumpf] = m;
    if (/loudspeaker/i.test(mod) || /<title>Lautsprecher<\/title>/.test(rumpf)) ls.add(mi);
    else if (mod === 'WireModuleID') draht.set(mi, [...(rumpf.match(/<breadboardView[\s\S]*?<\/breadboardView>/)?.[0] ?? '').matchAll(/<connect connectorId="[^"]*" modelIndex="(\d+)"/g)].map((x) => x[1]));
  }
  const weg = new Set<string>();
  const offen = [...draht.keys()].filter((d) => draht.get(d)!.some((x) => ls.has(x)));
  while (offen.length) {
    const d = offen.pop()!;
    if (weg.has(d)) continue;
    weg.add(d);
    for (const x of draht.get(d)!) if (draht.has(x) && !weg.has(x)) offen.push(x);
    for (const [x, z] of draht) if (!weg.has(x) && z.includes(d)) offen.push(x);
  }
  return [...weg].map((x) => String(Number(x) * 10)).sort();
}
