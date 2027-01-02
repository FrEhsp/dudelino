// Die Hilfe wie hilfe.ts der Linux-App: dieselben Texte (features/help/topics.ts), Suche,
// Themen, Seiten mit aufklappbaren Teilen, Wörterbuch. Gezeichnete Bilder und Fotos der alten Oberfläche fallen weg.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { platform } from '../../../src/app/state';
import { parseHash } from '../../../src/app/router';
import { APP_VERSION, runsAs } from '../../../src/app/version';
import { BUILTIN_TEMPLATES } from '../../../src/core/stickers/templates';
import { MODES, modifiersFor } from '../../../src/core/tonuino/modes';
import { FORUM_URL } from '../../../src/features/help/ExternalLink';
import { forumLink } from '../../../src/features/help/forum';
import { GLOSSARY, glossaryEntry } from '../../../src/features/help/glossary';
import { FONT_NOTICES, PACKAGE_NOTICES } from '../../../src/features/help/notices';
import { resultStatus, searchHelp, type HelpResults } from '../../../src/features/help/search';
import { deskUse } from '../../../src/features/help/desktopHelp';
import { HELP_TOPICS, helpHref, isExternal, parseInline, plainText, resolveHelp, sectionParts, termText, type HelpBlock, type HelpPart, type HelpSection, type HelpTopic } from '../../../src/features/help/topics';
import { dialog, nachladen, pop, popZu, push, seiten, tab, zeigeEinstellungen, istWerkzeug, zeigeFach, zeigeKarteEinrichten, zeigeWerkzeug, linkOeffnen } from './fenster';
import { fotoModus } from './foto';
import { Befehl, Callout, Dialog, Group, Icon, Knopf, Page, Row } from './ui';
import './entdecken.css';
import { hinzufuegen } from './kartenteil';

// Karte einrichten, Einstellungen und Über laden erst bei Bedarf (fenster.tsx), nicht mit der Hilfe.
const ueber = () => void nachladen(() => import('./ueber')).then((m) => m?.ueber());

const OFT = ['geschenkt', 'box-bleibt-stumm', 'aussetzer', 'box-geht-aus', 'karte-geht-nicht', 'album-hinzufuegen'];
const FRAGEN: [string, string][] = [
  ['Box reagiert nicht auf eine Karte', 'karte-geht-nicht'], ['Box spielt nur den ersten Titel', 'box-spielt-nicht-richtig'], ['Box spielt das Falsche', 'falsche-titel'],
  ['Box ist zu laut oder zu leise', 'box-einstellen'], ['Einzelne Titel sind zu laut oder zu leise', 'lautstaerke'], ['Eine Karte ist kaputt oder weg', 'karte-weg'], ['Box sagt nichts', 'box-bleibt-stumm'],
  ['Box leiert, stockt oder hängt', 'aussetzer'], ['Sticker sitzen schief', 'verrutscht'],
];
const ohneDoppel = (t: string) => String(t).replace(/^(.+) \(\1\)$/, '$1');

/** Ein Link der Hilfe in der App (#/werkstatt/logbuch usw.) auf die Seiten der Web-Version. */
export function hilfeLink(href: string, hier?: string) {
  if (isExternal(href)) { linkOeffnen(href); return; }
  if (href.startsWith('glossar:')) { wort(href.slice(8), hier); return; }
  const r = parseHash(href);
  switch (r.page) {
    case 'help': hilfeSeite(r.topic); return;
    case 'workshop':
      // Die Werkzeuge über ihren Namen (fenster.tsx): sie laden erst beim Öffnen, nicht mit der Hilfe.
      if (istWerkzeug(r.tool)) zeigeWerkzeug(r.tool);
      else { popZu(); tab.value = 'werkstatt'; }
      return;
    case 'add': case 'musik': hinzufuegen(r.page === 'add' ? r.folder : undefined); return;
    case 'sources': popZu(); tab.value = 'entdecken'; return;
    case 'cards': case 'karte': zeigeKarteEinrichten(r.page === 'karte' ? r.folder : undefined); return;
    case 'sticker': popZu(); tab.value = 'sticker'; return;
    case 'settings': zeigeEinstellungen(); return;
    case 'folder': popZu(); tab.value = 'box'; zeigeFach(r.folder); return;
    default: popZu(); tab.value = 'box';
  }
}

/** Ein Wort des Wörterbuchs, kurz erklärt (Adw.AlertDialog wie in der Linux-App). */
function wort(id: string, hier?: string) {
  const e = GLOSSARY.find((x) => x.id === id) ?? glossaryEntry(id);
  if (!e) return;
  void dialog<'woerterbuch'>((zu) => (
    <Dialog titel={ohneDoppel(e.term)} zu={() => zu()} groesse="sm"
      footer={<><Knopf onClick={() => zu('woerterbuch')}>Wörterbuch</Knopf><Knopf art="suggested" onClick={() => zu()}>OK</Knopf></>}>
      <p class="mb-0">{plainText(termText(e, hier))}</p>
    </Dialog>
  )).then((r) => { if (r === 'woerterbuch') hilfeSeite('woerterbuch'); });
}

/** Text mit **fett**, [Links](…) und [[Wörtern]]. */
function Text({ t, hier, woerter = true }: { t: string; hier?: string; woerter?: boolean }) {
  return (
    <>
      {parseInline(t).map((p, i) => {
        if (p.kind === 'text') return p.text;
        if (p.kind === 'nowrap') return <span key={i} class="text-nowrap">{p.text}</span>;
        if (p.kind === 'strong') return <strong key={i}>{p.inner ? <Text t={p.inner} hier={hier} woerter={woerter} /> : p.text}</strong>;
        if (p.kind === 'term') return woerter ? <button key={i} type="button" class="hilfe-wort" onClick={() => wort(p.entry.id, hier)}>{p.text}</button> : p.text;
        const href = p.href;
        return <a key={i} href={isExternal(href) ? href : '#'} target={isExternal(href) ? '_blank' : undefined} rel="noreferrer" onClick={(e) => { e.preventDefault(); hilfeLink(href, hier); }}>{p.text}</a>;
      })}
    </>
  );
}

/** Eine Liste „Name – Zeile“. */
function Defs({ e }: { e: [string, string, string?][] }) {
  return <div class="list-group boxed">{e.map(([t, u, x], i) => <Row key={i} title={t} subtitle={u || undefined} suffix={x ? <span class="caption dim-label text-nowrap">{x}</span> : undefined} />)}</div>;
}

function Block({ b, hier }: { b: HelpBlock; hier?: string }) {
  switch (b.kind) {
    case 'p': return <p class="mb-0"><Text t={b.text} hier={hier} /></p>;
    case 'h3': return <h3 class="heading mt-2 mb-0">{plainText(b.text)}</h3>;
    case 'steps': return <ol class="hilfe-schritte mb-0">{b.items.map((it, i) => <li key={i}><span class="heading text-accent numeric">{i + 1}.</span><span><Text t={it} hier={hier} /></span></li>)}</ol>;
    case 'list': case 'checks': return (
      <ul class={`hilfe-liste mb-0${b.kind === 'checks' ? ' checks' : ''}`}>
        {b.items.map((it, i) => <li key={i}><Icon name={b.kind === 'checks' ? 'check-lg' : 'dot'} class={b.kind === 'checks' ? 'text-accent' : 'dim-label'} /><span><Text t={it} hier={hier} /></span></li>)}
      </ul>
    );
    case 'note': return <div class="hilfe-notiz"><Callout tone={b.tone === 'warning' ? 'warning' : 'info'}><Text t={b.text} hier={hier} /></Callout></div>;
    case 'command': return <div class="d-flex flex-column gap-2"><span><Text t={b.text} hier={hier} /></span><Befehl cmd={b.command} /></div>;
    case 'links': return (
      <div class="d-flex flex-wrap gap-2">
        {b.links.map((l) => <Knopf key={l.href} pill class="text-wrap" onClick={() => hilfeLink(l.href, hier)}>{l.label} <Icon name={isExternal(l.href) ? 'box-arrow-up-right' : 'chevron-right'} /></Knopf>)}
      </div>
    );
    case 'modes': {
      const zeile = (m: (typeof MODES)[number]): [string, string, string] => [m.name, `${m.tagline} ${m.goodFor ?? ''}`.trim(), m.profiles.includes('classic21') ? '' : m.since ? `ab TNG ${m.since}` : 'nur TNG'];
      return <div class="d-flex flex-column gap-2"><Defs e={MODES.filter((m) => !m.advanced).map(zeile)} /><h3 class="heading mt-2 mb-0">Spiele und Spezialmodi</h3><Defs e={MODES.filter((m) => m.advanced).map(zeile)} /></div>;
    }
    case 'modifiers': {
      const tng = modifiersFor('tng');
      const nur21 = modifiersFor('classic21').filter((m) => !tng.some((t) => t.name === m.name));
      return <Defs e={[...tng.map((m): [string, string, string] => [m.name, m.tagline, m.profiles.includes('classic21') ? '' : m.since ? `ab TNG ${m.since}` : 'nur TNG']), ...nur21.map((m): [string, string, string] => [m.name, m.tagline, 'nur 2.1'])]} />;
    }
    case 'papers': return <Defs e={BUILTIN_TEMPLATES.map((t): [string, string] => [t.name, t.description + (t.verified ? '' : ' Maße noch nicht an einem echten Blatt geprüft.')])} />;
    case 'glossary': return <Defs e={GLOSSARY.map((e): [string, string] => [ohneDoppel(e.term), plainText(e.text) + (e.aka?.length ? ` Auch: ${e.aka.filter((a) => plainText(a) !== e.term).join(', ')}.` : '')])} />;
    case 'version': return <p class="heading mb-0">Dudelino {APP_VERSION} · {runsAs(platform.value)}</p>;
    case 'notices': return (
      <div class="d-flex flex-column gap-2">
        <h3 class="heading mb-0">Programmteile</h3>
        <Defs e={PACKAGE_NOTICES.filter((p) => p.kind === 'code' && !p.unused).map((p): [string, string] => [`${p.name} ${p.version}`, `${__DESK__ ? deskUse(p.use) : p.use}\n${p.copyright} · Lizenz: ${p.license}`])} />
        <h3 class="heading mt-2 mb-0">Schriften</h3>
        <Defs e={FONT_NOTICES.map((x): [string, string] => [x.family, `${x.use}\n${x.copyright} · Lizenz: ${x.license}`])} />
        <Defs e={[['Bootstrap 5.3, Bootstrap Icons', `${__DESK__ ? 'Grundlage der Oberfläche.' : 'Die Oberfläche dieser Web-Version.'} Lizenz: MIT`]]} />
        <div><Knopf pill onClick={ueber}>Alle Lizenztexte <Icon name="chevron-right" /></Knopf></div>
      </div>
    );
    default: return null;
  }
}

function Bloecke({ bloecke, hier }: { bloecke: HelpBlock[]; hier?: string }) {
  return <>{bloecke.map((b, i) => <Block key={i} b={b} hier={hier} />)}</>;
}

/** Ein aufklappbarer Teil einer Seite (Gtk.Expander). */
function Teil({ p, offen: start, hier }: { p: HelpPart; offen: boolean; hier: string }) {
  const [offen, setOffen] = useState(start);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (start) setTimeout(() => ref.current?.scrollIntoView({ block: 'start' }), 250); }, []);
  return (
    <div class="list-group boxed" ref={ref}>
      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <span class="row-text"><span class="row-title heading">{p.title}</span></span>
        <span class="row-suffix"><Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {offen ? <div class="list-group-item hilfe-teil"><Bloecke bloecke={p.blocks} hier={hier} /></div> : null}
    </div>
  );
}

function SeiteInhalt({ topic, section, part }: { topic: HelpTopic; section: HelpSection; part?: HelpPart }) {
  const { main, parts } = sectionParts(section);
  const forum = section.forum !== undefined ? forumLink(section.forum) : undefined;
  const i = topic.sections.indexOf(section);
  const vor = topic.sections[i - 1], nach = topic.sections[i + 1];
  const gehe = (s: HelpSection) => { pop(); seite(topic, s); };
  return (
    <Page titel={topic.title}>
      <article class="hilfe-seite">
        <h1 class="title-1 mb-0">{section.title}</h1>
        {section.summary ? <p class="title-4 fw-normal mb-0"><Text t={section.summary} hier={section.id} /></p> : null}
        <Bloecke bloecke={main} hier={section.id} />
        {parts.map((p, k) => <Teil key={p.id ?? k} p={p} offen={!!p.id && p.id === part?.id} hier={section.id} />)}
        {forum ? <p class="caption mb-0"><Text t={`Im Forum nachlesen: [„${forum.title}“](${forum.url})`} hier={section.id} /></p> : null}
        <nav class="hilfe-weiter" aria-label="Weitere Seiten des Themas">
          {vor ? <button type="button" class="btn btn-flat text-start" onClick={() => gehe(vor)}><span class="caption dim-label d-block"><Icon name="chevron-left" /> Vorherige Seite</span><span class="heading">{vor.title}</span></button> : <span />}
          {nach ? <button type="button" class="btn btn-flat text-end" onClick={() => gehe(nach)}><span class="caption dim-label d-block">Nächste Seite <Icon name="chevron-right" /></span><span class="heading">{nach.title}</span></button> : <span />}
        </nav>
      </article>
    </Page>
  );
}

// Jede Seite der Hilfe mit ihrer Adresse (#/hilfe/<id>): Neu laden öffnet sie wieder, nicht die Übersicht.
function seite(topic: HelpTopic, section: HelpSection, part?: HelpPart) {
  push(topic.title, () => <SeiteInhalt key={section.id} topic={topic} section={section} part={part} />, undefined, { adresse: helpHref(part?.id ?? section.id) });
}

function ThemaSeite({ topic }: { topic: HelpTopic }) {
  return (
    <Page titel={topic.title}>
      <Group desc={topic.summary}>
        {topic.sections.map((s) => <Row key={s.id} title={s.title} subtitle={s.summary} chevron onClick={() => seite(topic, s)} />)}
      </Group>
      {topic.footnote ? <p class="caption dim-label"><Text t={topic.footnote} /></p> : null}
    </Page>
  );
}

function thema(topic: HelpTopic) {
  push(topic.title, () => <ThemaSeite topic={topic} />, undefined, { adresse: helpHref(topic.id) });
}

function Liste({ titel, children }: { titel?: string; children: ComponentChildren }) {
  return <Group title={titel}>{children}</Group>;
}

function StartSeite({ fehlt }: { fehlt?: string }) {
  const [q, setQ] = useState('');
  const r: HelpResults = searchHelp(q);
  const sucht = r.terms.length > 0;
  return (
    <Page titel="Hilfe" zweispaltig>
      {fehlt ? <Callout tone="warning">Hilfeseite „{fehlt}“ nicht gefunden.</Callout> : null}
      <div class="search-entry mb-4">
        <Icon name="search" />
        <input class="form-control" type="search" value={q} placeholder="Hilfe durchsuchen" aria-label="Hilfe durchsuchen" autoFocus autocomplete="off"
          onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && r.hits[0]) hilfeSeite(r.hits[0].id); }} />
      </div>
      {sucht ? (
        <Group title={resultStatus(r)}>
          {!r.hits.length ? <Row title={`Nichts gefunden für „${q.trim()}“.`} /> : null}
          {r.hits.map((h) => {
            const wo = h.part && h.section ? `${h.topic.title} › ${h.section.title}` : h.section ? h.topic.title : 'Thema';
            const titel = h.title.map((p) => p.text).join('');
            return <Row key={h.id} title={titel} subtitle={<>{wo}<br />{h.snippet.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : p.text))}</>} chevron onClick={() => hilfeSeite(h.id)} />;
          })}
        </Group>
      ) : null}
      {!sucht || !r.hits.length ? (
        <>
          <div class="zwei-spalten">
            <div>
              <Liste titel="Probleme mit der Box">
                {FRAGEN.map(([t, ziel]) => <Row key={ziel} title={t} chevron onClick={() => hilfeSeite(ziel)} />)}
                <Row title="Etwas anderes (TonUINO-Forum)" extern onClick={() => linkOeffnen(FORUM_URL)} />
              </Liste>
              <Liste titel="Oft gesucht">
                {OFT.map((sid) => { const x = resolveHelp(sid); return x.kind === 'topic' && x.section ? <Row key={sid} title={x.section.title} chevron onClick={() => hilfeSeite(sid)} /> : null; })}
              </Liste>
            </div>
            <div>
              <Liste titel="Themen">
                {HELP_TOPICS.map((t) => <Row key={t.id} title={t.title} subtitle={t.summary} chevron onClick={() => thema(t)} />)}
                <Row title="Wörterbuch" subtitle="Fremde Wörter wie TNG, DFPlayer oder Admin-Menü" chevron onClick={() => hilfeSeite('woerterbuch')} />
              </Liste>
            </div>
          </div>
          <p class="caption dim-label">
            <Text t="Dudelino ist ein unabhängiges Projekt, nicht das offizielle TonUINO-Projekt. Mehr: [Über Dudelino](#/hilfe/ueber)." />
          </p>
        </>
      ) : null}
    </Page>
  );
}

/** Eine Seite der Hilfe aufmachen: Start, Thema oder Seite (ids wie #/hilfe/<id>). */
export function hilfeSeite(id?: string) {
  const ziel = resolveHelp(id);
  if (ziel.kind === 'topic' && ziel.section) return seite(ziel.topic, ziel.section, ziel.part);
  if (ziel.kind === 'topic') return thema(ziel.topic);
  const fehlt = ziel.kind === 'missing' ? ziel.id : undefined;
  if (!fehlt && seiten.peek().some((s) => s.tag === 'hilfe')) { popZu('hilfe'); return; }
  push('Hilfe', () => <StartSeite fehlt={fehlt} />, fehlt ? undefined : 'hilfe');
}

fotoModus('hilfe', (a) => {
  if (a.startsWith('suche=')) {
    hilfeSeite();
    setTimeout(() => {
      const f = document.querySelector<HTMLInputElement>('.nav-page input[type=search]');
      if (f) { f.value = decodeURIComponent(a.slice(6)); f.dispatchEvent(new Event('input', { bubbles: true })); }
    }, 100);
    return;
  }
  hilfeSeite(a || undefined);
});
