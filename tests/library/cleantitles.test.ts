import { describe, expect, it } from 'vitest';
import { artistInFront, cleanTitles } from '../../src/core/library/cleantitles';

const clean = (title: string, number = 1, artist?: string) => cleanTitles([{ number, file: 'x.mp3', title }], artist)[0]?.title;

describe('Namen aufräumen', () => {
  it('takes off what downloads leave, the number and the artist in front', () => {
    expect(clean('Rolltreppenmax [LM_Ov0lXGtU]')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax (Official Video)')).toBe('Rolltreppenmax');
    expect(clean('03 - Rolltreppenmax', 3)).toBe('Rolltreppenmax');
    expect(clean('03 Rolltreppenmax', 3)).toBe('Rolltreppenmax');
    expect(clean('12 - Rolltreppenmax', 12)).toBe('Rolltreppenmax');
    expect(clean('Bummelkasten - Rolltreppenmax', 1, 'Bummelkasten')).toBe('Rolltreppenmax');
    expect(clean('Bummelkasten - 01 - Rolltreppenmax', 1, 'Bummelkasten')).toBe('Rolltreppenmax');
    expect(clean('01 Bummelkasten - Rolltreppenmax [LM_Ov0lXGtU]', 1, 'Bummelkasten')).toBe('Rolltreppenmax');
  });
  it('leaves names alone that only look like it', () => {
    for (const [t, n] of [['1. Advent', 1], ['99 Luftballons', 99], ['03 - Rolltreppenmax', 4], ['Kapitel 1', 1], ['01', 1], ['Max - Das Lied', 1], ['Lied (Deutsch)', 1], ['24 Stunden', 24]] as const) expect(clean(t, n, 'Bummelkasten'), t).toBeUndefined();
  });
  it('takes off bitrates and „Remastered“, but no part of a name', () => {
    expect(clean('Rolltreppenmax 128kbps')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax (320 kbit)')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax - 192 kbit/s')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax (Remastered 2011)')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax - 2011 Remaster')).toBe('Rolltreppenmax');
    expect(clean('Rolltreppenmax 128kbps (Remastered 2011)')).toBe('Rolltreppenmax');
    for (const t of ['Rolltreppenmax (Live)', 'Rolltreppenmax Teil 2', 'Rolltreppenmax (Teil 2)', 'Rolltreppenmax - Live', '128', 'Remastered']) expect(clean(t), t).toBeUndefined();
  });
  it('knows the artist by the name most titles begin with', () => {
    const rows = ['Rolf Zuckowski - In der Weihnachtsbäckerei', '02 - Rolf Zuckowski - Stups, der kleine Osterhase 128kbps', 'Rolf Zuckowski – Und ganz doll mich (Remastered 2011)', 'Nackidei'].map((title, i) => ({ number: i + 1, file: `00${i + 1}.mp3`, title }));
    expect(artistInFront(rows)).toBe('Rolf Zuckowski');
    expect(cleanTitles(rows).map((t) => t.title)).toEqual(['In der Weihnachtsbäckerei', 'Stups, der kleine Osterhase', 'Und ganz doll mich']);
  });
  it('leaves parts of a story and other names in front alone', () => {
    const rows = (l: string[]) => l.map((title, i) => ({ number: i + 1, file: `00${i + 1}.mp3`, title }));
    for (const l of [['Momo - Teil 1', 'Momo - Teil 2', 'Momo - Teil 3'], ['CD 1 - Anfang', 'CD 1 - Mitte', 'CD 1 - Ende'], ['Max - Lied A', 'Max - Lied B'], ['Max - Das Lied', 'Moritz - Der Streich', 'Lena - Der Ball', 'Max - Der Baum', 'Max - Der Hund', 'Ohne']]) expect(cleanTitles(rows(l)), l[0]).toEqual([]);
  });
  it('lists only the titles that change, and skips tracks without a name', () => {
    expect(cleanTitles([{ number: 1, file: '001.mp3', title: 'Gut' }, { number: 2, file: '002.mp3', title: '02 - Auch gut' }, { number: 3, file: '003.mp3', title: '03 - x', untitled: true }])).toEqual([{ number: 2, file: '002.mp3', was: '02 - Auch gut', title: 'Auch gut' }]);
  });
});
