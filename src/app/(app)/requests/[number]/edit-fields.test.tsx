/**
 * @file Tests for the "Edit fields" dialog on a request's page.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { changeFieldsAction } from './actions';
import EditFields, { type EditableField } from './edit-fields';

vi.mock('./actions', () => ({ changeFieldsAction: vi.fn() }));

afterEach(() => {
  vi.mocked(changeFieldsAction).mockReset();
});

/** The fields a staff member may change: a company field filled in, and one of their own. */
const FIELDS: EditableField[] = [
  {
    key: 'version',
    name: 'Version',
    description: 'As the About page shows it.',
    kind: 'short_text',
    multiple: false,
    filledBy: 'company',
    options: [],
    written: '2.1',
    chosen: [],
  },
  {
    key: 'environment',
    name: 'Environment',
    description: '',
    kind: 'choice',
    multiple: false,
    filledBy: 'staff',
    options: [
      { key: 'production', name: 'Production', archived: false },
      { key: 'staging', name: 'Staging', archived: false },
    ],
    written: null,
    chosen: [],
  },
];

/**
 * What the action was sent last.
 *
 * @returns The form's fields, each name with its values.
 */
const sent = () =>
  [...defined(vi.mocked(changeFieldsAction).mock.calls.at(-1), 'the last call')[1]].filter(
    ([name]) => name !== 'returnTo',
  );

/**
 * Opens the dialog.
 *
 * @param user - The user who clicks.
 * @returns The dialog.
 */
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Edit fields' }));
  return screen.getByRole('dialog', { name: 'Edit this request’s fields' });
}

describe('EditFields', () => {
  it('starts with the request’s values, and says the company never sees the staff’s own fields', async () => {
    const user = userEvent.setup();
    render(<EditFields request={142} fields={FIELDS} audience="staff" />);

    const dialog = await openDialog(user);

    expect(within(dialog).getByRole('textbox', { name: 'Version' })).toHaveValue('2.1');
    expect(
      within(dialog).getByRole('combobox', { name: 'Environment (staff only)' }),
    ).toHaveTextContent('Not filled in');
    expect(dialog).toHaveTextContent(
      'The company sees only the fields it fills in, never those marked staff only.',
    );
  });

  it('says less to someone at the company and on an internal request', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <EditFields request={142} fields={FIELDS.slice(0, 1)} audience="company" />,
    );
    expect(await openDialog(user)).not.toHaveTextContent('staff only');
    unmount();

    render(<EditFields request={142} fields={FIELDS.slice(0, 1)} audience="internal" />);
    expect(await openDialog(user)).toHaveTextContent('Each change shows in the request’s history.');
  });

  it('sends every field with the value it started from', async () => {
    vi.mocked(changeFieldsAction).mockResolvedValue({ ok: true, message: 'Fields saved.' });
    const user = userEvent.setup();
    render(<EditFields request={142} fields={FIELDS} audience="staff" />);

    const dialog = await openDialog(user);
    const version = within(dialog).getByRole('textbox', { name: 'Version' });
    await user.clear(version);
    await user.type(version, '2.2');
    await user.click(within(dialog).getByRole('combobox', { name: 'Environment (staff only)' }));
    await user.click(screen.getByRole('option', { name: 'Staging' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save fields' }));

    await waitFor(() => expect(changeFieldsAction).toHaveBeenCalled());
    expect(sent()).toEqual(
      expect.arrayContaining([
        ['request', '142'],
        ['was.version', '2.1'],
        ['field.version', '2.2'],
        ['was.environment', ''],
        ['field.environment', 'staging'],
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a refusal in the dialog, which stays open', async () => {
    vi.mocked(changeFieldsAction).mockResolvedValue({
      ok: false,
      message: 'Someone changed Version meanwhile. Look at it again, then make your change.',
    });
    const user = userEvent.setup();
    render(<EditFields request={142} fields={FIELDS} audience="staff" />);

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Save fields' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Someone changed Version meanwhile.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
