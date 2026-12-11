/**
 * @file Tests for the marker line of an email that can be answered by
 * replying.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import { replyMarkerLine } from './marker';

describe('replyMarkerLine', () => {
  it('puts the same ends around the sentence in every language', () => {
    expect(replyMarkerLine('Reply above this line to answer')).toBe(
      '##- Reply above this line to answer -##',
    );
    expect(replyMarkerLine('Antwoord boven deze regel om te reageren')).toBe(
      '##- Antwoord boven deze regel om te reageren -##',
    );
  });
});
