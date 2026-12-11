/**
 * @file Tests for the "Change tags" dialog on a request's page: which tags
 * it offers, what it sends, and that it keeps what it opened with.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { changeTagsAction } from './actions';
import ChangeTags, { type TagChoice } from './change-tags';

vi.mock('./actions', () => ({ changeTagsAction: vi.fn() }));

afterEach(() => {
  vi.mocked(changeTagsAction).mockReset();
});

/** Every tag, as `listTags` gives them: active ones by name, archived ones last. */
const TAGS: TagChoice[] = [
  { key: 'billing', name: 'Billing', tone: 'blue', archived: false },
  { key: 'onboarding', name: 'Onboarding', tone: 'green', archived: false },
  { key: 'urgent_fix', name: 'Urgent fix', tone: 'red', archived: false },
  { key: 'legacy', name: 'Legacy', tone: 'grey', archived: true },
  { key: 'old_portal', name: 'Old portal', tone: 'purple', archived: true },
];

/**
 * What the action was sent last: each field with its values.
 *
 * @returns The form's fields.
 */
function sent(): Record<string, string[]> {
  const [, data] = defined(vi.mocked(changeTagsAction).mock.calls.at(-1), 'the last call');
  return Object.fromEntries(
    [...new Set(data.keys())].map((name) => [name, data.getAll(name).map(String)]),
  );
}

/**
 * Opens the dialog.
 *
 * @param user - The user who clicks.
 * @returns The dialog.
 */
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Change tags' }));
  return screen.getByRole('dialog', { name: 'Change this request’s tags' });
}

describe('ChangeTags', () => {
  it('shows the request’s tags as chips, and offers the active tags and the archived one it has', async () => {
    const user = userEvent.setup();
    render(<ChangeTags request={142} choices={TAGS} current={['billing', 'legacy']} />);

    const dialog = await openDialog(user);
    expect(dialog).toHaveTextContent(
      'Only the staff see tags. Each tag added or taken off shows in the request’s history, for the staff only. A request holds at most 10 tags.',
    );
    const chips = within(dialog).getByRole('list', { name: 'Tags' });
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Billing', 'Legacy']);

    await user.click(within(dialog).getByRole('combobox', { name: 'Tags' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Billing',
      'Onboarding',
      'Urgent fix',
      'Legacy',
    ]);
    // The archived tag it has can be taken off, not added again.
    expect(screen.getByRole('option', { name: 'Legacy' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says when the request has no tags', async () => {
    const user = userEvent.setup();
    render(<ChangeTags request={142} choices={TAGS} current={[]} />);

    const dialog = await openDialog(user);
    expect(dialog).toHaveTextContent('No tags yet.');
    expect(within(dialog).getByRole('combobox', { name: 'Tags' })).toHaveTextContent('Add tags');
  });

  it('sends the tags chosen with those the request had when it opened', async () => {
    vi.mocked(changeTagsAction).mockResolvedValue({ ok: true, message: 'Tags saved.' });
    const user = userEvent.setup();
    render(<ChangeTags request={142} choices={TAGS} current={['billing', 'legacy']} />);

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Remove Legacy' }));
    await user.click(within(dialog).getByRole('combobox', { name: 'Tags' }));
    await user.keyboard('urg{Enter}{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Save tags' }));

    await waitFor(() => expect(changeTagsAction).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({
      request: ['142'],
      tag: ['billing', 'urgent_fix'],
      was_tag: ['billing', 'legacy'],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps what it opened with when the page behind it is refreshed', async () => {
    vi.mocked(changeTagsAction).mockResolvedValue({ ok: true, message: 'Tags saved.' });
    const user = userEvent.setup();
    const { rerender } = render(<ChangeTags request={142} choices={TAGS} current={['billing']} />);

    const dialog = await openDialog(user);
    // A colleague added Onboarding meanwhile, and the page behind the dialog shows it.
    rerender(<ChangeTags request={142} choices={TAGS} current={['billing', 'onboarding']} />);

    await user.click(within(dialog).getByRole('button', { name: 'Save tags' }));
    await waitFor(() => expect(changeTagsAction).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ tag: ['billing'], was_tag: ['billing'] });
  });

  it.each([
    ['nl-NL', 'Tags wijzigen', 'Tags van dit verzoek wijzigen', 'Tags opslaan'],
    ['es-ES', 'Cambiar etiquetas', 'Cambiar las etiquetas de esta solicitud', 'Guardar etiquetas'],
  ] as const)('speaks %s', async (locale, button, title, save) => {
    const user = userEvent.setup();
    renderInLocale(locale, <ChangeTags request={142} choices={TAGS} current={[]} />);

    await user.click(screen.getByRole('button', { name: button }));
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByRole('button', { name: save })).toBeInTheDocument();
  });
});
