/**
 * @file Tests for the Emails card on the Preferences tab: a row for each kind
 * of email the user chooses, whether it's on, and the switch the other way
 * (turning off asks first).
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderInLocale from '../../../../../tests/i18n/render';
import {
  hoursEmailsAction,
  newRequestEmailsAction,
  requestEmailsAction,
  taskEmailsAction,
} from '../actions';
import EmailsCard from './emails-card';

vi.mock('../actions', () => ({
  requestEmailsAction: vi.fn(),
  newRequestEmailsAction: vi.fn(),
  taskEmailsAction: vi.fn(),
  hoursEmailsAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(requestEmailsAction).mockReset();
  vi.mocked(newRequestEmailsAction).mockReset();
  vi.mocked(taskEmailsAction).mockReset();
  vi.mocked(hoursEmailsAction).mockReset();
});

describe('EmailsCard', () => {
  it('shows only the emails about requests to someone who chooses nothing else', () => {
    const { container } = renderInLocale(
      'en-US',
      <EmailsCard requestEmails newRequestEmails={null} taskEmails={null} hoursEmails={null} />,
    );

    expect(screen.getByRole('heading', { name: 'Emails' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    const row = within(screen.getByRole('listitem'));
    expect(row.getByText('Emails about requests')).toBeInTheDocument();
    expect(row.getByText('On')).toBeInTheDocument();
    expect(row.getByText(/also for requests assigned to you/)).toBeInTheDocument();
    // The emails' footers link to this card.
    expect(container.querySelector('#emails')).toBeInTheDocument();
  });

  it('asks before turning emails about requests off, then turns them off', async () => {
    vi.mocked(requestEmailsAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EmailsCard requestEmails newRequestEmails={null} taskEmails={null} hoursEmails={null} />,
    );

    await user.click(screen.getByRole('button', { name: 'Turn off Emails about requests' }));
    expect(requestEmailsAction).not.toHaveBeenCalled();
    expect(
      screen.getByRole('alertdialog', { name: 'Turn off emails about requests?' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn off' }));

    await waitFor(() => expect(requestEmailsAction).toHaveBeenCalledOnce());
    expect(vi.mocked(requestEmailsAction).mock.calls[0]?.[1].get('enabled')).toBe('no');
  });

  it('turns emails about requests back on without asking', async () => {
    vi.mocked(requestEmailsAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EmailsCard
        requestEmails={false}
        newRequestEmails={null}
        taskEmails={null}
        hoursEmails={null}
      />,
    );

    expect(screen.getByText('Off')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on Emails about requests' }));

    await waitFor(() => expect(requestEmailsAction).toHaveBeenCalledOnce());
    expect(vi.mocked(requestEmailsAction).mock.calls[0]?.[1].get('enabled')).toBe('yes');
  });

  it('adds the emails about new requests for the staff who work on requests', async () => {
    vi.mocked(newRequestEmailsAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EmailsCard requestEmails newRequestEmails={false} taskEmails={null} hoursEmails={null} />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/Each new request someone else raises/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on Emails about new requests' }));

    await waitFor(() => expect(newRequestEmailsAction).toHaveBeenCalledOnce());
    expect(vi.mocked(newRequestEmailsAction).mock.calls[0]?.[1].get('enabled')).toBe('yes');
  });

  it('adds the emails about tasks for those who see a project, and turns them off after asking', async () => {
    vi.mocked(taskEmailsAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EmailsCard requestEmails newRequestEmails={null} taskEmails hoursEmails={null} />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/the day before a task is due/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn off Emails about tasks' }));
    expect(taskEmailsAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Turn off' }));

    await waitFor(() => expect(taskEmailsAction).toHaveBeenCalledOnce());
    expect(vi.mocked(taskEmailsAction).mock.calls[0]?.[1].get('enabled')).toBe('no');
  });

  it('shows no emails about tasks to someone who sees no project', () => {
    renderInLocale(
      'en-US',
      <EmailsCard requestEmails newRequestEmails={null} taskEmails={null} hoursEmails={null} />,
    );

    expect(screen.queryByText('Emails about tasks')).not.toBeInTheDocument();
  });

  it('tells a company’s Admin the emails about reserved hours are on, and turns them off', async () => {
    vi.mocked(hoursEmailsAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EmailsCard
        requestEmails
        newRequestEmails={null}
        taskEmails={null}
        hoursEmails={{ audience: 'company', on: true }}
      />,
    );

    expect(screen.getByText(/your company’s reserved hours run low/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn off Emails about reserved hours' }));
    await user.click(screen.getByRole('button', { name: 'Turn off' }));

    await waitFor(() => expect(hoursEmailsAction).toHaveBeenCalledOnce());
    expect(vi.mocked(hoursEmailsAction).mock.calls[0]?.[1].get('enabled')).toBe('no');
  });

  it('tells the staff the emails about reserved hours are about every company', () => {
    renderInLocale(
      'en-US',
      <EmailsCard
        requestEmails
        newRequestEmails={null}
        taskEmails={null}
        hoursEmails={{ audience: 'staff', on: false }}
      />,
    );

    expect(screen.getByText(/any company’s reserved hours/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Turn on Emails about reserved hours' }),
    ).toBeInTheDocument();
  });

  it('speaks Dutch', () => {
    renderInLocale(
      'nl-NL',
      <EmailsCard requestEmails newRequestEmails={null} taskEmails={null} hoursEmails={null} />,
    );

    expect(screen.getByRole('heading', { name: 'E-mails' })).toBeInTheDocument();
    expect(screen.getByText('Aan')).toBeInTheDocument();
  });
});
