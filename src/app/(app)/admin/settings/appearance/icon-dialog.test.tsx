/**
 * @file Tests for the browser tab icon dialog: the icon as it is and where it
 * comes from, a chosen file's preview and the refusal of no file.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StaffNameProvider } from '@/components/brand/staff-name';

import { uploadBrandImageAction } from './actions';
import IconDialog, { type ShownIcon } from './icon-dialog';

vi.mock('./actions', () => ({
  default: vi.fn(),
  uploadBrandImageAction: vi.fn(),
  removeBrandImageAction: vi.fn(),
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:chosen');
  URL.revokeObjectURL = vi.fn();
  vi.mocked(uploadBrandImageAction).mockReset();
});

/**
 * Renders the row's button and opens its dialog.
 *
 * @param icon - The icon made from the brand, or `null` while it's Adiutor's.
 * @returns The user clicking.
 */
async function openDialog(icon: ShownIcon | null) {
  const user = userEvent.setup();
  render(
    <StaffNameProvider name="Adiutor Tests Support">
      <IconDialog icon={icon} />
    </StaffNameProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Edit Browser tab icon' }));
  return user;
}

/**
 * The addresses of the icons the dialog shows, the tab's first.
 *
 * @returns Their addresses.
 */
function shownIcons(): (string | null)[] {
  return [...screen.getByRole('dialog').querySelectorAll('img')].map((image) =>
    image.getAttribute('src'),
  );
}

describe('IconDialog', () => {
  it('shows Adiutor’s icon until a logo or an icon is uploaded', async () => {
    await openDialog(null);

    expect(shownIcons()).toEqual(['/brand/icon.svg', '/brand/icon.svg']);
    expect(
      screen.getByText('Adiutor’s icon, until a logo or an icon is uploaded.'),
    ).toBeInTheDocument();
  });

  it('shows the icon made from the brand at both sizes, and says it’s the staff’s initials', async () => {
    await openDialog({ version: 'abc', source: 'initials' });

    expect(shownIcons()).toEqual(['/branding/icon?v=abc', '/branding/icon?size=180&v=abc']);
    expect(
      screen.getByText(
        'The initials of Adiutor Tests Support on the accent colour, as the logo is wide.',
      ),
    ).toBeInTheDocument();
  });

  it('previews a chosen file, and refuses to upload without one', async () => {
    const user = await openDialog(null);

    await user.click(screen.getByRole('button', { name: 'Upload icon' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose an image first.');
    expect(uploadBrandImageAction).not.toHaveBeenCalled();

    await user.upload(
      screen.getByLabelText('Own icon', { selector: 'input' }),
      new File([new Uint8Array(64)], 'icon.png', { type: 'image/png' }),
    );
    expect(shownIcons()).toEqual(['blob:chosen', 'blob:chosen']);
    expect(screen.getByText('The chosen icon, not uploaded yet.')).toBeInTheDocument();
  });
});
