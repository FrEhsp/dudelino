// Vor dem Schnitt (Frank 14.11.2026: „aus Versehen abgeschnitten, konnte ich nicht mehr retten“), wie GTK 0.4.39:
// Das Original jedes geschnittenen Titels bleibt 30 Tage im Browser (IndexedDB). Der Dialog bietet es wieder an,
// solange die Datei auf der SD-Karte noch genau die geschnittene ist (gleiche Größe); die Meldung danach hat „Rückgängig“.
import { kv } from '../platform/web/idb';

const TAGE = 30;
const LISTE = 'vor-dem-schnitt:liste';
export interface Vorher { schl: string; ordner: string; name: string; id: string; zeit: number; vorher: number; nachher: number }

const schluessel = (ordner: string, name: string) => `${ordner}/${name}`;
async function liste(): Promise<Vorher[]> { return (await kv.get<Vorher[]>(LISTE)) ?? []; }

async function aufraeumen(l: Vorher[]): Promise<Vorher[]> {
  const grenze = Date.now() - TAGE * 86400e3;
  const alt = l.filter((e) => e.zeit < grenze);
  for (const e of alt) await kv.delete(`vor-dem-schnitt:${e.id}`).catch(() => undefined);
  return l.filter((e) => e.zeit >= grenze);
}

/** Legt das Original ab; `nachher` = Größe der geschnittenen Datei, an der man sie später wiedererkennt. */
export async function vorherAblegen(ordner: string, name: string, original: Blob, nachher: number): Promise<Vorher> {
  const schl = schluessel(ordner, name);
  let l = await aufraeumen(await liste());
  for (const e of l.filter((x) => x.schl === schl && x.nachher === nachher)) await kv.delete(`vor-dem-schnitt:${e.id}`).catch(() => undefined);
  l = l.filter((x) => !(x.schl === schl && x.nachher === nachher));
  const e: Vorher = { schl, ordner, name, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, zeit: Date.now(), vorher: original.size, nachher };
  await kv.set(`vor-dem-schnitt:${e.id}`, original);
  await kv.set(LISTE, [...l, e]);
  return e;
}

/** Das Original zu einer Datei, die gerade so groß ist wie nach dem Schnitt (das neueste zuerst). */
export async function vorherFinden(ordner: string, name: string, groesse: number): Promise<Vorher | null> {
  const schl = schluessel(ordner, name);
  return (await liste()).filter((e) => e.schl === schl && e.nachher === groesse).sort((a, b) => b.zeit - a.zeit)[0] ?? null;
}

export async function vorherLesen(e: Vorher): Promise<Blob | null> { return (await kv.get<Blob>(`vor-dem-schnitt:${e.id}`)) ?? null; }

export async function vorherWeg(e: Vorher): Promise<void> {
  await kv.delete(`vor-dem-schnitt:${e.id}`).catch(() => undefined);
  await kv.set(LISTE, (await liste()).filter((x) => x.id !== e.id));
}
