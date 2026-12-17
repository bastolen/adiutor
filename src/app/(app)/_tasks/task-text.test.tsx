/**
 * @file Tests for showing a text someone wrote on a task: formatted
 * Markdown, plain text as written, the note above copied code, the people
 * it mentions by name (with their key for a writer, linked for the staff),
 * a typed marker that names nobody, and no link to the staff's pages.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import renderInLocale from '../../../../tests/i18n/render';
import TaskText, { type TaskTextSource } from './task-text';

// The texts are shown with Adiutor's own address, whose staff pages they don't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** Where the texts below are from: a comment by Sam on task WR-12. */
const SOURCE: TaskTextSource = {
  url: 'https://adiutor.test/tasks/WR-12',
  writer: 'Sam Support',
  at: new Date('2026-12-16T23:30:00Z'),
};

/** The ID a typed mention marker names, which no task resolves. */
const MARKED = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b';

/** The IDs of the mention rows the texts below own, as their markers name them. */
const [M1, M2, M3] = [
  '019a1b2c-3d4e-7f80-9a1b-000000000001',
  '019a1b2c-3d4e-7f80-9a1b-000000000002',
  '019a1b2c-3d4e-7f80-9a1b-000000000003',
] as const;

describe('TaskText', () => {
  it('formats a text written in Markdown', () => {
    const { container } = render(
      <TaskText
        id="text"
        text={{ text: '# Steps\n\n1. Open the **page**\n2. Wait', format: 'markdown' }}
        className="bg-muted"
        source={SOURCE}
      />,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Steps' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(container.querySelector('strong')).toHaveTextContent('page');
    expect(container.firstElementChild).toHaveClass('bg-muted');
  });

  it('shows a plain text as written, with its line breaks, in its own direction and with links', () => {
    const { container } = render(
      <TaskText
        id="text"
        text={{ text: 'Steps:\n\nSee https://adiutor.dev/docs', format: 'plain' }}
        source={SOURCE}
      />,
    );

    const paragraph = container.querySelector('p');
    expect(paragraph?.textContent).toBe(
      'Steps:\n\nSee https://adiutor.dev/docs (opens in a new tab)',
    );
    expect(paragraph).toHaveAttribute('dir', 'auto');
    expect(paragraph).toHaveClass('whitespace-pre-wrap', 'wrap-anywhere');
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://adiutor.dev/docs');
  });

  it('shows a Markdown text that costs too much to format as it was written', () => {
    const text = `${'>'.repeat(500)} see https://adiutor.dev/docs`;
    const { container } = render(
      <TaskText
        id="text"
        text={{ text, format: 'markdown' }}
        className="bg-muted"
        source={SOURCE}
      />,
    );

    expect(container.querySelector('blockquote')).not.toBeInTheDocument();
    expect(container.querySelector('p')).toHaveClass('bg-muted', 'whitespace-pre-wrap');
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://adiutor.dev/docs');
  });

  it('names the people it mentions, set apart, the reader more clearly', () => {
    const { container } = render(
      <TaskText
        id="text"
        text={{
          text: `Ask [@](mention:${M1}) and [@](mention:${M2}), or [@](mention:${M3}).`,
          format: 'markdown',
          mentions: {
            [M1]: { userId: null, name: 'Sam Support', staff: true, isViewer: false, key: null },
            [M2]: { userId: null, name: 'Casey Client', staff: false, isViewer: true, key: null },
            [M3]: { userId: null, name: null, staff: false, isViewer: false, key: null },
          },
        }}
        source={SOURCE}
      />,
    );

    const mentions = [...container.querySelectorAll('[data-mention]')];
    expect(mentions.map((mention) => mention.textContent)).toEqual([
      '@Sam Support',
      '@Casey Client',
      '@Someone',
    ]);
    expect(mentions[1]?.className).not.toBe(mentions[0]?.className);
    // No key for a reader who may not write in the task, and no link without an ID.
    mentions.forEach((mention) => expect(mention).not.toHaveAttribute('data-mention-key'));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('gives a writer each mention’s key, and the staff a link to the person', () => {
    const { container } = render(
      <TaskText
        id="text"
        text={{
          text: `Ask [@](mention:${M1}).`,
          format: 'markdown',
          mentions: {
            [M1]: {
              userId: 'user-1',
              name: 'Sam Support',
              staff: true,
              isViewer: false,
              key: 'key-of-sam',
            },
          },
        }}
        source={SOURCE}
      />,
    );

    const mention = screen.getByRole('link', { name: '@Sam Support' });
    expect(mention).toHaveAttribute('href', '/admin/users/user-1');
    expect(mention).toHaveAttribute('data-mention-key', 'key-of-sam');
    expect(container.querySelectorAll('[data-mention]')).toHaveLength(1);
  });

  it('names its mentions in a text that costs too much to format, and only its own', () => {
    const text = `${'>'.repeat(500)} ask [@](mention:${M1}), not [@](mention:${MARKED})`;
    const { container } = render(
      <TaskText
        id="text"
        text={{
          text,
          format: 'markdown',
          mentions: {
            [M1]: { userId: null, name: 'Sam Support', staff: true, isViewer: false, key: null },
          },
        }}
        source={SOURCE}
      />,
    );

    expect(container.querySelector('p')).toHaveTextContent(
      `ask @Sam Support, not [@](mention:${MARKED})`,
    );
  });

  it('never makes a typed mention marker a mention, nor links it', () => {
    const { container } = render(
      <TaskText
        id="text"
        text={{ text: `Ask [@](mention:${MARKED}) about it.`, format: 'markdown' }}
        source={SOURCE}
      />,
    );

    expect(container).toHaveTextContent('Ask @ about it.');
    expect(container.querySelector('[data-mention]')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows a link to one of the staff’s pages as its text', () => {
    render(
      <TaskText
        id="text"
        text={{ text: 'See [the user](https://adiutor.dev/admin/users/1).', format: 'markdown' }}
        source={SOURCE}
      />,
    );

    expect(screen.getByText('the user')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('copies code below where it’s from: the task, its writer and the day', async () => {
    const user = userEvent.setup();
    render(
      <TaskText
        id="text"
        text={{ text: 'Run this:\n\n```bash\nnpm test\n```', format: 'markdown' }}
        source={SOURCE}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Copy code' }));

    // The tests read in UTC unless they say otherwise.
    expect(await navigator.clipboard.readText()).toBe(
      '# Source: https://adiutor.test/tasks/WR-12\n# Written by Sam Support on Dec 16, 2026\nnpm test',
    );
  });

  it.each([
    [
      'nl-NL',
      '-- Bron: https://adiutor.test/tasks/WR-12\n-- Geschreven door Sam Support op 16 dec 2026',
    ],
    [
      'es-ES',
      '-- Fuente: https://adiutor.test/tasks/WR-12\n-- Escrito por Sam Support el 16 dic 2026',
    ],
  ] as const)('writes that note in the reader’s language: %s', async (locale, note) => {
    const user = userEvent.setup();
    renderInLocale(
      locale,
      <TaskText
        id="text"
        text={{ text: '```sql\nselect 1;\n```', format: 'markdown' }}
        source={SOURCE}
      />,
    );

    await user.click(screen.getByRole('button'));

    expect(await navigator.clipboard.readText()).toBe(`${note}\nselect 1;`);
  });
});
