/**
 * @file Tests for the content of a held mail's page: the mail as the request
 * it would be raised as, or as the reply it would add to a request, with its
 * files, those left out and the button; what it became; why it can't be
 * raised or added, with a way on; and too many unknown links.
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

/** The request a mail held as a reply is added to. */
const TARGET = { number: 12, reference: 'AD-12' };

/** A mail that can be added as a reply to AD-12. */
const USABLE_REPLY: HeldMailView = {
  state: 'usable',
  kind: 'reply',
  request: { ...TARGET, title: 'The printer jams' },
  body: 'It still jams\\. \\*Again\\*',
  files: [{ name: 'test-page.png', size: 2048 }],
  leftOut: null,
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
      target: TARGET,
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
    await renderStep({ state: 'used', kind: 'request', target: null, leftOut: null });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Your mail was raised as a request' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Adiutor Tests' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it.each([
    ['unknown', { state: 'unknown' }, 'This link doesn’t work', 'Raise a request', '/requests/new'],
    [
      'expired',
      { state: 'expired', kind: 'request', target: null },
      'This link has expired',
      'Raise a request',
      '/requests/new',
    ],
    [
      'unavailable',
      { state: 'unavailable', kind: 'request' },
      'You can no longer raise this mail',
      'Go to Adiutor Tests',
      '/dashboard',
    ],
    [
      'needsMfa',
      { state: 'needsMfa', kind: 'request' },
      'Set up two-step verification first',
      'Set up two-step verification',
      '/account/security',
    ],
  ] satisfies [string, HeldMailView, string, string, string][])(
    'says why a %s link can’t raise the mail',
    async (_state, view, heading, label, href) => {
      await renderStep(view);

      expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
      expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
    },
  );

  it('says how long a link works once it has expired', async () => {
    await renderStep({ state: 'expired', kind: 'request', target: null });

    expect(screen.getByText(/A link to raise a mail works for 7 days\./)).toBeInTheDocument();
  });

  it.each([
    ['tooBig', 'The mail is larger than 25 MB, so it wasn’t read.'],
    ['empty', 'The mail has no text, and a request needs a few words.'],
    ['tooLong', 'The mail’s text is longer than a request’s may be.'],
    ['holdsEmail', 'The mail holds an email from Adiutor Tests with the links in it'],
  ] as const)('says why a mail that is %s can’t be raised', async (problem, reason) => {
    await renderStep({ state: 'problem', kind: 'request', problem, target: null });

    expect(
      screen.getByRole('heading', { level: 1, name: 'This mail can’t be raised' }),
    ).toBeInTheDocument();
    expect(screen.getByText(reason, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Raise a request' })).toHaveAttribute(
      'href',
      '/requests/new',
    );
  });

  it('shows the mail as the reply it would add to the request, with the button', async () => {
    await renderStep(USABLE_REPLY);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Add your mail to AD-12?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Adiutor Tests got a mail from your address on Dec 11, 2026, 9:04 AM. Check what the reply will say, then add it to the request.',
      ),
    ).toBeInTheDocument();
    // The request instead of a company and a title.
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Request',
      'Text',
      'File',
    ]);
    expect(screen.getByText('AD-12: The printer jams')).toBeInTheDocument();
    expect(screen.getByText('It still jams. *Again*')).toBeInTheDocument();
    expect(screen.getByText('test-page.png')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add the reply' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing is added until you press the button/)).toBeInTheDocument();
  });

  it('names the files left out of a reply', async () => {
    await renderStep({
      ...USABLE_REPLY,
      files: [],
      leftOut: { files: [{ name: 'tool.exe', reason: 'type' }], more: 0 },
    });

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('This file of the mail won’t be added:');
    expect(notice).toHaveTextContent('tool.exe: that kind of file can’t be attached.');
    expect(notice).not.toHaveTextContent('request’s page');
  });

  it('says which request the reply was added to, with the files left out', async () => {
    await renderStep({
      state: 'used',
      kind: 'reply',
      target: TARGET,
      leftOut: { files: [{ name: 'gone.pdf', reason: 'lost' }], more: 0 },
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Added to AD-12' })).toBeInTheDocument();
    expect(
      screen.getByText('Your reply is on the request’s page, where Adiutor Tests will see it.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the request' })).toHaveAttribute(
      'href',
      '/requests/12',
    );
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('This file of the mail wasn’t added:');
    expect(notice).toHaveTextContent('You can attach it on the request’s page.');
    expect(screen.queryByRole('button', { name: 'Add the reply' })).not.toBeInTheDocument();
  });

  it('says the reply was added when its request is gone', async () => {
    await renderStep({ state: 'used', kind: 'reply', target: null, leftOut: null });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Your mail was added to a request' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Adiutor Tests' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it.each([
    ['names its request', TARGET, 'Open the request', '/requests/12'],
    ['names no request', null, 'Go to Adiutor Tests', '/dashboard'],
  ] as const)(
    'says how long a link to add a reply works once it has expired, when it %s',
    async (_case, target, label, href) => {
      await renderStep({ state: 'expired', kind: 'reply', target });

      expect(
        screen.getByRole('heading', { level: 1, name: 'This link has expired' }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'A link to add a mail works for 7 days. You can still reply on the request’s page.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
    },
  );

  it('says a reply can no longer be added when its person’s access changed', async () => {
    await renderStep({ state: 'unavailable', kind: 'reply' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'You can no longer add this mail' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/the mail can’t be added to the request\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Adiutor Tests' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.queryByRole('button', { name: 'Add the reply' })).not.toBeInTheDocument();
  });

  it('asks for two-step verification before a reply is added', async () => {
    await renderStep({ state: 'needsMfa', kind: 'reply' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Set up two-step verification first' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/before you can reply to requests\. Set it up after signing in/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up two-step verification' })).toHaveAttribute(
      'href',
      '/account/security',
    );
  });

  it.each([
    ['tooBig', 'The mail is larger than 25 MB, so it wasn’t read. Reply on the request’s page'],
    ['empty', 'The mail has no text, and a reply needs a few words.'],
    ['tooLong', 'The mail’s text is longer than a reply’s may be.'],
    ['holdsEmail', 'The mail holds an email from Adiutor Tests with the links in it'],
  ] as const)('says why a reply that is %s can’t be added', async (problem, reason) => {
    await renderStep({ state: 'problem', kind: 'reply', problem, target: TARGET });

    expect(
      screen.getByRole('heading', { level: 1, name: 'This mail can’t be added' }),
    ).toBeInTheDocument();
    expect(screen.getByText(reason, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the request' })).toHaveAttribute(
      'href',
      '/requests/12',
    );
  });

  it('sends a reply that can’t be added home when it names no request', async () => {
    await renderStep({ state: 'problem', kind: 'reply', problem: 'empty', target: null });

    expect(screen.getByRole('link', { name: 'Go to Adiutor Tests' })).toHaveAttribute(
      'href',
      '/dashboard',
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
