import { describe, expect, it } from 'vitest';
import { tidyWording } from '../../src/core/stickers/wording';
import { fontFor } from '../../src/features/stickers/pipeline';
import { DEFAULT_DESIGN } from '../../src/features/stickers/design';
import { workColorsByTitle } from '../../src/core/stickers/works';

// Frank 26.11.2026: „Kannst du da nicht ne Maximalgröße machen und das relativ einheitlich handhaben“.
describe('Kassette: one type, one size', () => {
  it('drops a long „und weitere … Geschichten“ tail, but not a name with „und“', () => {
    expect(tidyWording('Spuk im Schwimmbad und weitere ganz besonders lange Geschichten für die ganze Familie').title).toBe('Spuk im Schwimmbad');
    expect(tidyWording('Hänsel und Gretel und viele weitere Märchen').title).toBe('Hänsel und Gretel');
    expect(tidyWording('Rolf und Freunde').title).toBe('Rolf und Freunde');
  });
  it('keeps the chosen type for a series with a type of its own', () => {
    const work = workColorsByTitle('Die drei ???');
    expect(fontFor({ work }, { ...DEFAULT_DESIGN, style: 'tape' })).toBe(DEFAULT_DESIGN.font);
  });
});
