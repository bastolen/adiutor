/**
 * @file Tests for showing someone on a task: by name, linked for the staff,
 * "You" for the reader and "Someone" for a person without a name, and
 * several people as a row of avatars.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { TaskPerson } from '@/server/tasks';

import renderInLocale from '../../../../tests/i18n/render';
import TaskPersonLine, { TaskAvatar, TaskPeopleAvatars, taskPersonHref } from './task-person';

/**
 * Someone on a task.
 *
 * @param person - What differs from Sam on the staff, as someone at a company reads them.
 * @returns The person.
 */
function personOf(person: Partial<TaskPerson> = {}): TaskPerson {
  return {
    userId: null,
    name: 'Sam Support',
    staff: true,
    isViewer: false,
    picture: null,
    ...person,
  };
}

describe('TaskPersonLine', () => {
  it('shows a name as text for a reader who got no ID', () => {
    render(<TaskPersonLine person={personOf()} />);

    expect(screen.getByText('Sam Support')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('links the name to the user’s page for a reader who got their ID', () => {
    render(<TaskPersonLine person={personOf({ userId: 'user-1' })} />);

    expect(screen.getByRole('link', { name: 'Sam Support' })).toHaveAttribute(
      'href',
      '/admin/users/user-1',
    );
  });

  it('calls someone without a name “Someone”, never as a link', () => {
    render(<TaskPersonLine person={personOf({ userId: 'user-1', name: null })} />);

    expect(screen.getByText('Someone')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Iemand'],
    ['es-ES', 'Alguien'],
  ] as const)('says “Someone” in the reader’s language: %s', (locale, someone) => {
    renderInLocale(locale, <TaskPersonLine person={personOf({ name: null })} />);

    expect(screen.getByText(someone)).toBeInTheDocument();
  });

  it('marks the reader with “You”, followed by what comes after the name', () => {
    render(
      <TaskPersonLine person={personOf({ isViewer: true })}>
        <span>2 hours ago</span>
      </TaskPersonLine>,
    );

    expect(screen.getByRole('paragraph')).toHaveTextContent('Sam SupportYou2 hours ago');
  });
});

describe('TaskAvatar', () => {
  it('shows the person’s initials without a picture', () => {
    render(<TaskAvatar person={personOf()} />);

    expect(screen.getByText('SS')).toBeInTheDocument();
  });
});

describe('TaskPeopleAvatars', () => {
  it('shows an avatar per person with their name on hover, hidden from screen readers', () => {
    const { container } = render(
      <TaskPeopleAvatars
        people={[
          personOf(),
          personOf({ name: 'Casey Client', staff: false }),
          personOf({ name: null }),
        ]}
      />,
    );

    expect(screen.getByTitle('Sam Support')).toBeInTheDocument();
    expect(screen.getByTitle('Casey Client')).toBeInTheDocument();
    expect(screen.getByTitle('Someone')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    // Overlapping a little, in one row.
    expect(container.firstElementChild).toHaveClass('-space-x-1');
  });

  it('says how many more there are after the first few, and wraps side by side when asked', () => {
    const { container } = render(<TaskPeopleAvatars people={[personOf()]} more="+3" wrap />);

    expect(screen.getByText('+3')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass('flex-wrap', 'gap-1');
    expect(container.firstElementChild).not.toHaveClass('-space-x-1');
  });
});

describe('taskPersonHref', () => {
  it('links only a person with an ID and a name', () => {
    expect(taskPersonHref(personOf({ userId: 'user-1' }))).toBe('/admin/users/user-1');
    expect(taskPersonHref(personOf())).toBeNull();
    expect(taskPersonHref(personOf({ userId: 'user-1', name: null }))).toBeNull();
  });
});
