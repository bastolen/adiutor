/**
 * @file Tests for the Requests card of a task's page: each linked request by
 * its number (a link to its page), title and status in the reader's words,
 * with its company (or "Internal") only for the staff; nothing for a reader
 * who can't link one while there are none; Link a request and Remove only
 * where the service allows them, until the task holds as many as it may.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MAX_REQUESTS_PER_TASK } from '@/lib/input-rules';
import type { TaskRequestsView, TaskRequestView } from '@/server/request-tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import TaskRequestsCard from './task-requests-card';

vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

/** A company's request and an internal one, as the staff see them. */
const REQUESTS: TaskRequestView[] = [
  {
    number: 142,
    title: 'The printer is broken',
    status: 'open',
    audience: 'staff',
    company: 'Adiutor Tests',
    mayRemove: true,
  },
  {
    number: 150,
    title: 'Renew the certificates',
    status: 'waiting',
    audience: 'staff',
    company: null,
    mayRemove: false,
  },
];

/**
 * The task's requests as a reader gets them.
 *
 * @param view - What differs from the staff's view with both requests.
 * @returns The view.
 */
function viewOf(view: Partial<TaskRequestsView> = {}): TaskRequestsView {
  return { prefix: 'AD', staff: true, requests: REQUESTS, mayLink: true, ...view };
}

describe('TaskRequestsCard', () => {
  it('lists each request with its company or Internal for the staff, and Remove where allowed', () => {
    render(<TaskRequestsCard task="WR-12" view={viewOf()} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Requests' })).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: 'Linked requests' })).getAllByRole(
      'listitem',
    );
    expect(within(items[0] as HTMLElement).getByRole('link', { name: 'AD-142' })).toHaveAttribute(
      'href',
      '/requests/AD-142',
    );
    expect(items[0]).toHaveTextContent('The printer is broken');
    expect(items[0]).toHaveTextContent('Adiutor Tests');
    expect(items[1]).toHaveTextContent('Internal');
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove the link to AD-142' })).toBeInTheDocument();
  });

  it('shows a company user their requests without a company or any control', () => {
    render(
      <TaskRequestsCard
        task="WR-12"
        view={viewOf({
          staff: false,
          mayLink: false,
          requests: [
            { ...REQUESTS[0], audience: 'contributor', company: null, mayRemove: false },
          ] as TaskRequestView[],
        })}
      />,
    );

    expect(screen.getByRole('listitem')).not.toHaveTextContent('Adiutor Tests');
    expect(screen.getByRole('listitem')).not.toHaveTextContent('Internal');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows nothing to a reader who can’t link one while there are none', () => {
    const { container, rerender } = render(
      <TaskRequestsCard task="WR-12" view={viewOf({ requests: [], mayLink: false })} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<TaskRequestsCard task="WR-12" view={viewOf({ requests: [] })} />);
    expect(screen.getByText('No requests linked yet.')).toBeInTheDocument();
  });

  it('opens Link a request with an example number, until the task is full', async () => {
    const { rerender } = render(<TaskRequestsCard task="WR-12" view={viewOf()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Link a request' }));
    const dialog = screen.getByRole('dialog', { name: 'Link a request' });
    expect(within(dialog).getByRole('textbox', { name: 'Request number' })).toBeRequired();
    expect(within(dialog).getByText('For example AD-142.')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    const many = Array.from({ length: MAX_REQUESTS_PER_TASK }, (_, index) => ({
      ...REQUESTS[0],
      number: index + 200,
    })) as TaskRequestView[];
    rerender(<TaskRequestsCard task="WR-12" view={viewOf({ requests: many })} />);
    expect(
      screen.getByText(
        `This task is linked to ${MAX_REQUESTS_PER_TASK} requests, as many as a task may be.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link a request' })).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Verzoeken', 'Intern'],
    ['es-ES', 'Solicitudes', 'Interna'],
  ] as const)('speaks %s', (locale, title, internal) => {
    renderInLocale(locale, <TaskRequestsCard task="WR-12" view={viewOf()} />);

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByText(internal)).toBeInTheDocument();
  });
});
