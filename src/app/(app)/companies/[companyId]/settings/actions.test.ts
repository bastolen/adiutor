/**
 * @file Tests for saving a company's details: it refreshes, also before it
 * follows a new URL name to the company's new address, so the pages Next
 * kept alive under the old one are dropped. And for planning and cancelling
 * its deletion, with the way to confirm first.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { updateCompany } from '@/server/people/companies';
import { cancelCompanyDeletion, planCompanyDeletion } from '@/server/people/company-deletion';

import form from '../../../../../../tests/ui/form';
import { cancelDeletionAction, planDeletionAction, updateCompanyAction } from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/people/companies', () => ({ setCompanyActive: vi.fn(), updateCompany: vi.fn() }));
vi.mock('@/server/people/company-deletion', () => ({
  cancelCompanyDeletion: vi.fn(),
  planCompanyDeletion: vi.fn(),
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

/** The company's Admin. */
const admin = { id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>;

/** The company being changed. */
const COMPANY_ID = '01890a5d-ac96-774b-bcce-b302099a8057';

/**
 * The fields of the URL name's dialog, on a page opened at `adiutor-tests`.
 *
 * @param slug - The URL name typed into it.
 * @returns The fields.
 */
const fields = (slug: string) => ({ companyId: COMPANY_ID, address: 'adiutor-tests', slug });

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(redirect).mockClear();
  vi.mocked(updateCompany).mockReset();
  vi.mocked(getActor).mockResolvedValue(admin);
});

describe('updateCompanyAction', () => {
  it('refreshes, then follows a new URL name to the new address', async () => {
    vi.mocked(updateCompany).mockResolvedValue({ slug: 'adiutor-tests-moved' });

    await expect(updateCompanyAction(null, form(fields('adiutor-tests-moved')))).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      '/companies/adiutor-tests-moved/settings?saved=1',
    );
    // A redirect alone would leave the pages kept alive, with the old name and address.
    expect(refresh).toHaveBeenCalledBefore(vi.mocked(redirect));
  });

  it('refreshes and confirms in place when the URL name stays', async () => {
    vi.mocked(updateCompany).mockResolvedValue({ slug: 'adiutor-tests' });

    expect(await updateCompanyAction(null, form(fields('adiutor-tests')))).toEqual({
      ok: true,
      message: 'Saved.',
    });

    expect(refresh).toHaveBeenCalledOnce();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('saves a name alone, and follows a URL name a colleague changed meanwhile', async () => {
    vi.mocked(updateCompany).mockResolvedValue({ slug: 'adiutor-tests-moved' });

    await expect(
      updateCompanyAction(
        null,
        form({ companyId: COMPANY_ID, address: 'adiutor-tests', name: 'Adiutor Tests Renamed' }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(vi.mocked(updateCompany).mock.calls[0]?.[2]).toEqual({
      companyId: COMPANY_ID,
      name: 'Adiutor Tests Renamed',
      slug: undefined,
    });
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      '/companies/adiutor-tests-moved/settings?saved=1',
    );
  });

  it('says why a change was refused, without refreshing', async () => {
    vi.mocked(updateCompany).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await updateCompanyAction(null, form(fields('adiutor-tests')))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe('planDeletionAction', () => {
  const planned = { company: COMPANY_ID, confirmName: 'Adiutor Tests' };

  beforeEach(() => {
    vi.mocked(planCompanyDeletion).mockReset();
    vi.mocked(planCompanyDeletion).mockResolvedValue({ name: 'Adiutor Tests', dueAt: new Date() });
  });

  it('plans it and says when, leaving the accounts unless the box is ticked', async () => {
    expect(await planDeletionAction(null, form(planned))).toEqual({
      ok: true,
      message: 'Adiutor Tests will be deleted after January 5.',
    });
    await planDeletionAction(null, form({ ...planned, deleteAccounts: 'on' }));

    expect(vi.mocked(planCompanyDeletion).mock.calls.map(([, , input]) => input)).toEqual([
      { ...planned, deleteAccounts: false },
      { ...planned, deleteAccounts: true },
    ]);
  });

  it('sends a staff Admin who hasn’t confirmed lately to do so first', async () => {
    vi.mocked(planCompanyDeletion).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.deletion.confirmationRequired'),
    );

    await expect(planDeletionAction(null, form(planned))).rejects.toThrow('NEXT_REDIRECT');

    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(encodeURIComponent(`/companies/${COMPANY_ID}/settings`)),
    );
  });
});

describe('cancelDeletionAction', () => {
  it('cancels it and refreshes', async () => {
    expect(await cancelDeletionAction(null, form({ company: COMPANY_ID }))).toEqual({
      ok: true,
      message: 'Deletion cancelled. The company stays deactivated.',
    });

    expect(cancelCompanyDeletion).toHaveBeenCalledExactlyOnceWith(expect.anything(), admin, {
      company: COMPANY_ID,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
