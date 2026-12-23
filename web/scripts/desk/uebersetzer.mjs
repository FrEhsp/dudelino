// Lässt die Klick-Tests der Web-Version (scripts/bs/klick-*.mjs) an den Windows- und Mac-Fassungen laufen: übersetzt beim
// Laden die Selektoren der Reiterleiste in die Seitenleiste und stellt ein Hauptmenü bereit, dessen Einträge auf die
// Punkte der Seitenleiste drücken oder zeigen, was dort nicht steht (das Menü gibt es am Desktop nicht).
//   BENCH_CARD=mia DIST=/tmp/dw DESK=win node --import ./scripts/desk/uebersetzer.mjs scripts/bs/klick-start.mjs
import { registerHooks } from 'node:module';

const win = process.env.DESK === 'win';
const LEISTE = win ? '.leiste' : 'nav.view-switcher';
const MENUE = `(() => {
  const leisten = '.leiste button, .mac-seitenleiste button';
  const punkt = (t) => [...document.querySelectorAll(leisten)].find((b) => (b.getAttribute('aria-label') || b.textContent).trim() === t);
  const eintraege = ['Karte einrichten', 'Einstellungen', 'Tastenkürzel', 'Hilfe', 'Über Dudelino'];
  const weg = () => document.querySelector('#probe-menue')?.remove();
  const auf = () => {
    if (document.querySelector('#probe-menue')) return weg();
    const u = document.createElement('ul');
    u.id = 'probe-menue'; u.className = 'dropdown-menu show'; u.setAttribute('role', 'menu'); u.style.cssText = 'position:fixed;top:30px;right:0;z-index:99999;background:#fff';
    for (const t of eintraege) {
      const b = document.createElement('button');
      b.className = 'dropdown-item'; b.setAttribute('role', 'menuitem'); b.textContent = t;
      // Was kein Punkt der Leiste ist, über seinen Foto-Modus.
      b.onclick = () => { weg(); const l = punkt(t); if (l) l.click(); else window.__bsFoto.zeige({ 'Karte einrichten': 'karte', Tastenkürzel: 'kuerzel', 'Über Dudelino': 'ueber' }[t], ''); };
      u.append(b);
    }
    document.body.append(u);
  };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') weg(); }, true);
  addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button');
    b.setAttribute('aria-label', 'Hauptmenü'); b.tabIndex = -1; b.style.cssText = 'position:fixed;top:0;right:0;width:12px;height:12px;z-index:99999;opacity:.01;padding:0;border:0';
    b.onclick = auf; document.body.append(b);
  });
})();`;

registerHooks({ load(url, ctx, next) {
  const r = next(url, ctx);
  if (!/scripts\/bs\/[^/]*\.mjs$/.test(url)) return r;
  let s = r.source.toString()
    .replace(/nav\.view-switcher, nav\.view-switcher-bar/g, '@@').replace(/(nav)?\.view-switcher-bar/g, '@@').replace(/(nav)?\.view-switcher(?![-\w])/g, '@@');
  if (win) s = s.replace(/@@ \.active/g, '@@ [aria-current="page"]').replace(/@@ (\.btn|button)/g, '@@ .leiste-punkt')
    .replace(/'nav button/g, "'[role=tab]").replace(/getByRole\('button', \{ name: (?:\/Eigenes Bild\/|'Eigenes Bild') \}\)/g, "locator('button', { hasText: 'Eigenes Bild' })");
  // Am Desktop: Start ohne Satz über Dudelino, „Karte einrichten …“ zuerst im Menü der Box; in der Windows-Leiste kein Logo.
  s = s.replace(' && /Dudelino bringt/.test(t)', '').replace("'Box umbenennen …|Neu einlesen", "'Karte einrichten …|Box umbenennen …|Neu einlesen")
    .replace("n.join() === '15,15,15,15'", 'n.every((x) => x === 15)');
  // „Schließen“ statt des X steht am Windows im Fuß des Dialogs.
  if (win) s = s.replace("kopf.getByRole('button', { name: 'Schließen' })", "p.locator('.modal.d-block').first().getByRole('button', { name: 'Schließen' })");
  if (win) s = s.replace(/^.*(?:\.fuer-tonuino|\.dudelo-coverlogo image).*$/gm, '');
  // Im Ordnermenü steht am Desktop „Umbenennen“ wie im Explorer und im Finder.
  s = s.replace(/'Name ändern'/g, "'Umbenennen'").replace(/Name ändern(?=[,|])/g, 'Umbenennen');
  // „Karte einrichten“ schließt am Desktop mit „Schließen“ statt „Fertig“.
  s = s.replace(/knopf\(dlg\(p\), 'Fertig'\)(?!\.last)/g, "knopf(dlg(p), 'Schließen')");
  // Fluent blendet ein Menü ein; wer erst auf Ruhe wartet, kommt nach dem Kartenwechsel zu spät (das Menü geht dann zu, das soll es).
  if (win) s = s.replace("getByRole('menuitem', { name }).click()", "getByRole('menuitem', { name }).click({ force: true })");
  s = s.replace(/@@/g, LEISTE).replace(/addInitScript\(PROBE\)/g, `addInitScript(PROBE + ${JSON.stringify(';\n' + MENUE)})`);
  return { ...r, source: s };
} });
