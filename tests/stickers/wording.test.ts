import { describe, expect, it } from 'vitest';
import { spineFor, spineFromTitle, spineName, tidyWording } from '../../src/core/stickers/wording';

describe('sticker text like a real cassette (Fable 17.11.2026)', () => {
  it('drops genre words and keeps the work', () => {
    expect(tidyWording('Momo - Das Hörspiel', 'Michael Ende')).toEqual({ title: 'Momo', artist: 'Michael Ende' });
    expect(tidyWording('Mio, mein Mio. Hörspielklassiker', 'Astrid Lindgren Deutsch')).toEqual({ title: 'Mio, mein Mio', artist: 'Astrid Lindgren' });
    expect(tidyWording('Der Regenbogenfisch - Neue Hörspielfassung', 'Detlev Jöcker').title).toBe('Der Regenbogenfisch');
  });
  it('splits the series from the episode title and takes catalogue numbers off', () => {
    expect(tidyWording('Die Häschenschule - Der grosse Eierklau', 'Die Häschenschule')).toEqual({ title: 'Der grosse Eierklau', work: 'Die Häschenschule' });
    expect(tidyWording('001/stellt die Schule auf den Kopf', 'Hexe Lilli')).toMatchObject({ title: 'Hexe Lilli stellt die Schule auf den Kopf', episode: 1 });
    expect(tidyWording('Teil 5: Blick in die Zukunft', 'Petronella Apfelmus')).toMatchObject({ title: 'Blick in die Zukunft', episode: 5 });
  });
  it('prints no label or genre as a name', () => {
    expect(tidyWording('Rotkäppchen', 'Kinder Hörspiel').artist).toBeUndefined();
    expect(tidyWording('Thomas und seine Freunde - Das Rennen', 'Mattel')).toEqual({ title: 'Das Rennen', work: 'Thomas und seine Freunde' });
  });
  it('keeps a plain title as it is', () => {
    expect(tidyWording('Die drei ??? und der Super-Papagei', 'Die drei ???')).toEqual({ title: 'Die drei ??? und der Super-Papagei', artist: 'Die drei ???' });
  });
  it('shortens a long name for the spine', () => {
    expect(spineName('Robin Hood - Schlitzohr von Sherwood')).toBe('Robin Hood');
    expect(spineName('Die kleine Schnecke Monika Häuschen')).toBe('Monika Häuschen');
    expect(spineName('Angela Sommer-Bodenburg')).toBe('Sommer-Bodenburg');
    expect(spineName('Benjamin Blümchen')).toBe('Benjamin Blümchen');
  });
});

describe('round 17.11. evening', () => {
  it('keeps the first of a list of episodes', () => {
    expect(tidyWording('Teil 5: Was ist nur mit Dornwald los?, Blick in die Zukunft, Hilda in der Falle', 'Petronella Apfelmus').title).toBe('Was ist nur mit Dornwald los?');
  });
  it('names the figure on the spine of a long title without artist', () => {
    expect(spineFromTitle('De Gruffalo in streektalen')).toBe('Gruffalo');
    expect(spineFromTitle('Momo')).toBeUndefined();
    expect(spineFromTitle('Schlaf gut! Die kleine Raupe Nimmersatt und weitere Geschichten')).toBe('Nimmersatt');
  });
});

describe('spine as on a real tape', () => {
  it('names the work or figure, not the author', () => {
    expect(spineFor(tidyWording('Urmel aus dem Eis', 'Max Kruse'), false, 'Max Kruse')).toBe('Urmel aus dem Eis');
    expect(spineFor(tidyWording('Die Muskeltiere', 'Christoph Zirngibl'))).toBe('Die Muskeltiere');
    expect(spineFor(tidyWording('Monikas Gartenparty', 'Detlev Jöcker'), true)).toBe('Detlev Jöcker');
    expect(spineFor(tidyWording('Thomas und seine Freunde - Das Rennen nach Schloss Callan', 'Mattel'))).toBe('Thomas');
    expect(tidyWording('Rotkäppchen / Der Wolf und die sieben Geisslein / Die Eule', 'Kinder Hörspiel').title).toBe('Rotkäppchen');
  });
});

describe('series or person as artist', () => {
  it('keeps a series on the spine and puts the work before an author', () => {
    expect(spineFor(tidyWording('Folge 108: 1 x anders!', 'Teufelskicker'))).toBe('Teufelskicker');
    expect(spineFor(tidyWording('Da lachen ja die Hunde', 'Mein Lotta-Leben'))).toBe('Mein Lotta-Leben');
    expect(spineFor(tidyWording('Der Regenbogenfisch', 'Detlev Jöcker'))).toBe('Der Regenbogenfisch');
    expect(spineFor(tidyWording('Kommissar Kugelblitz und die Drei-Minuten-Gangster', 'Kommissar Kugelblitz'))).toBe('Kommissar Kugelblitz');
  });
});

describe('figure world', () => {
  it('puts Janosch on the spine', () => {
    const w = tidyWording('Nach einer Figurenwelt von Janosch. Tiger und Bär, es weihnachtet sehr!', 'Florian Fickel');
    expect(w.title).toBe('Tiger und Bär, es weihnachtet sehr!');
    expect(spineFor(w)).toBe('Janosch');
  });
});

describe('numbers and known works', () => {
  it('takes a trailing number as the episode', () => {
    const w = tidyWording('Karlsson vom Dach 1', 'Astrid Lindgren');
    expect(w.title).toBe('Karlsson vom Dach');
    expect(w.episode).toBe(1);
    expect(tidyWording('Die Wilde 13', 'x').title).toBe('Die Wilde 13');
  });
  it('names a known work over a composer', () => {
    expect(spineFor(tidyWording('Die Sendung mit der Maus', 'Hans Posegga'), true, 'Die Sendung mit der Maus')).toBe('Die Sendung mit der Maus');
  });
});

describe('blind test 17.11. evening', () => {
  it('takes episode marks as numbers and series from the pieces', () => {
    expect(tidyWording('Der magische Ring - Episode 7', 'DIE PLAYMOS')).toMatchObject({ title: 'Der magische Ring', episode: 7 });
    expect(tidyWording('Hexenfest und Waldgeflüster - Petronella Apfelmus, Teil 7', 'Sabine Städing')).toMatchObject({ title: 'Hexenfest und Waldgeflüster', work: 'Petronella Apfelmus', episode: 7 });
    expect(tidyWording('Der Räuber Hotzenplotz - Hörspiele 1: Der Räuber Hotzenplotz - Das Hörspiel', 'Der Räuber Hotzenplotz').title).toBe('Der Räuber Hotzenplotz');
    expect(tidyWording('Heidi - Folge 1 & 2', 'Kinder Hörspiel')).toMatchObject({ title: 'Heidi', episode: 1 });
    expect(tidyWording('Ein Geburtstagsfest für Lieselotte und andere Geschichten - Hörbücher von Kuh Lieselotte', 'Alexander Steffensmeier')).toMatchObject({ title: 'Ein Geburtstagsfest für Lieselotte', work: 'Kuh Lieselotte' });
    const d = tidyWording('Adventskalender - Wintertraum in Gefahr', 'Die drei !!!');
    expect(d.title).toBe('Wintertraum in Gefahr');
    expect(spineFor(d)).toBe('Die drei !!!');
  });
});
