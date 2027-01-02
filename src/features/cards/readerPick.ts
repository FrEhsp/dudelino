/**
 * Which NFC reader to use when the computer names several. Some devices
 * (ACR1252U) report the slot for a small chip card inside (SAM) as a reader of
 * its own, and its name comes first or last depending on the system.
 */
const KEY = 'dudelo-nfc-leser';
const isSam = (name: string) => /\bsam\b/i.test(name);

/** The readers a card can lie on; all when every name says SAM. */
export function cardReaders(names: readonly string[]): string[] {
  const l = names.filter((x) => !isSam(x));
  return l.length ? l : [...names];
}

/** The reader chosen last when it is there, else one for contactless cards, else the first that is no chip card slot. */
export function pickReader(names: readonly string[]): string | null {
  let last: string | null = null;
  try {
    last = localStorage.getItem(KEY);
  } catch {
    /* without storage: nothing remembered */
  }
  const l = cardReaders(names);
  if (last !== null && l.includes(last)) return last;
  return l.find((x) => /picc|contactless|\bCL\b|nfc|acr122/i.test(x)) ?? l[0] ?? null;
}

export function rememberReader(name: string): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    /* applies until the page is closed */
  }
}
