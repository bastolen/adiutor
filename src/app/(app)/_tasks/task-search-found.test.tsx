/**
 * @file Tests for the line that says where a search found a task: in its
 * description or in a comment, by whom, with the words found marked as text.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { TaskPerson, TaskSearchFound as Found } from '@/server/tasks';

import renderInLocale from '../../../../tests/i18n/render';
import TaskSearchFound from './task-search-found';

/** Someone at the company who commented. */
const ANN: TaskPerson = {
  userId: null,
  name: 'Ann Client',
  staff: false,
  isViewer: false,
  picture: null,
};

/** An excerpt with one word found. */
const EXCERPT: Found['excerpt'] = [
  { text: 'The ', match: false },
  { text: 'banner', match: true },
  { text: ' is too wide.', match: false },
];

describe('TaskSearchFound', () => {
  it.each([
    [
      'the description',
      { place: 'description', author: null },
      'In the description: The banner is too wide.',
    ],
    [
      'a comment',
      { place: 'comment', author: ANN },
      'In a comment by Ann Client: The banner is too wide.',
    ],
    [
      'the reader’s comment',
      { place: 'comment', author: { ...ANN, isViewer: true } },
      'In your comment: The banner is too wide.',
    ],
    [
      'a comment by someone whose account is gone',
      { place: 'comment', author: { ...ANN, name: null } },
      'In a comment: The banner is too wide.',
    ],
  ] as const)('says it was found in %s', (_name, where, sentence) => {
    const { container } = render(<TaskSearchFound found={{ ...where, excerpt: EXCERPT }} />);

    expect(container).toHaveTextContent(sentence);
  });

  it('marks the words found, as text', () => {
    const { container } = render(
      <TaskSearchFound
        found={{
          place: 'description',
          author: null,
          excerpt: [{ text: '<b>banner</b>', match: true }],
        }}
      />,
    );

    const marks = container.querySelectorAll('mark');
    expect([...marks].map((mark) => mark.textContent)).toEqual(['<b>banner</b>']);
    expect(container.querySelector('b')).toBeNull();
  });

  it.each([
    ['nl-NL', 'In een opmerking van Ann Client:'],
    ['es-ES', 'En un comentario de Ann Client:'],
  ] as const)('speaks %s', (locale, start) => {
    renderInLocale(
      locale,
      <TaskSearchFound found={{ place: 'comment', author: ANN, excerpt: EXCERPT }} />,
    );

    expect(screen.getByText(start, { exact: false })).toBeInTheDocument();
  });
});
