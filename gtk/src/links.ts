// Eine Adresse im Browser öffnen. Geht das nicht (kein Browser eingerichtet), steht es unten im Fenster.
import { plat } from '../../src/app/state';
import { fehlerMeldung } from '../../src/core/fehlertext';
import type { Fenster } from './main';

export function linkOeffnen(f: Pick<Fenster, 'meldung'> | null, url: string) {
  void plat().openExternal(url).catch((e) => { logError(e); f?.meldung(`Link ließ sich nicht öffnen: ${fehlerMeldung(e)}`, { fehler: true }); });
}
