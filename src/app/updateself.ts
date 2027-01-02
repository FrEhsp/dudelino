/** What went wrong while the app replaced itself, in plain words. The codes come from src-tauri/src/update.rs. */
export const fehlercode = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? 'other');

export function updateFehler(code: string): string {
  switch (code) {
    case 'update-altered':
      return 'Die geladene Datei stimmt nicht mit der veröffentlichten überein. Sie ist gelöscht, installiert wurde nichts.';
    case 'update-unsigned':
      return 'Die Unterschrift dieser Version fehlt oder stimmt nicht. Installiert wurde nichts.';
    case 'update-none':
      return 'Für diesen Computer ist gerade kein neueres Paket da.';
    case 'unreachable':
    case 'timeout':
      return 'Keine Verbindung zu GitHub. Installiert wurde nichts.';
    case 'no-space':
      return 'Auf dem Computer ist nicht genug Platz. Installiert wurde nichts.';
    case 'password':
      return 'Ohne das Passwort geht es nicht. Installiert wurde nichts.';
    case 'update-place':
      return 'macOS lässt das Programm nicht ersetzen. Die Datei von der Download-Seite geht, oder die Erlaubnis in den Systemeinstellungen unter „Datenschutz & Sicherheit“ › „App-Verwaltung“.';
    case 'update-running':
      return 'Ein anderes Update läuft noch.';
    case 'busy':
      return 'Dudelino schreibt gerade. Installiert wurde nichts.';
    default:
      return 'Das Update ging nicht. Installiert wurde nichts.';
  }
}

/** One package of a release, with what GitHub says about it. */
export interface UpdatePackage {
  version: string;
  url: string;
  size: number;
  /** SHA-256 of the file, as GitHub names it. */
  sha256: string;
}

export class UpdateError extends Error {
  constructor(readonly code: string, detail = code) {
    super(detail);
  }
}

/** The releases of the project; the files of a release lie below `/download/<tag>/`. */
export const RELEASE_FILES = 'https://github.com/FrEhsp/dudelino/releases/download/';
/** No package is near this: a wrong size in the answer must not fill the disk. */
const MAX_SIZE = 600 * 1024 * 1024;

const numbers = (v: string): number[] | null => (/^v?\d+\.\d+\.\d+$/.test(v) ? v.replace(/^v/, '').split('.').map(Number) : null);

/** The package `file` in GitHub's answer; throws unless it is newer than `current`, from our release and has a checksum. Like find_asset in update.rs. */
export function pickPackage(json: unknown, file: string, current: string, files = RELEASE_FILES): UpdatePackage {
  const r = json as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown } | null;
  const tag = typeof r?.tag_name === 'string' ? r.tag_name : '';
  const fresh = numbers(tag);
  const old = numbers(current);
  if (!fresh || !old || !Array.isArray(r?.assets)) throw new UpdateError('bad-response', `version ${tag}`);
  const diff = fresh.map((n, i) => n - old[i]).find((d) => d !== 0) ?? 0;
  if (r!.draft === true || r!.prerelease === true || diff <= 0) throw new UpdateError('update-none', `${tag} is not newer than ${current}`);
  const a = (r!.assets as Record<string, unknown>[]).find((x) => x?.name === file);
  if (!a) throw new UpdateError('update-none', `no ${file} in ${tag}`);
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest))?.[1].toLowerCase();
  if (!sha256) throw new UpdateError('update-altered', `no checksum for ${file}`);
  if (a.browser_download_url !== `${files}${tag}/${file}`) throw new UpdateError('update-altered', `unexpected address ${String(a.browser_download_url)}`);
  const size = Number(a.size);
  if (!Number.isInteger(size) || size <= 0 || size > MAX_SIZE) throw new UpdateError('update-altered', `unexpected size ${String(a.size)}`);
  return { version: tag.replace(/^v/, ''), url: a.browser_download_url as string, size, sha256 };
}

/** The signed list of the checksums of a release, and its signature. */
export const SUMS_FILE = 'Dudelino-Pruefsummen.txt';
export const SIGNATURE_FILE = `${SUMS_FILE}.sig`;

/**
 * The checksum of `file` in the signed list of `version`:
 *
 *     Dudelino 0.6.17
 *     <sha256>  Dudelino-Linux.deb
 *
 * The first line ties the list to its version, so an old list cannot be passed off as a new one. Whether the signature
 * is right is not checked here: update-einspielen (Linux) and update.rs (Windows, Mac) do that, right before installing.
 */
export function signedSum(list: string, version: string, file: string): string {
  const [head, ...lines] = list.split('\n');
  const sums = lines.map((l) => /^([0-9a-f]{64}) [ *](.+)$/.exec(l)).filter((m) => m?.[2] === file);
  if (head !== `Dudelino ${version}` || sums.length !== 1) throw new UpdateError('update-unsigned', `no checksum for ${file} ${version}`);
  return sums[0]![1];
}
