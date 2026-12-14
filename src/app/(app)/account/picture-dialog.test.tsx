/**
 * @file Tests for the dialog that chooses the user's picture: the pictures of
 * the connected accounts and the initials, each with its preview, an account
 * without a picture yet, a picture the reader doesn't get, saving a choice,
 * and starting fresh on reopening.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';

import renderInLocale from '../../../../tests/i18n/render';
import { savePictureAction } from './actions';
import PictureDialog, { type PictureOption } from './picture-dialog';

vi.mock('./actions', () => ({ savePictureAction: vi.fn() }));

afterEach(() => {
  vi.mocked(savePictureAction).mockReset();
});

/** A GitHub account with a picture. */
const GITHUB: PictureOption = {
  providerId: 'github',
  accountName: 'adiutor-tests',
  hasPicture: true,
  picture: '/avatars/github?v=1',
};

/** A Google account whose picture isn't known yet. */
const GOOGLE_WITHOUT_PICTURE: PictureOption = {
  providerId: 'google',
  accountName: 'ada@adiutor.test',
  hasPicture: false,
  picture: null,
};

/** A Google account with a picture the reader doesn't get (a staff member signed in as the user). */
const GOOGLE_NOT_FOR_READER: PictureOption = {
  providerId: 'google',
  accountName: null,
  hasPicture: true,
  picture: null,
};

/**
 * Renders the dialog's button and opens it.
 *
 * @param options - The connected accounts.
 * @param shown - What the user shows now.
 * @param extra - More to render beside it.
 * @returns The user and the render result.
 */
async function openDialog(
  options: readonly PictureOption[],
  shown: 'initials' | 'github' | 'google',
  extra?: React.ReactNode,
) {
  const user = userEvent.setup();
  const rendered = renderInLocale(
    'en-US',
    <>
      <PictureDialog name="Ada Tester" options={options} shown={shown} />
      {extra}
    </>,
  );
  await user.click(screen.getByRole('button', { name: 'Edit Picture' }));
  return { user, ...rendered };
}

describe('PictureDialog', () => {
  it('offers each account’s picture and the initials, each with its preview', async () => {
    await openDialog([GITHUB], 'github');

    expect(screen.getByRole('group', { name: 'Show' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'GitHub · adiutor-tests' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Initials' })).not.toBeChecked();
    expect(document.querySelector('img')).toHaveAttribute('src', '/avatars/github?v=1');
  });

  it('offers an account without a picture yet, which can’t be chosen, and says what gives it one', async () => {
    await openDialog([GITHUB, GOOGLE_WITHOUT_PICTURE], 'github');

    const google = screen.getByRole('radio', { name: 'Google · ada@adiutor.test' });
    expect(google).toBeDisabled();
    expect(google).toHaveAccessibleDescription('Sign in with Google once to use its picture.');
  });

  it('saves the choice and closes', async () => {
    vi.mocked(savePictureAction).mockResolvedValue({ ok: true, message: 'Picture saved.' });
    const { user } = await openDialog([GITHUB], 'github');

    await user.click(screen.getByRole('radio', { name: 'Initials' }));
    await user.click(screen.getByRole('button', { name: 'Save picture' }));

    await waitFor(() => expect(savePictureAction).toHaveBeenCalledOnce());
    expect(vi.mocked(savePictureAction).mock.calls[0]?.[1].get('picture')).toBe('initials');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('stays open with the choice when it is refused', async () => {
    vi.mocked(savePictureAction).mockResolvedValue({
      ok: false,
      message: 'That picture isn’t available.',
    });
    const { user } = await openDialog([GITHUB], 'github');

    await user.click(screen.getByRole('radio', { name: 'Initials' }));
    await user.click(screen.getByRole('button', { name: 'Save picture' }));

    expect(await screen.findByText('That picture isn’t available.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Initials' })).toBeChecked();
  });

  it('starts on what is shown again after the dialog was cancelled', async () => {
    const { user } = await openDialog([GITHUB], 'github');

    await user.click(screen.getByRole('radio', { name: 'Initials' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Picture' }));

    expect(screen.getByRole('radio', { name: 'GitHub · adiutor-tests' })).toBeChecked();
  });

  it('shows initials for a picture the reader doesn’t get, without saying it has none', async () => {
    await openDialog([GITHUB, GOOGLE_NOT_FOR_READER], 'github');

    // Only the picture in use loads; the other preview is the initials.
    expect([...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      '/avatars/github?v=1',
    ]);
    expect(screen.getByRole('radio', { name: 'Google' })).not.toHaveAccessibleDescription(
      'Sign in with Google once to use its picture.',
    );
  });

  it('speaks Dutch', async () => {
    const user = userEvent.setup();
    renderInLocale('nl-NL', <PictureDialog name="Ada Tester" options={[GITHUB]} shown="github" />);

    await user.click(screen.getByRole('button', { name: 'Foto bewerken' }));

    expect(screen.getByRole('radio', { name: 'Initialen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Foto opslaan' })).toBeInTheDocument();
  });

  it('turns the button off while a staff member is signed in as the user', () => {
    renderInLocale(
      'en-US',
      <>
        <PictureDialog name="Ada Tester" options={[GITHUB]} shown="github" />
        <SignedInAsMarker />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Edit Picture' })).toHaveAttribute('disabled');
  });
});
