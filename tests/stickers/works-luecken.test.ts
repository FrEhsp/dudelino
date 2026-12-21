import { describe, expect, it } from 'vitest';
import { recognizeWork } from '../../src/core/stickers/works';

// Frank, 17.11.2026: "Ja mach" – series and figures missing from the list, names only.
describe('works added on 17.11.2026', () => {
  it.each([
    ['Die Fußball-Haie 3', 'die-fussball-haie'],
    ['Robbi, Tobbi und das Fliewatüüt', 'robbi-tobbi'],
    ['Ben & Holly – Folge 4', 'ben-und-holly'],
    ['Lotte und Luis', 'lotte-und-luis'],
    ['Die Wilden Küken', 'die-wilden-kueken'],
    ['Der Bär, der nicht da war', 'der-baer-der-nicht-da-war'],
    ['Die Moomins', 'die-mumins'],
  ])('knows %s', (title, id) => {
    expect(recognizeWork({ title })?.id).toBe(id);
  });

  it('leaves the band to each cover', () => {
    expect(recognizeWork({ title: 'Pippa Pepperkorn' })?.band).toBe('cover');
  });
});
