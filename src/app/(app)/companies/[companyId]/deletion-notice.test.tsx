/**
 * @file Tests for the notice of a company's planned deletion: what goes, and
 * that only those who may cancel it get the button.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import translator from '@/lib/i18n/translator';

import DeletionNotice from './deletion-notice';

vi.mock('next-intl/server', () => ({
  /**
   * The notice's messages in English.
   *
   * @returns Their translator.
   */
  getTranslations: async () => translator('en-US', 'companies.deletion'),
}));
vi.mock('@/lib/i18n/request-times', () => ({
  /**
   * The reader's times, which always say the same day.
   *
   * @returns Them.
   */
  default: async () => ({
    /**
     * Any moment.
     *
     * @returns The day.
     */
    dateTime: () => 'January 5',
  }),
}));
vi.mock('./settings/actions', () => ({ cancelDeletionAction: vi.fn() }));

/** A planned deletion. */
const PLANNED = {
  company: '01890a5d-ac96-774b-bcce-b302099a8057',
  dueAt: new Date('2027-01-05T09:00:00Z'),
};

describe('DeletionNotice', () => {
  it('says when the company goes and offers to cancel', async () => {
    render(await DeletionNotice({ ...PLANNED, deleteAccounts: false, mayCancel: true }));
    expect(
      screen.getByText('This company will be deleted for good after January 5, with its requests.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel the deletion' })).toBeInTheDocument();
  });

  it('names the accounts, and only hints at cancelling to others', async () => {
    render(await DeletionNotice({ ...PLANNED, deleteAccounts: true, mayCancel: false }));
    expect(screen.getByText(/and the accounts of the people/)).toBeInTheDocument();
    expect(screen.getByText('A staff Admin can cancel it until then.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
