import { CATALOG_FILE } from '../../core/tonuino/sd';

/**
 * Whether the card behind a folder handle is still the one it was (Prüfung
 * 22.12.2026, X2) and whether this tab may change it now (X3).
 *
 * A handle stands for a place, not for a card: another card in the same
 * reader answers to it too. The app looks every two seconds, but not while
 * the lid is shut or the browser slows down a tab in the background. So the
 * gate looks at the list of the box (tonuino-studio.json) itself before the
 * first step after a pause: only its size and time as long as they are the
 * same, else its id. A card without one is known by its folders and the first
 * file in each (`marks`); one that is as it was is enough. Within a job every
 * file goes on without another look.
 */

/** No card is changed in less: after a longer pause the gate looks again. */
const PAUSE_MS = 1000;
/** A tab lets go of the card this long after its last step. */
const IDLE_MS = 500;
/** How long a step waits for the other tab to finish a short one. */
const WAIT_MS = 4000;

export const OTHER_CARD = 'Jetzt steckt eine andere SD-Karte.';
/** Its name is the one isCardGone (app/cardkey.ts) goes by. */
const otherCard = () => Object.assign(new Error(OTHER_CARD), { name: 'OtherCardError' });
export const OTHER_TAB = 'Ein anderer Tab schreibt gerade auf die SD-Karte.';

/** Only one tab at a time changes the card in one place. Shared by all gates of that place in this tab. */
export class CardLock {
  /** A job of the app runs on the card: held between its steps, too (WebVolumes.holdWhile). */
  busy: () => boolean = () => false;
  private release: (() => void) | null = null;
  private asking: Promise<void> | null = null;
  private steps = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly name: string,
    private readonly locks: Pick<LockManager, 'request'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.locks,
  ) {}

  /** Runs one step; throws when another tab has the card for longer than a moment. */
  async during<T>(step: () => Promise<T>): Promise<T> {
    this.steps++;
    try {
      await this.take();
      return await step();
    } finally {
      this.steps--;
      this.letGoSoon();
    }
  }

  async take(): Promise<void> {
    if (this.release || !this.locks) return;
    await (this.asking ??= this.ask().finally(() => (this.asking = null)));
    this.letGoSoon();
  }

  private ask(): Promise<void> {
    return new Promise((got, failed) => {
      const late = new AbortController();
      const t = setTimeout(() => late.abort(), WAIT_MS);
      this.locks!.request(`tonuino-karte:${this.name}`, { mode: 'exclusive', signal: late.signal }, () => {
        clearTimeout(t);
        got();
        return new Promise<void>((r) => (this.release = r));
      }).catch((e: unknown) => {
        clearTimeout(t);
        // Asked for in vain is the only thing that says so; without locks in this window everything goes on without them.
        if (late.signal.aborted) failed(new Error(OTHER_TAB));
        else got();
        void e;
      });
    });
  }

  private letGoSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.steps || this.busy()) return this.letGoSoon();
      this.release?.();
      this.release = null;
    }, IDLE_MS);
  }
}

/**
 * What tells one card from another: its list, or without one the folders of the box on it and the first file in each
 * („001.mp3/4711“, empty for none). A folder the app wrote in has no mark until the next look.
 */
type Stand = { size: number; modified: number; text: string } | { folders: string; marks: Map<string, string> };

function idOf(text: string): string | undefined {
  try {
    const raw = JSON.parse(text) as { id?: unknown } | null;
    return typeof raw?.id === 'string' && raw.id ? raw.id : undefined;
  } catch {
    return undefined;
  }
}

export type Look = 'same' | 'changed' | 'other';

export class CardGate {
  private seen: Stand | undefined;
  private last = -Infinity;
  private open = 0;
  private dead = false;
  private looking: Promise<Look> | null = null;
  /** Counts the app's own steps in the folders: a mark read meanwhile says nothing. */
  private writes = 0;

  constructor(
    private readonly root: FileSystemDirectoryHandle,
    readonly lock: CardLock,
    /** `gone`: another card is there, said once, before the step fails. `changed`: the same card, but another tab or program wrote its list. */
    private readonly say: { gone: () => void; changed?: () => void },
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** For the next job in the same place: the card that is there now counts. */
  anew(): CardGate {
    return new CardGate(this.root, this.lock, this.say, this.now);
  }

  /** Something goes on on the card right now: nothing to look at. */
  get inUse(): boolean {
    return this.open > 0 || this.now() - this.last < PAUSE_MS;
  }

  /** A step on the card. `change` waits for the lock; `own`: the entries of the root it touches; `inside`: the folders it changes something in. */
  async step<T>(change: boolean, own: readonly string[], work: () => Promise<T>, inside: readonly string[] = []): Promise<T> {
    if (!change) return this.pass(own, inside, work);
    return this.lock.during(() => this.pass(own, inside, work));
  }

  private async pass<T>(own: readonly string[], inside: readonly string[], work: () => Promise<T>): Promise<T> {
    if (this.dead) throw otherCard();
    // The first list of a card without one: looked at without a pause too, else it lands on a card put in just now.
    const first = !this.open && !!this.seen && 'marks' in this.seen && own.some((n) => n.toLowerCase() === CATALOG_FILE);
    if (first || !this.inUse) await this.check();
    this.open++;
    this.forget([...own, ...inside]);
    try {
      const r = await work();
      // The app's own change of what the gate goes by.
      if (own.some((n) => n.toLowerCase() === CATALOG_FILE) || (this.seen && 'folders' in this.seen && own.some((n) => FOLDER.test(n)))) this.seen = await this.stand(this.seen && 'marks' in this.seen ? this.seen : undefined);
      this.last = this.now();
      return r;
    } catch (e) {
      // Perhaps the card went: the next step looks.
      this.last = -Infinity;
      throw e;
    } finally {
      this.open--;
    }
  }

  /** The bytes of a long file keep coming: no pause. */
  alive(): void {
    this.last = this.now();
  }

  /** The app changes these folders itself: what was in them says nothing about the card any more. */
  private forget(folders: readonly string[]): void {
    if (!folders.length || !this.seen || 'text' in this.seen) return;
    this.writes++;
    for (const n of folders) this.seen.marks.delete(n.toLowerCase());
  }

  /** Steps that begin together look once: else the first one's new folder would be another card to the second. */
  private async check(): Promise<void> {
    if ((await (this.looking ??= this.look().finally(() => (this.looking = null)))) === 'other') throw otherCard();
    this.last = this.now();
  }

  /** Looks at the card. `idle`: only while nothing goes on; a step that began meanwhile looked itself. */
  async look(idle = false): Promise<Look> {
    const before = this.seen;
    const now = await this.stand(before);
    let same = !before || now === before;
    if (before && 'text' in before && 'text' in now) same ||= now.text === before.text;
    else if (before && 'folders' in before && 'folders' in now) same = now.folders === before.folders && (await this.sameFiles(before.marks));
    if (this.dead) return 'other';
    // The app itself changed something meanwhile: this look says nothing.
    if (this.seen !== before || (idle && this.open)) return 'same';
    this.seen = now;
    if (same) {
      if ('marks' in now) await this.learn(now);
      return 'same';
    }
    if (before && 'text' in before && 'text' in now) {
      const id = idOf(now.text);
      if (id !== undefined && id === idOf(before.text)) {
        this.say.changed?.();
        return 'changed';
      }
    }
    this.dead = true;
    this.say.gone();
    return 'other';
  }

  private async stand(known?: Stand): Promise<Stand> {
    try {
      const f = await (await this.root.getFileHandle(CATALOG_FILE)).getFile();
      if (known && 'text' in known && known.size === f.size && known.modified === f.lastModified) return known;
      return { size: f.size, modified: f.lastModified, text: await f.text() };
    } catch (e) {
      if (!(e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError'))) throw e;
    }
    return { folders: await this.folders(), marks: known && 'marks' in known ? known.marks : new Map<string, string>() };
  }

  private async folders(): Promise<string> {
    const folders: string[] = [];
    // Throws when the card is out.
    for await (const name of this.root.keys()) if (FOLDER.test(name)) folders.push(name.toLowerCase());
    return folders.sort().join(' ');
  }

  /**
   * One folder as it was says enough, so a look costs no more with 99 of them; another program may have changed some.
   * Nothing to go by (all empty, or the app wrote in them): the names of the folders have to do.
   */
  private async sameFiles(marks: ReadonlyMap<string, string>): Promise<boolean> {
    let other = false;
    for (const [folder, was] of [...marks]) {
      if (!was) continue;
      if ((await this.mark(folder)) === was) return true;
      // Not when the app itself wrote in it meanwhile.
      if (marks.has(folder)) other = true;
    }
    // A card pulled meanwhile is no other one: throws then.
    if (other) await this.folders();
    return !other;
  }

  /** Reads the marks still missing: all when the card is new here, later only where the app wrote. mp3 and advert say nothing, they are the same on many cards. */
  private async learn({ folders, marks }: { folders: string; marks: Map<string, string> }): Promise<void> {
    const writes = this.writes;
    const fresh = await Promise.all(folders.split(' ').filter((n) => /^\d\d$/.test(n) && !marks.has(n)).map(async (n) => [n, await this.mark(n)] as const));
    if (writes === this.writes) for (const [n, m] of fresh) marks.set(n, m);
  }

  private async mark(folder: string): Promise<string> {
    try {
      const dir = await this.root.getDirectoryHandle(folder);
      let first = '';
      for await (const name of dir.keys()) if (!name.startsWith('.') && (!first || name < first)) first = name;
      return first && `${first}/${(await (await dir.getFileHandle(first)).getFile()).size}`;
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return '';
      throw e;
    }
  }
}

const FOLDER = /^(\d\d|mp3|advert)$/i;
