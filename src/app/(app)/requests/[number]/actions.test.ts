/**
 * @file Tests for the actions that reply, add a note, edit a text, and
 * change a request's details, its custom fields, its assignees, its tags and its subscribers. A reply, a
 * note and an edit send the files uploaded for them by their IDs. The details action passes on what the form
 * started from, and refreshes the page also when a colleague changed the
 * same detail meanwhile, so the dialog starts from the request as it is when
 * it's opened again. The assignees, tags and subscribers actions add and
 * remove only what their dialog changed. The activity view's action
 * passes the menus' choice on and refreshes the page. Deleting a request or a
 * version sends a staff Admin without a recent confirmation to confirm first.
 * The services' own
 * rules are in `src/server/requests`.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  addNote,
  changeAssignees,
  changeRequestFields,
  changeRequestStatus,
  changeRequestTags,
  changeSubscribers,
  changeTime,
  deleteRequest,
  deleteRequestTextVersion,
  editReply,
  editRequestDescription,
  linkRequests,
  mergeRequest,
  replyToRequest,
  setActivityView,
  subscribe,
  unlinkRequests,
  unsubscribe,
  updateRequestDetails,
} from '@/server/requests';

import form from '../../../../../tests/ui/form';
import {
  changeAssigneesAction,
  changeFieldsAction,
  changeLinkAction,
  changeSubscribersAction,
  changeStatusAction,
  changeTimeAction,
  changeSubscriptionAction,
  changeTagsAction,
  deleteRequestAction,
  deleteVersionAction,
  editTextAction,
  mergeRequestAction,
  noteAction,
  replyAction,
  saveActivityViewAction,
  updateDetailsAction,
} from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect to ${url}`);
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/requests', () => ({
  addNote: vi.fn(),
  changeAssignees: vi.fn(),
  changeRequestFields: vi.fn(),
  changeRequestStatus: vi.fn(),
  changeRequestTags: vi.fn(),
  changeSubscribers: vi.fn(),
  changeTime: vi.fn(),
  deleteRequest: vi.fn(),
  deleteRequestTextVersion: vi.fn(),
  editReply: vi.fn(),
  editRequestDescription: vi.fn(),
  linkRequests: vi.fn(),
  mergeRequest: vi.fn(),
  replyToRequest: vi.fn(),
  setActivityView: vi.fn(),
  subscribe: vi.fn(),
  unlinkRequests: vi.fn(),
  unsubscribe: vi.fn(),
  updateRequestDetails: vi.fn(),
}));

/** The staff member editing the details. */
const support = { id: 'support-1' } as Awaited<ReturnType<typeof getActor>>;

/** The fields of the details form, as the page sends it. */
const DETAILS_FIELDS = {
  request: '142',
  title: 'The printer is broken',
  type: 'bug',
  priority: 'normal',
  was_title: 'The printr is broken',
  was_type: 'bug',
  was_priority: 'normal',
};

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(updateRequestDetails).mockReset();
  vi.mocked(getActor).mockResolvedValue(support);
});

describe('replyAction', () => {
  it('sends the reply with the files uploaded for it, and refreshes the page', async () => {
    const sent = form({ request: '142', body: 'The log is attached.' });
    sent.append('attachment', 'attachment-1');
    sent.append('attachment', 'attachment-2');

    const result = await replyAction(null, sent);

    expect(replyToRequest).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, support, {
      request: '142',
      body: 'The log is attached.',
      status: '',
      attachments: ['attachment-1', 'attachment-2'],
    });
    expect(result).toMatchObject({ ok: true });
    expect(refresh).toHaveBeenCalled();
  });
});

describe('noteAction', () => {
  it('adds the note with the files uploaded for it, and refreshes the page', async () => {
    const sent = form({ request: '142', body: 'Driver notes attached.' });
    sent.append('attachment', 'attachment-1');

    const result = await noteAction(null, sent);

    expect(addNote).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, support, {
      request: '142',
      body: 'Driver notes attached.',
      attachments: ['attachment-1'],
    });
    expect(result).toMatchObject({ ok: true });
    expect(refresh).toHaveBeenCalled();
  });
});

describe('editTextAction', () => {
  it('edits a reply with the files added to it, and says how many were', async () => {
    vi.mocked(editReply).mockResolvedValue({ changed: true, attached: 2 });
    const sent = form({ request: '142', entry: 'reply-1', text: 'On it.', edits: '1' });
    sent.append('attachment', 'attachment-1');
    sent.append('attachment', 'attachment-2');

    const result = await editTextAction(null, sent);

    expect(editReply).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, support, {
      request: '142',
      entry: 'reply-1',
      text: 'On it.',
      edits: 1,
      attachments: ['attachment-1', 'attachment-2'],
    });
    expect(result).toEqual({ ok: true, message: 'Saved, with 2 files added.' });
    expect(refresh).toHaveBeenCalled();
  });

  it('edits the description, and says when nothing changed', async () => {
    vi.mocked(editRequestDescription).mockResolvedValue({ changed: false, attached: 0 });

    const result = await editTextAction(
      null,
      form({ request: '142', entry: '', text: 'Same.', edits: '0' }),
    );

    expect(editRequestDescription).toHaveBeenCalledExactlyOnceWith(
      { name: 'app context' },
      support,
      { request: '142', text: 'Same.', edits: 0, attachments: [] },
    );
    expect(result).toEqual({ ok: true, message: 'Nothing changed.' });
  });
});

describe('changeFieldsAction', () => {
  beforeEach(() => {
    vi.mocked(changeRequestFields).mockReset();
  });

  it('sends each field the dialog showed with the value it started from', async () => {
    vi.mocked(changeRequestFields).mockResolvedValue({ changed: 2 });
    const sent = form({
      request: '142',
      'was.version': '2.1',
      'field.version': '2.2',
      'was.environment': 'production',
      'field.environment': '-',
      'was.systems': 'web',
      'was.regions': '',
    });
    sent.append('field.regions', 'eu');
    sent.append('field.regions', 'us');

    expect(await changeFieldsAction(null, sent)).toEqual({ ok: true, message: 'Fields saved.' });

    expect(changeRequestFields).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, support, {
      request: '142',
      values: {
        version: { was: '2.1', to: '2.2' },
        // "Not filled in" goes as it's sent: the service, which knows the field's kind, reads it.
        // A choice of several with nothing chosen sends nothing, so it's cleared.
        environment: { was: 'production', to: '-' },
        systems: { was: 'web', to: null },
        regions: { was: '', to: ['eu', 'us'] },
      },
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('keeps a key such as __proto__ a key of its own, for the service to refuse', async () => {
    vi.mocked(changeRequestFields).mockResolvedValue({ changed: 0 });

    await changeFieldsAction(null, form({ request: '142', 'was.__proto__': '' }));

    const { values } = defined(vi.mocked(changeRequestFields).mock.calls.at(-1), 'the call')[2];
    expect(Object.keys(values)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
  });

  it('refreshes the page when a field changed meanwhile, and says so', async () => {
    vi.mocked(changeRequestFields).mockRejectedValue(
      new ServiceError('conflict', 'errors.fields.changed', { field: 'Version' }),
    );

    expect(await changeFieldsAction(null, form({ request: '142', 'was.version': '2.1' }))).toEqual({
      ok: false,
      message: 'Someone changed Version meanwhile. Look at it again, then make your change.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('updateDetailsAction', () => {
  it('saves the details with what the form started from, and refreshes the page', async () => {
    vi.mocked(updateRequestDetails).mockResolvedValue({ changed: 1 });

    expect(await updateDetailsAction(null, form(DETAILS_FIELDS))).toEqual({
      ok: true,
      message: 'Details saved.',
    });

    expect(updateRequestDetails).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      title: 'The printer is broken',
      type: 'bug',
      priority: 'normal',
      was: { title: 'The printr is broken', type: 'bug', priority: 'normal' },
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing was changed', async () => {
    vi.mocked(updateRequestDetails).mockResolvedValue({ changed: 0 });

    expect(await updateDetailsAction(null, form(DETAILS_FIELDS))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });

  it('shows the request as it is now when a colleague changed the same detail meanwhile', async () => {
    vi.mocked(updateRequestDetails).mockRejectedValue(
      new ServiceError('conflict', 'errors.requests.detailsChanged'),
    );

    expect(await updateDetailsAction(null, form(DETAILS_FIELDS))).toEqual({
      ok: false,
      message: 'This request’s details changed in the meantime. Check them and try again.',
    });

    // Or the dialog would start from the same details again, and be refused again.
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('leaves the page as it is for any other refusal', async () => {
    vi.mocked(updateRequestDetails).mockRejectedValue(
      new ServiceError('forbidden', 'errors.forbidden'),
    );

    expect(await updateDetailsAction(null, form(DETAILS_FIELDS))).toMatchObject({ ok: false });

    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeAssigneesAction', () => {
  /**
   * Builds a form from its fields, each sent once per value.
   *
   * @param fields - The fields and their values.
   * @returns The form data.
   */
  const assigneesForm = (fields: Record<string, string[]>) => {
    const data = new FormData();
    data.set('request', '142');
    Object.entries(fields).forEach(([name, values]) =>
      values.forEach((value) => data.append(name, value)),
    );
    return data;
  };

  beforeEach(() => {
    vi.mocked(changeAssignees).mockReset();
  });

  it('adds who was ticked and removes who was unticked, leaving the rest alone', async () => {
    vi.mocked(changeAssignees).mockResolvedValue({ added: 1, removed: 1 });

    expect(
      await changeAssigneesAction(
        null,
        assigneesForm({ assignee: ['kept', 'new'], was_assignee: ['kept', 'gone'] }),
      ),
    ).toEqual({ ok: true, message: 'Assignees saved.' });

    expect(changeAssignees).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      add: ['new'],
      remove: ['gone'],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('adds whoever "Assign to me" sends', async () => {
    vi.mocked(changeAssignees).mockResolvedValue({ added: 1, removed: 0 });

    await changeAssigneesAction(null, assigneesForm({ add: [support.id] }));

    expect(changeAssignees).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      add: [support.id],
      remove: [],
    });
  });

  it('says so when nothing changed', async () => {
    vi.mocked(changeAssignees).mockResolvedValue({ added: 0, removed: 0 });

    expect(await changeAssigneesAction(null, assigneesForm({}))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });
});

/**
 * Builds a form for request 142 from its fields, each sent once per value.
 *
 * @param fields - The fields and their values.
 * @returns The form data.
 */
function formOf(fields: Record<string, string[]>): FormData {
  const data = new FormData();
  data.set('request', '142');
  Object.entries(fields).forEach(([name, values]) =>
    values.forEach((value) => data.append(name, value)),
  );
  return data;
}

describe('changeLinkAction', () => {
  beforeEach(() => {
    vi.mocked(linkRequests).mockReset();
    vi.mocked(unlinkRequests).mockReset();
  });

  it('links the request to the one typed, and says when they were linked already', async () => {
    vi.mocked(linkRequests).mockResolvedValueOnce({ changed: true, number: 12 });
    vi.mocked(linkRequests).mockResolvedValueOnce({ changed: false, number: 12 });

    expect(await changeLinkAction(null, formOf({ other: ['AD-12'], link: ['yes'] }))).toEqual({
      ok: true,
      message: 'Request linked.',
    });
    expect(await changeLinkAction(null, formOf({ other: ['12'] }))).toEqual({
      ok: true,
      message: 'These requests were linked already.',
    });
    expect(linkRequests).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      other: 'AD-12',
    });
    expect(unlinkRequests).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('removes the link when asked to', async () => {
    vi.mocked(unlinkRequests).mockResolvedValue({ changed: true, number: 12 });

    expect(await changeLinkAction(null, formOf({ other: ['12'], link: ['no'] }))).toEqual({
      ok: true,
      message: 'Link removed.',
    });
    expect(unlinkRequests).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      other: '12',
    });
    expect(linkRequests).not.toHaveBeenCalled();
  });

  it('shows why the service refused', async () => {
    vi.mocked(linkRequests).mockRejectedValue(new ServiceError('invalid', 'errors.links.self'));

    expect(await changeLinkAction(null, formOf({ other: ['142'] }))).toEqual({
      ok: false,
      message: 'A request can’t be linked to itself. Enter the number of another request.',
    });
  });
});

describe('mergeRequestAction', () => {
  beforeEach(() => {
    vi.mocked(mergeRequest).mockReset();
  });

  it('merges the request into the one typed', async () => {
    vi.mocked(mergeRequest).mockResolvedValue({ number: 12 });

    expect(await mergeRequestAction(null, formOf({ into: ['AD-12'] }))).toEqual({
      ok: true,
      message: 'Request merged.',
    });
    expect(mergeRequest).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      into: 'AD-12',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('shows why the service refused', async () => {
    vi.mocked(mergeRequest).mockRejectedValue(new ServiceError('invalid', 'errors.merge.closed'));

    expect(await mergeRequestAction(null, formOf({ into: ['12'] }))).toEqual({
      ok: false,
      message: 'This request is done or cancelled by now, so it can’t be merged. Reopen it first.',
    });
  });
});

describe('changeTagsAction', () => {
  beforeEach(() => {
    vi.mocked(changeRequestTags).mockReset();
  });

  it('adds the tags chosen since it opened and removes those taken off, leaving the rest alone', async () => {
    vi.mocked(changeRequestTags).mockResolvedValue({ added: 1, removed: 1 });

    expect(
      await changeTagsAction(null, formOf({ tag: ['kept', 'new'], was_tag: ['kept', 'gone'] })),
    ).toEqual({ ok: true, message: 'Tags saved.' });

    expect(changeRequestTags).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      add: ['new'],
      remove: ['gone'],
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('takes every tag off when none is chosen, and says so when nothing changed', async () => {
    vi.mocked(changeRequestTags).mockResolvedValue({ added: 0, removed: 0 });

    expect(await changeTagsAction(null, formOf({ was_tag: ['gone'] }))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
    expect(changeRequestTags).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      add: [],
      remove: ['gone'],
    });
  });

  it('shows why the service refused', async () => {
    vi.mocked(changeRequestTags).mockRejectedValue(
      new ServiceError('invalid', 'errors.tags.unavailable'),
    );

    expect(await changeTagsAction(null, formOf({ tag: ['old'] }))).toMatchObject({ ok: false });
  });
});

describe('changeSubscriptionAction', () => {
  beforeEach(() => {
    vi.mocked(subscribe).mockReset().mockResolvedValue({ subscribed: true });
    vi.mocked(unsubscribe).mockReset().mockResolvedValue({ unsubscribed: true });
  });

  it('subscribes whoever pressed Subscribe, and says so', async () => {
    expect(await changeSubscriptionAction(null, formOf({ subscribe: ['yes'] }))).toEqual({
      ok: true,
      message: 'You’re subscribed to this request.',
    });

    expect(subscribe).toHaveBeenCalledWith({ name: 'app context' }, support, { request: '142' });
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('unsubscribes whoever pressed Unsubscribe, and says so', async () => {
    expect(await changeSubscriptionAction(null, formOf({ subscribe: ['no'] }))).toEqual({
      ok: true,
      message: 'You’re no longer subscribed to this request.',
    });

    expect(unsubscribe).toHaveBeenCalledWith({ name: 'app context' }, support, { request: '142' });
    expect(subscribe).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why when it is refused, and leaves the page as it is', async () => {
    vi.mocked(subscribe).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await changeSubscriptionAction(null, formOf({ subscribe: ['yes'] }))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });

    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeSubscribersAction', () => {
  beforeEach(() => {
    vi.mocked(changeSubscribers).mockReset();
  });

  it('subscribes who was ticked and unsubscribes who was unticked, leaving the rest alone', async () => {
    vi.mocked(changeSubscribers).mockResolvedValue({ added: 1, removed: 1 });

    expect(
      await changeSubscribersAction(
        null,
        formOf({ subscriber: ['kept', 'new'], was_subscriber: ['kept', 'gone'] }),
      ),
    ).toEqual({ ok: true, message: 'Subscribers saved.' });

    expect(changeSubscribers).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      add: ['new'],
      remove: ['gone'],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing changed', async () => {
    vi.mocked(changeSubscribers).mockResolvedValue({ added: 0, removed: 0 });

    expect(await changeSubscribersAction(null, formOf({}))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });

  it('says who can’t be subscribed when the service refuses someone', async () => {
    vi.mocked(changeSubscribers).mockRejectedValue(
      new ServiceError('invalid', 'errors.requests.notSubscribable'),
    );

    expect(await changeSubscribersAction(null, formOf({ subscriber: ['gone'] }))).toEqual({
      ok: false,
      message:
        'Only active people who can read this request can be subscribed. Check who you chose and try again.',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('saveActivityViewAction', () => {
  it('saves what the menus chose and refreshes the page, without a message', async () => {
    vi.mocked(setActivityView).mockResolvedValue({ order: 'newest', groups: ['replies'] });

    expect(await saveActivityViewAction({ order: 'newest', groups: ['replies'] })).toEqual({
      ok: true,
    });
    expect(setActivityView).toHaveBeenCalledWith({ name: 'app context' }, support, {
      order: 'newest',
      groups: ['replies'],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why when the service refuses, and refreshes nothing', async () => {
    vi.mocked(setActivityView).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await saveActivityViewAction({ order: 'newest' })).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeStatusAction', () => {
  /** The fields of a status change: done, from what the page showed. */
  const STATUS_FIELDS = { request: '142', status: 'done', from: 'in_progress' };

  it('sends the status the page showed and refreshes the page', async () => {
    vi.mocked(changeRequestStatus).mockResolvedValue({
      changed: true,
      reopened: false,
      status: 'done',
    });

    expect(await changeStatusAction(null, form(STATUS_FIELDS))).toMatchObject({ ok: true });
    expect(changeRequestStatus).toHaveBeenCalledWith({ name: 'app context' }, support, {
      request: '142',
      status: 'done',
      from: 'in_progress',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes the page and says why when a colleague changed the status first', async () => {
    vi.mocked(changeRequestStatus).mockRejectedValue(
      new ServiceError('conflict', 'errors.requests.statusChanged'),
    );

    expect(await changeStatusAction(null, form(STATUS_FIELDS))).toEqual({
      ok: false,
      message: 'This request’s status changed in the meantime. Check it and try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes nothing when the service refuses for another reason', async () => {
    vi.mocked(changeRequestStatus).mockRejectedValue(
      new ServiceError('forbidden', 'errors.forbidden'),
    );

    expect(await changeStatusAction(null, form(STATUS_FIELDS))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTimeAction', () => {
  it('refreshes the page and tells the dialog to close when a colleague changed the time first', async () => {
    vi.mocked(changeTime).mockRejectedValue(new ServiceError('conflict', 'errors.time.changed'));

    expect(
      await changeTimeAction(null, form({ request: '142', time: 'time-1', version: '2' })),
    ).toEqual({
      ok: false,
      message:
        'Someone changed or removed this time in the meantime. Close this dialog to see it, then try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('deleteRequestAction', () => {
  it('deletes the request and says so', async () => {
    vi.mocked(deleteRequest).mockResolvedValue({ number: 142 });

    await expect(
      deleteRequestAction(null, form({ request: '142', confirmNumber: 'AD-142' })),
    ).resolves.toEqual({ ok: true, message: 'Request deleted.' });

    expect(deleteRequest).toHaveBeenCalledWith(expect.anything(), support, {
      request: '142',
      confirmNumber: 'AD-142',
    });
  });

  it('says why it was refused, and stays', async () => {
    vi.mocked(deleteRequest).mockRejectedValue(
      new ServiceError('invalid', 'errors.deletion.wrongNumber'),
    );

    await expect(
      deleteRequestAction(null, form({ request: '142', confirmNumber: '1' })),
    ).resolves.toEqual({
      ok: false,
      message: "That isn't this request's number. Check it and try again.",
    });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('sends whoever must confirm it’s them to do that first, and back', async () => {
    vi.mocked(deleteRequest).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.deletion.confirmationRequired'),
    );

    await expect(
      deleteRequestAction(null, form({ request: '142', confirmNumber: '142' })),
    ).rejects.toThrow(/redirect to .*%2Frequests%2F142/);
  });
});

describe('deleteVersionAction', () => {
  it('deletes the version and refreshes the page', async () => {
    vi.mocked(deleteRequestTextVersion).mockResolvedValue();

    await expect(
      deleteVersionAction(null, form({ request: '142', version: 'version-1' })),
    ).resolves.toEqual({ ok: true, message: 'Earlier version deleted.' });

    expect(deleteRequestTextVersion).toHaveBeenCalledWith(expect.anything(), support, {
      request: '142',
      version: 'version-1',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('refreshes the page also when a colleague deleted it meanwhile', async () => {
    vi.mocked(deleteRequestTextVersion).mockRejectedValue(
      new ServiceError('conflict', 'errors.deletion.versionGone'),
    );

    await expect(
      deleteVersionAction(null, form({ request: '142', version: 'version-1' })),
    ).resolves.toEqual({ ok: false, message: 'This version was already deleted.' });
    expect(refresh).toHaveBeenCalled();
  });
});
