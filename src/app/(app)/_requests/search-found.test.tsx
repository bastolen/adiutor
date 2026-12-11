/**
 * @file Tests for the line that says where a search found a request.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { RequestPerson, SearchFound as Found } from '@/server/requests';

import SearchFound from './search-found';

/** The names of the two sides. */
const NAMES = { company: 'Adiutor Tests Alpha', staff: 'Adiutor Tests' };

/** Someone at the company who replied. */
const ANN: RequestPerson = {
  userId: null,
  name: 'Ann Client',
  side: 'company',
  isViewer: false,
  picture: null,
};

/** An excerpt with one word found. */
const EXCERPT: Found['excerpt'] = [
  { text: 'The ', match: false },
  { text: 'drawer', match: true },
  { text: ' jams.', match: false },
];

describe('SearchFound', () => {
  it.each([
    [
      'the description',
      { place: 'description', author: null },
      'In the description: The drawer jams.',
    ],
    ['a reply', { place: 'comment', author: ANN }, 'In a reply by Ann Client: The drawer jams.'],
    [
      'an internal note',
      { place: 'note', author: { ...ANN, side: 'staff', name: 'Sam Staff' } },
      'In an internal note by Sam Staff: The drawer jams.',
    ],
    [
      'the reader’s reply',
      { place: 'comment', author: { ...ANN, isViewer: true } },
      'In your reply: The drawer jams.',
    ],
    [
      'a reply by a staff member whose account is gone',
      { place: 'comment', author: { ...ANN, side: 'staff', name: null } },
      'In a reply by Adiutor Tests: The drawer jams.',
    ],
    [
      'a reply on an internal request by someone whose account is gone',
      { place: 'comment', author: { ...ANN, name: null } },
      'In a reply: The drawer jams.',
    ],
  ] as const)('says it was found in %s', (_name, where, sentence) => {
    const { container } = render(
      <SearchFound
        found={{ ...where, excerpt: EXCERPT }}
        names={{ ...NAMES, company: where.author?.name === null ? '' : NAMES.company }}
      />,
    );
    expect(container).toHaveTextContent(sentence);
  });

  it('marks the words found, as text', () => {
    const { container } = render(
      <SearchFound
        found={{
          place: 'description',
          author: null,
          excerpt: [{ text: '<b>drawer</b>', match: true }],
        }}
        names={NAMES}
      />,
    );
    const marks = container.querySelectorAll('mark');
    expect([...marks].map((mark) => mark.textContent)).toEqual(['<b>drawer</b>']);
    expect(container.querySelector('b')).toBeNull();
  });
});
