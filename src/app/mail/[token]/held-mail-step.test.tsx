/**
 * @file Tests for the content of a held mail's page: the mail as the request
 * it would be raised as, with its files, those left out and the button; what
 * it was raised as; why it can't be raised, with a way on; and too many
 * unknown links.
 */
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ServiceError } from '@/server/errors';
import { type HeldMailView, readHeldMail } from '@/server/incoming-mail';

import HeldMailStep from './held-mail-step';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.test' }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/incoming-mail', () => ({ readHeldMail: vi.fn() }));
vi.mock('@/server/branding', () => ({
  /**
   * The staff's name in tests.
   *
   * @returns The name.
   */
  requestStaffName: async () => 'Adiutor Tests',
}));
vi.mock('./actions', () => ({ confirmHeldMailAction: vi.fn() }));

afterEach(() => {
  vi.mocked(readHeldMail).mockReset();
});

/** A mail that can be raised in one company. */
const USABLE: HeldMailView = {
  state: 'usable',
  kind: 'request',
  title: 'The printer jams',
  body: 'It jams on every page\\. \\*Again\\*',
  files: [{ name: 'jam.png', size: 2048 }],
  leftOut: null,
  companies: [{ id: 'company-id', name: 'Adiutor Tests', slug: 'adiutor-tests' }],
  receivedAt: new Date('2026-12-11T09:04:00Z'),
};

/**
 * Renders the step for a link whose mail reads as given.
 *
 * @param view - What `readHeldMail` gives.
 */
async function renderStep(view: HeldMailView) {
  vi.mocked(readHeldMail).mockResolvedValue(view);
  render(await HeldMailStep({ params: Promise.resolve({ token: 'link-token' }) }));
}

describe('HeldMailStep', () => {
  it('shows the mail as the request it would be raised as, with the button', async () => {
    await renderStep(USABLE);

    expect(readHeldMail).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, 'link-token');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Raise your mail as a request?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Adiutor Tests got a mail from your address on Dec 11, 2026, 9:04 AM.', {
        exact: false,
      }),
    ).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    expect(terms).toEqual(['Company', 'Title', 'Text', 'File']);
    expect(screen.getByText('The printer jams')).toBeInTheDocument();
    // As it was written: the escaped asterisks are text, not emphasis.
    expect(screen.getByText('It jams on every page. *Again*')).toBeInTheDocument();
    expect(screen.getByText('jam.png')).toBeInTheDocument();
    expect(screen.getByText('2 kB')).toBeInTheDocument();
    // One company: no choice to make.
    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raise the request' })).toBeInTheDocument();
    expect(screen.getByText(/Nothing is raised until you press the button/)).toBeInTheDocument();
  });

  it('offers a choice of company when there’s more than one', async () => {
    await renderStep({
      ...USABLE,
      companies: [
        { id: 'first-id', name: 'Adiutor Tests', slug: 'adiutor-tests' },
        { id: 'second-id', name: 'Adiutor Tests Paging', slug: 'adiutor-tests-paging' },
      ],
    });

    expect(screen.getByRole('combobox', { name: 'Company' })).toBeInTheDocument();
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Title',
      'Text',
      'File',
    ]);
  });

  it('names the files left out of the mail, each with why', async () => {
    await renderStep({
      ...USABLE,
      files: [],
      leftOut: {
        files: [
          { name: 'huge.mov', reason: 'tooLarge', maximum: 25 },
          { name: 'tool.exe', reason: 'type' },
          { name: 'eleventh.pdf', reason: 'tooMany' },
        ],
        more: 2,
      },
    });

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('These 5 files of the mail won’t be added:');
    const items = within(notice)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(items).toEqual([
      'huge.mov: the file is larger than the 25 MB a file may be.',
      'tool.exe: that kind of file can’t be attached. Images, PDFs, text, Office or OpenDocument files, archives and screen recordings can.',
      'eleventh.pdf: at most 10 files can be added with the mail.',
      'And 2 more files.',
    ]);
    // Not raised yet: nothing to attach on a request's page.
    expect(notice).not.toHaveTextContent('request’s page');
    expect(screen.getAllByRole('term').map((term) => term.textContent)).not.toContain('File');
  });

  it('says what the mail was raised as, with the files left out', async () => {
    await renderStep({
      state: 'used',
      kind: 'request',
      number: 12,
      reference: 'AD-12',
      leftOut: { files: [{ name: 'gone.pdf', reason: 'lost' }], more: 0 },
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Raised as AD-12' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the request' })).toHaveAttribute(
      'href',
      '/requests/12',
    );
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('This file of the mail wasn’t added:');
    expect(notice).toHaveTextContent('gone.pdf: the file couldn’t be read.');
    expect(notice).toHaveTextContent('You can attach it on the request’s page.');
    expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
  });

  it('says the mail was raised when its request is gone', async () => {
    await renderStep({
      state: 'used',
      kind: 'request',
      number: null,
      reference: null,
      leftOut: null,
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Your mail was raised as a request' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Adiutor Tests' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it.each([
    ['unknown', 'This link doesn’t work', 'Raise a request', '/requests/new'],
    ['expired', 'This link has expired', 'Raise a request', '/requests/new'],
    ['unavailable', 'You can no longer raise this mail', 'Go to Adiutor Tests', '/dashboard'],
    [
      'needsMfa',
      'Set up two-step verification first',
      'Set up two-step verification',
      '/account/security',
    ],
  ] as const)('says why a %s link can’t raise the mail', async (state, heading, label, href) => {
    await renderStep({ state });

    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
    expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
  });

  it('says how long a link works once it has expired', async () => {
    await renderStep({ state: 'expired' });

    expect(screen.getByText(/A link to raise a mail works for 7 days\./)).toBeInTheDocument();
  });

  it.each([
    ['tooBig', 'The mail is larger than 25 MB, so it wasn’t read.'],
    ['empty', 'The mail has no text, and a request needs a few words.'],
    ['tooLong', 'The mail’s text is longer than a request’s may be.'],
    ['holdsEmail', 'The mail holds an email from Adiutor Tests with the links in it'],
  ] as const)('says why a mail that is %s can’t be raised', async (problem, reason) => {
    await renderStep({ state: 'problem', problem });

    expect(
      screen.getByRole('heading', { level: 1, name: 'This mail can’t be raised' }),
    ).toBeInTheDocument();
    expect(screen.getByText(reason, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Raise a request' })).toHaveAttribute(
      'href',
      '/requests/new',
    );
  });

  it('offers no way on with the link after too many unknown links', async () => {
    vi.mocked(readHeldMail).mockRejectedValue(
      new ServiceError('rate_limited', 'errors.tooManyAttempts', { minutes: 12 }),
    );
    render(await HeldMailStep({ params: Promise.resolve({ token: 'link-token' }) }));

    expect(
      screen.getByRole('heading', { level: 1, name: 'This link can’t be used right now' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Too many attempts. Try again in 12 minutes.',
    );
    expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
  });
});
