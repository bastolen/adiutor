/**
 * @file Integration tests for what a webhook is told about a request: every
 * kind of event as it's read when it's sent, in the order of the request's
 * history, people by the names the page gives them (their side's once an
 * account is gone), mentions by name, and nothing that's no longer there.
 * The request's priority only for a webhook that chose changes of it.
 * Logged time as each change left it, and nothing of it while logging time
 * is off. Tags by their names as they are now, and the request's tags only
 * for a webhook that chose them. Custom fields' changes with typed values,
 * the staff's own fields too, options by their names as they are now, and
 * the request's fields only for a webhook that chose them. Links by the
 * other request's number and title as they are now. Never an email address, a user ID or who did something while
 * signed in as someone else.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { requestFieldOption, requestMention, tag, user } from '@/db/schema';
import { storedMentionMarker } from '@/lib/requests';
import { WEBHOOK_EVENTS } from '@/lib/webhooks';

import {
  createCompany,
  createStaffSettings,
  createUser,
  memberActor,
  saveSettings,
  staffActor,
  storeField,
  storeTag,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { linkRequests, unlinkRequests } from './links';
import mergeRequest from './merge';
import rateRequest from './ratings';
import { readWebhookNews } from './read-webhook-news';
import changeRequestFields from './request-fields';
import changeRequestTags from './request-tags';
import {
  ctx,
  db,
  entriesOf,
  logTestTime,
  storeEntry,
  storeRequest,
  TIME_DAY,
  timeOn,
} from './test-helpers';
import { changeTime, removeTime } from './time';

let company: Awaited<ReturnType<typeof createCompany>>;
let pat: string;
let sam: string;

beforeEach(async () => {
  await createStaffSettings(db, 'Adiutor Tests Support');
  company = await createCompany(db, { name: 'Adiutor Tests Client' });
  pat = await createUser(db, 'pat.client@adiutor.test');
  sam = await createUser(db, 'sam.support@adiutor.test');
  await db.update(user).set({ name: 'Pat Client' }).where(eq(user.id, pat));
  await db.update(user).set({ name: 'Sam Support' }).where(eq(user.id, sam));
});

/**
 * A staff member with a name, as an actor.
 *
 * @param role - Their staff role.
 * @param name - Their name.
 * @returns The actor.
 */
async function namedStaff(role: 'platform_admin' | 'support', name: string): Promise<Actor> {
  const actor = await staffActor(db, role);
  await db.update(user).set({ name }).where(eq(user.id, actor.id));
  return actor;
}

/**
 * The `time` entries of a request's history, oldest first.
 *
 * @param requestId - The request.
 * @returns Their IDs.
 */
async function timeEntriesOf(requestId: string): Promise<string[]> {
  return (await entriesOf(requestId)).flatMap(({ id, kind }) => (kind === 'time' ? [id] : []));
}

describe('readWebhookNews', () => {
  it('tells of a request raised, with its description and who raised it', async () => {
    const raised = await storeRequest(company.id, {
      title: 'The printer is broken',
      description: 'It prints **blank** pages.',
      createdBy: pat,
      priority: 'high',
    });

    const news = await readWebhookNews(
      db,
      raised.id,
      [{ event: 'raised', entryId: null }],
      WEBHOOK_EVENTS,
    );

    expect(news).toEqual({
      request: {
        id: raised.id,
        number: raised.number,
        reference: `AD-${raised.number}`,
        title: 'The printer is broken',
        status: 'open',
        type: { key: 'bug', name: 'Bug' },
        priority: 'high',
        tags: [],
        fields: {},
        company: { id: company.id, name: 'Adiutor Tests Client' },
        path: `/requests/AD-${raised.number}`,
        raisedAt: raised.createdAt,
        lastActivityAt: raised.lastActivityAt,
      },
      events: [
        {
          type: 'raised',
          via: null,
          id: raised.id,
          at: raised.createdAt,
          by: { name: 'Pat Client', side: 'company' },
          text: { format: 'markdown', text: 'It prints **blank** pages.' },
        },
      ],
    });
  });

  it('tells of an internal request, which has no company (decision 0048)', async () => {
    const raised = await storeRequest(null, { title: 'Renew the certificates', createdBy: sam });

    const news = await readWebhookNews(
      db,
      raised.id,
      [{ event: 'raised', entryId: null }],
      WEBHOOK_EVENTS,
    );

    expect(news?.request.company).toBeNull();
    expect(news?.events).toEqual([
      expect.objectContaining({
        type: 'raised',
        via: null,
        by: { name: 'Sam Support', side: 'staff' },
      }),
    ]);
  });

  it('tells the request’s priority only to a webhook that chose changes of it (decision 0046)', async () => {
    const { id } = await storeRequest(company.id, { createdBy: pat, priority: 'high' });
    const raised = [{ event: 'raised' as const, entryId: null }];

    const withoutDetails = await readWebhookNews(db, id, raised, ['raised', 'reply', 'note']);
    const withDetails = await readWebhookNews(db, id, raised, ['raised', 'details']);

    // Priorities are only for the staff: a webhook that didn't choose them may send to a company.
    expect(withoutDetails?.request).not.toHaveProperty('priority');
    expect(JSON.stringify(withoutDetails)).not.toContain('priority');
    expect(withDetails?.request.priority).toBe('high');
  });

  it('tells each event in the order of the history, opening the page at the first', async () => {
    const { id, number } = await storeRequest(company.id);
    const status = await storeEntry(id, {
      kind: 'status',
      authorId: sam,
      authorSide: 'staff',
      fromValue: 'in_progress',
      toValue: 'proposed',
    });
    const reply = await storeEntry(id, {
      authorId: sam,
      authorSide: 'staff',
      body: 'Fixed it.',
    });
    const note = await storeEntry(id, {
      kind: 'note',
      authorId: sam,
      authorSide: 'staff',
      body: 'The toner was empty.',
    });
    const assigned = await storeEntry(id, {
      kind: 'assignee',
      authorId: sam,
      authorSide: 'staff',
      toValue: 'assigned',
      subjectUserId: sam,
    });
    const title = await storeEntry(id, {
      kind: 'title',
      authorId: sam,
      authorSide: 'staff',
      fromValue: 'Printer',
      toValue: 'The printer is broken',
    });
    const type = await storeEntry(id, {
      kind: 'type',
      authorId: sam,
      authorSide: 'staff',
      fromValue: 'bug',
      toValue: 'hotfix',
    });
    const priority = await storeEntry(id, {
      kind: 'priority',
      authorId: sam,
      authorSide: 'staff',
      fromValue: 'normal',
      toValue: 'high',
    });

    // Queued in another order than they happened in.
    const news = await readWebhookNews(
      db,
      id,
      [
        { event: 'details', entryId: priority.id },
        { event: 'reply', entryId: reply.id },
        { event: 'status', entryId: status.id },
        { event: 'note', entryId: note.id },
        { event: 'assignee', entryId: assigned.id },
        { event: 'details', entryId: title.id },
        { event: 'details', entryId: type.id },
      ],
      WEBHOOK_EVENTS,
    );

    const staff = { name: 'Sam Support', side: 'staff' };
    expect(news?.request.path).toBe(`/requests/AD-${number}?entry=${status.id}#entry-${status.id}`);
    expect(news?.events).toEqual([
      {
        type: 'status',
        via: null,
        id: status.id,
        at: status.createdAt,
        by: staff,
        from: 'in_progress',
        to: 'proposed',
      },
      {
        type: 'reply',
        via: null,
        id: reply.id,
        at: reply.createdAt,
        by: staff,
        text: { format: 'markdown', text: 'Fixed it.' },
      },
      {
        type: 'note',
        via: null,
        id: note.id,
        at: note.createdAt,
        by: staff,
        text: { format: 'markdown', text: 'The toner was empty.' },
      },
      {
        type: 'assignee',
        via: null,
        id: assigned.id,
        at: assigned.createdAt,
        by: staff,
        change: 'assigned',
        person: 'Sam Support',
      },
      {
        type: 'details',
        via: null,
        id: title.id,
        at: title.createdAt,
        by: staff,
        field: 'title',
        from: 'Printer',
        to: 'The printer is broken',
      },
      {
        type: 'details',
        via: null,
        id: type.id,
        at: type.createdAt,
        by: staff,
        field: 'type',
        from: { key: 'bug', name: 'Bug' },
        to: { key: 'hotfix', name: 'Hotfix' },
      },
      {
        type: 'details',
        via: null,
        id: priority.id,
        at: priority.createdAt,
        by: staff,
        field: 'priority',
        from: 'normal',
        to: 'high',
      },
    ]);
  });

  it('names people as the page does: by their side once their account is gone, and mentions by name', async () => {
    const { id } = await storeRequest(company.id);
    const gone = await createUser(db, 'gone@adiutor.test');
    const mentionOfSam = await db
      .insert(requestMention)
      .values({ requestId: id, userId: sam, side: 'staff' })
      .returning({ id: requestMention.id });
    const mentionOfGone = await db
      .insert(requestMention)
      .values({ requestId: id, userId: gone, side: 'company' })
      .returning({ id: requestMention.id });
    const reply = await storeEntry(id, {
      authorId: gone,
      body: `Thanks ${storedMentionMarker(mentionOfSam[0]?.id ?? '')}, and ${storedMentionMarker(mentionOfGone[0]?.id ?? '')}.`,
    });
    const unassigned = await storeEntry(id, {
      kind: 'assignee',
      authorSide: 'staff',
      toValue: 'unassigned',
      subjectUserId: gone,
    });
    await db.delete(user).where(eq(user.id, gone));

    const news = await readWebhookNews(
      db,
      id,
      [
        { event: 'reply', entryId: reply.id },
        { event: 'assignee', entryId: unassigned.id },
      ],
      WEBHOOK_EVENTS,
    );

    expect(news?.events).toEqual([
      expect.objectContaining({
        by: { name: 'Adiutor Tests Client', side: 'company' },
        text: { format: 'markdown', text: 'Thanks @Sam Support, and @Adiutor Tests Client.' },
      }),
      expect.objectContaining({
        // Taken off by nobody in particular, shown as the staff; about an account that's gone.
        by: { name: 'Adiutor Tests Support', side: 'staff' },
        change: 'unassigned',
        person: null,
      }),
    ]);
  });

  it('tells nothing of who was signed in as whom, and holds no address or user ID', async () => {
    const { id } = await storeRequest(company.id, { createdBy: pat });
    const reply = await storeEntry(id, {
      authorId: pat,
      body: 'Sent while a staff member was signed in as Pat.',
      signedInAs: true,
      signedInAsStaffId: sam,
    });

    const news = await readWebhookNews(
      db,
      id,
      [
        { event: 'raised', entryId: null },
        { event: 'reply', entryId: reply.id },
      ],
      WEBHOOK_EVENTS,
    );

    const json = JSON.stringify(news);
    expect(json).not.toContain('@adiutor.test');
    expect(json).not.toContain(pat);
    expect(json).not.toContain(sam);
    expect(json).not.toMatch(/signedInAs|staffId/i);
    expect(news?.events[1]).toMatchObject({ by: { name: 'Pat Client', side: 'company' } });
  });

  it('tells of time logged, changed and removed, each as its change left it (decision 0066)', async () => {
    await timeOn(15);
    const ann = await namedStaff('platform_admin', 'Ann Admin');
    const worker = await namedStaff('support', 'Sam Support');
    const { id, number } = await storeRequest(company.id);
    const logged = await logTestTime(ann, String(number), {
      worker: worker.id,
      hours: '1',
      minutes: '10',
      description: 'Replaced the toner.',
    });
    await changeTime(ctx, ann, {
      request: String(number),
      time: logged.id,
      version: 1,
      worker: '',
      day: TIME_DAY,
      hours: '0',
      minutes: '20',
      description: 'Checked the toner.',
      counts: false,
      shown: true,
    });
    await removeTime(ctx, ann, { request: String(number), time: logged.id, version: 2 });
    const [first, second, third] = await timeEntriesOf(id);

    const news = await readWebhookNews(
      db,
      id,
      [third, first, second].map((entryId) => ({ event: 'time' as const, entryId: entryId ?? '' })),
      ['time'],
    );

    const by = { name: 'Ann Admin', side: 'staff' };
    const time = {
      id: logged.id,
      worker: 'Sam Support',
      day: TIME_DAY,
      rounding: 15,
    };
    expect(news?.request.path).toBe(`/requests/AD-${number}?entry=${first}#entry-${first}`);
    expect(news?.events).toEqual([
      {
        type: 'time',
        via: null,
        id: first,
        at: expect.any(Date),
        by,
        change: 'logged',
        time: {
          ...time,
          version: 1,
          minutes: 70,
          roundedMinutes: 75,
          counts: true,
          shown: false,
          description: 'Replaced the toner.',
        },
      },
      {
        type: 'time',
        via: null,
        id: second,
        at: expect.any(Date),
        by,
        change: 'changed',
        time: {
          ...time,
          version: 2,
          minutes: 20,
          roundedMinutes: 30,
          counts: false,
          shown: true,
          description: 'Checked the toner.',
        },
      },
      {
        type: 'time',
        via: null,
        id: third,
        at: expect.any(Date),
        by,
        // A removal tells the time as it was when it was removed.
        change: 'removed',
        time: {
          ...time,
          version: 3,
          minutes: 20,
          roundedMinutes: 30,
          counts: false,
          shown: true,
          description: 'Checked the toner.',
        },
      },
    ]);
    // People by name only: no address and no user ID, of the worker or of who logged it.
    const json = JSON.stringify(news);
    expect(json).not.toContain('@adiutor.test');
    expect(json).not.toContain(ann.id);
    expect(json).not.toContain(worker.id);
  });

  it('names the worker of logged time as nobody once their account is gone', async () => {
    await timeOn();
    const ann = await namedStaff('platform_admin', 'Ann Admin');
    const worker = await namedStaff('support', 'Sam Support');
    const { id, number } = await storeRequest(company.id);
    await logTestTime(ann, String(number), { worker: worker.id });
    await db.delete(user).where(eq(user.id, worker.id));
    const [entryId = ''] = await timeEntriesOf(id);

    const news = await readWebhookNews(db, id, [{ event: 'time', entryId }], ['time']);

    expect(news?.events).toEqual([
      expect.objectContaining({ by: { name: 'Ann Admin', side: 'staff' } }),
    ]);
    expect(news?.events[0]).toMatchObject({ time: { worker: null } });
  });

  it('tells nothing of logged time while logging time is turned off', async () => {
    await timeOn();
    const ann = await namedStaff('platform_admin', 'Ann Admin');
    const { id, number } = await storeRequest(company.id);
    await logTestTime(ann, String(number));
    const [entryId = ''] = await timeEntriesOf(id);
    const reply = await storeEntry(id, { authorId: pat, body: 'Thanks!' });
    await saveSettings(db, { 'hours.enabled': false });

    const timeOnly = await readWebhookNews(db, id, [{ event: 'time', entryId }], WEBHOOK_EVENTS);
    const withReply = await readWebhookNews(
      db,
      id,
      [
        { event: 'time', entryId },
        { event: 'reply', entryId: reply.id },
      ],
      WEBHOOK_EVENTS,
    );

    expect(timeOnly).toBeNull();
    expect(withReply?.events).toEqual([
      expect.objectContaining({ type: 'reply', via: null, id: reply.id }),
    ]);
  });

  it('tells of tags put on and taken off by their names as they are now (decision 0073)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    const { id } = await storeRequest(company.id, { createdBy: pat });
    const billing = await storeTag(db, { key: 'billing', name: 'Billing' });
    await storeTag(db, { key: 'urgent', name: 'Urgent fix' });
    await storeTag(db, { key: 'onboarding', name: 'Onboarding' });
    await changeRequestTags(ctx, ann, { request: id, add: ['billing', 'urgent'], remove: [] });
    await changeRequestTags(ctx, ann, { request: id, add: ['onboarding'], remove: ['urgent'] });
    await db.update(tag).set({ name: 'Invoices' }).where(eq(tag.id, billing.id));
    const entries = (await entriesOf(id)).flatMap(({ id: entryId, kind }) =>
      kind === 'tags' ? [entryId] : [],
    );
    const queued = entries.map((entryId) => ({ event: 'tags' as const, entryId }));

    const news = await readWebhookNews(db, id, queued, ['tags']);

    const by = { name: 'Ann Support', side: 'staff' };
    expect(news?.events).toEqual([
      expect.objectContaining({
        type: 'tags',
        via: null,
        by,
        change: 'added',
        tag: { key: 'billing', name: 'Invoices' },
      }),
      expect.objectContaining({
        type: 'tags',
        via: null,
        by,
        change: 'added',
        tag: { key: 'urgent', name: 'Urgent fix' },
      }),
      expect.objectContaining({
        type: 'tags',
        via: null,
        by,
        change: 'added',
        tag: { key: 'onboarding', name: 'Onboarding' },
      }),
      expect.objectContaining({
        type: 'tags',
        via: null,
        by,
        change: 'removed',
        tag: { key: 'urgent', name: 'Urgent fix' },
      }),
    ]);
    // The request's tags as they are now, sorted by name.
    expect(news?.request.tags).toEqual([
      { key: 'billing', name: 'Invoices' },
      { key: 'onboarding', name: 'Onboarding' },
    ]);
  });

  it('tells the request’s tags only to a webhook that chose tags (decision 0073)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    const { id } = await storeRequest(company.id, { createdBy: pat });
    await storeTag(db, { key: 'billing', name: 'Billing' });
    await changeRequestTags(ctx, ann, { request: id, add: ['billing'], remove: [] });
    const raised = [{ event: 'raised' as const, entryId: null }];

    const withoutTags = await readWebhookNews(db, id, raised, ['raised', 'details']);
    const withTags = await readWebhookNews(db, id, raised, ['raised', 'tags']);

    // Tags are only for the staff: a webhook that didn't choose them may send to a company.
    expect(withoutTags?.request).not.toHaveProperty('tags');
    expect(JSON.stringify(withoutTags)).not.toContain('billing');
    expect(withTags?.request.tags).toEqual([{ key: 'billing', name: 'Billing' }]);
  });

  it('tells of every field changed with typed values, the staff’s own too (decision 0078)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    const client = await memberActor(db, company.id, 'client');
    await db.update(user).set({ name: 'Cleo Client' }).where(eq(user.id, client.id));
    await storeField(db);
    await storeField(db, { key: 'estimate', name: 'Estimate', kind: 'number', filledBy: 'staff' });
    await storeField(db, { key: 'go_live', name: 'Go-live', kind: 'date' });
    await storeField(db, { key: 'urgent', name: 'Urgent', kind: 'yes_no' });
    await storeField(db, { key: 'apps', name: 'Apps', kind: 'choice', multiple: true }, [
      'Web',
      'Mobile',
    ]);
    const { id } = await storeRequest(company.id, { createdBy: pat });
    await changeRequestFields(ctx, client, {
      request: id,
      values: { order_number: { was: null, to: 'PO-1001' }, apps: { was: null, to: ['web'] } },
    });
    await changeRequestFields(ctx, ann, {
      request: id,
      values: {
        order_number: { was: 'PO-1001', to: '' },
        estimate: { was: null, to: '123456789012345.1234' },
        go_live: { was: null, to: '2026-12-24' },
        urgent: { was: null, to: 'false' },
        apps: { was: 'web', to: ['mobile', 'web'] },
      },
    });
    // Options are named as they are now.
    await db
      .update(requestFieldOption)
      .set({ name: 'Browser' })
      .where(eq(requestFieldOption.key, 'web'));
    const queued = (await entriesOf(id)).flatMap(({ id: entryId, kind }) =>
      kind === 'field' || kind === 'staff_field' ? [{ event: 'fields' as const, entryId }] : [],
    );

    const news = await readWebhookNews(db, id, queued, ['fields']);

    const cleo = { name: 'Cleo Client', side: 'company' };
    const by = { name: 'Ann Support', side: 'staff' };
    /**
     * A field as the news names it.
     *
     * @param key - Its key.
     * @param name - Its name.
     * @param kind - Its kind.
     * @param staffOnly - Whether only the staff fill it in.
     * @returns The field.
     */
    const field = (key: string, name: string, kind: string, staffOnly = false) => ({
      key,
      name,
      kind,
      staffOnly,
    });
    const web = { key: 'web', name: 'Browser' };
    const mobile = { key: 'mobile', name: 'Mobile' };
    expect(news?.events).toEqual([
      expect.objectContaining({
        type: 'fields',
        via: null,
        by: cleo,
        field: field('order_number', 'Order number', 'short_text'),
        from: null,
        to: 'PO-1001',
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by: cleo,
        field: field('apps', 'Apps', 'choice'),
        from: null,
        to: [web],
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by,
        field: field('order_number', 'Order number', 'short_text'),
        from: 'PO-1001',
        to: null,
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by,
        field: field('estimate', 'Estimate', 'number', true),
        from: null,
        to: '123456789012345.1234',
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by,
        field: field('go_live', 'Go-live', 'date'),
        from: null,
        to: '2026-12-24',
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by,
        field: field('urgent', 'Urgent', 'yes_no'),
        from: null,
        to: false,
      }),
      expect.objectContaining({
        type: 'fields',
        via: null,
        by,
        field: field('apps', 'Apps', 'choice'),
        from: [web],
        to: [web, mobile],
      }),
    ]);
    // The request's fields as they are now, by key, the staff's own too.
    expect(news?.request.fields).toEqual({
      order_number: { kind: 'short_text', value: null },
      estimate: { kind: 'number', value: '123456789012345.1234' },
      go_live: { kind: 'date', value: '2026-12-24' },
      urgent: { kind: 'yes_no', value: false },
      apps: { kind: 'choice', value: [web, mobile] },
    });
    expect(JSON.stringify(news)).not.toContain('@adiutor.test');
    expect(JSON.stringify(news)).not.toContain(client.id);
  });

  it('tells the request’s fields only to a webhook that chose fields (decision 0078)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    await storeField(db, {
      key: 'root_cause',
      name: 'Root cause',
      kind: 'long_text',
      filledBy: 'staff',
    });
    const archived = await storeField(db, { key: 'old', name: 'Old', archivedAt: new Date() });
    const { id } = await storeRequest(company.id, { createdBy: pat });
    await changeRequestFields(ctx, ann, {
      request: id,
      values: { root_cause: { was: null, to: 'The certificate ran out.' } },
    });
    const raised = [{ event: 'raised' as const, entryId: null }];

    const withoutFields = await readWebhookNews(db, id, raised, ['raised', 'details', 'tags']);
    const withFields = await readWebhookNews(db, id, raised, ['raised', 'fields']);

    // The staff's own fields are only for the staff: a webhook that didn't choose them may send
    // to a company.
    expect(withoutFields?.request).not.toHaveProperty('fields');
    expect(JSON.stringify(withoutFields)).not.toContain('certificate');
    // Active fields only.
    expect(withFields?.request.fields).toEqual({
      root_cause: { kind: 'long_text', value: 'The certificate ran out.' },
    });
    expect(withFields?.request.fields).not.toHaveProperty(archived.key);
  });

  it('tells of links made and removed by the other request’s number and title (decision 0077)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    const { id } = await storeRequest(company.id, { createdBy: pat });
    const other = await storeRequest(null, { title: 'Replace the office printers' });
    await linkRequests(ctx, ann, { request: id, other: String(other.number) });
    await unlinkRequests(ctx, ann, { request: id, other: String(other.number) });
    const queued = (await entriesOf(id)).flatMap(({ id: entryId, kind }) =>
      kind === 'link' ? [{ event: 'links' as const, entryId }] : [],
    );

    const news = await readWebhookNews(db, id, queued, ['links']);

    const by = { name: 'Ann Support', side: 'staff' };
    const linked = {
      id: other.id,
      number: other.number,
      reference: `AD-${String(other.number)}`,
      title: 'Replace the office printers',
    };
    expect(news?.events).toEqual([
      expect.objectContaining({ type: 'links', via: null, by, change: 'linked', request: linked }),
      expect.objectContaining({
        type: 'links',
        via: null,
        by,
        change: 'unlinked',
        request: linked,
      }),
    ]);
  });

  it('tells of a merge on both requests, by which side each was (decision 0077)', async () => {
    const ann = await namedStaff('support', 'Ann Support');
    const original = await storeRequest(company.id, { title: 'Printers print blank pages' });
    const duplicate = await storeRequest(company.id, { title: 'The printer is broken' });
    await mergeRequest(ctx, ann, { request: duplicate.id, into: String(original.number) });
    /**
     * The merge as a webhook hears of it on one of the two requests.
     *
     * @param requestId - The request.
     * @returns Its events.
     */
    const mergeNews = async (requestId: string) => {
      const queued = (await entriesOf(requestId)).flatMap(({ id: entryId, kind }) =>
        kind === 'merge' ? [{ event: 'links' as const, entryId }] : [],
      );
      return (await readWebhookNews(db, requestId, queued, ['links']))?.events;
    };

    const by = { name: 'Ann Support', side: 'staff' };
    expect(await mergeNews(duplicate.id)).toEqual([
      expect.objectContaining({
        type: 'links',
        via: null,
        by,
        change: 'merged_into',
        request: expect.objectContaining({ number: original.number }),
      }),
    ]);
    expect(await mergeNews(original.id)).toEqual([
      expect.objectContaining({
        type: 'links',
        via: null,
        by,
        change: 'merged_from',
        request: expect.objectContaining({ title: 'The printer is broken' }),
      }),
    ]);
  });

  it('tells of a rating with its stars and its comment as it is now, only while ratings are on', async () => {
    await saveSettings(db, { 'ratings.enabled': true });
    const client = await memberActor(db, company.id, 'client');
    await db.update(user).set({ name: 'Casey Client' }).where(eq(user.id, client.id));
    const { id } = await storeRequest(company.id, { status: 'done' });
    await rateRequest(ctx, client, { request: id, stars: 2, comment: '' });
    await rateRequest(ctx, client, { request: id, stars: 5, comment: 'Solved for good.' });
    const queued = (await entriesOf(id)).flatMap(({ id: entryId, kind }) =>
      kind === 'rating' ? [{ event: 'ratings' as const, entryId }] : [],
    );

    const by = { name: 'Casey Client', side: 'company' };
    expect((await readWebhookNews(db, id, queued, ['ratings']))?.events).toEqual([
      expect.objectContaining({
        type: 'ratings',
        via: null,
        by,
        stars: 2,
        previous: null,
        comment: 'Solved for good.',
      }),
      expect.objectContaining({
        type: 'ratings',
        via: null,
        by,
        stars: 5,
        previous: 2,
        comment: 'Solved for good.',
      }),
    ]);
    await saveSettings(db, { 'ratings.enabled': false });
    expect(await readWebhookNews(db, id, queued, ['ratings'])).toBeNull();
  });

  it('leaves out news that’s no longer there, and tells nothing when none is left', async () => {
    const { id } = await storeRequest(company.id);
    const reply = await storeEntry(id, { body: 'Any news?' });
    const other = await storeRequest(company.id);
    const elsewhere = await storeEntry(other.id, { body: 'Another request’s reply.' });

    // A reply queued as a status change, and another request's entry, aren't this news.
    expect(
      await readWebhookNews(
        db,
        id,
        [
          { event: 'status', entryId: reply.id },
          { event: 'reply', entryId: elsewhere.id },
        ],
        WEBHOOK_EVENTS,
      ),
    ).toBeNull();
    expect(
      await readWebhookNews(
        db,
        '019abcde-0000-7000-8000-000000000000',
        [{ event: 'raised', entryId: null }],
        WEBHOOK_EVENTS,
      ),
    ).toBeNull();
  });
});
