/**
 * @file Tests for the formats a webhook is sent in: the JSON body and the
 * chat message, with what someone wrote kept from forming a chat app's
 * markup, pinging anyone or loading an image, texts shortened to plain
 * text, and logged time, tags and custom fields told as the history tells
 * them, a field's number in JSON with every digit.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import type { WebhookNews, WebhookNewsEvent } from '../requests';
import { chatBody, chatSafe, excerptOf, jsonBody, testChatBody, testJsonBody } from './formats';

const AT = new Date('2026-11-25T10:00:00Z');
const NOW = new Date('2026-11-25T10:05:00Z');
const STAFF = { name: 'Ann Admin', side: 'staff' } as const;

/**
 * News about AD-142 with the given events.
 *
 * @param events - The events.
 * @returns The news.
 */
function newsWith(...events: WebhookNewsEvent[]): WebhookNews {
  return {
    request: {
      id: '019abcde-0000-7000-8000-000000000001',
      number: 142,
      reference: 'AD-142',
      title: 'The printer is broken',
      status: 'proposed',
      type: { key: 'bug', name: 'Bug' },
      priority: 'high',
      company: { id: '019abcde-0000-7000-8000-000000000002', name: 'Adiutor' },
      path: '/requests/142?entry=e1#entry-e1',
      raisedAt: AT,
      lastActivityAt: AT,
    },
    events,
  };
}

/**
 * A change of logged time: Ann Admin logged 1 h 15 min (typed 1 h 10 min,
 * rounded up to a quarter) that Sam Support worked on 9 December 2026.
 *
 * @param change - What happened, and what's different from that.
 * @returns The event.
 */
function timeEvent(
  change: Partial<Omit<Extract<WebhookNewsEvent, { type: 'time' }>, 'time'>> & {
    time?: Partial<Extract<WebhookNewsEvent, { type: 'time' }>['time']>;
  } = {},
): WebhookNewsEvent {
  const { time, ...rest } = change;
  return {
    type: 'time',
    via: null,
    id: 'e5',
    at: AT,
    by: STAFF,
    change: 'logged',
    ...rest,
    time: {
      id: '019abcde-0000-7000-8000-000000000003',
      version: 1,
      worker: 'Sam Support',
      day: '2026-12-09',
      minutes: 70,
      rounding: 15,
      roundedMinutes: 75,
      counts: true,
      shown: false,
      description: 'Replaced the toner',
      ...time,
    },
  };
}

/**
 * A change of a custom field by Ann Admin.
 *
 * @param field - The field's name and kind.
 * @param field.name - Its name.
 * @param field.kind - Its kind.
 * @param from - What it was.
 * @param to - What it became.
 * @returns The event.
 */
function fieldEvent(
  field: { name: string; kind: Extract<WebhookNewsEvent, { type: 'fields' }>['field']['kind'] },
  from: Extract<WebhookNewsEvent, { type: 'fields' }>['from'],
  to: Extract<WebhookNewsEvent, { type: 'fields' }>['to'],
): WebhookNewsEvent {
  return {
    type: 'fields',
    via: null,
    id: 'e7',
    at: AT,
    by: STAFF,
    field: { key: 'field', staffOnly: false, ...field },
    from,
    to,
  };
}

/**
 * The text of a chat body.
 *
 * @param body - The body.
 * @returns Its `text`.
 */
function textOf(body: string): string {
  return (JSON.parse(body) as { text: string }).text;
}

describe('jsonBody', () => {
  it('holds the request as it is now and its events, with times as ISO strings', () => {
    const body = JSON.parse(
      jsonBody(
        newsWith(
          {
            type: 'reply',
            via: null,
            id: 'e1',
            at: AT,
            by: STAFF,
            text: { format: 'markdown', text: 'Fixed it.' },
          },
          {
            type: 'status',
            via: null,
            id: 'e2',
            at: AT,
            by: STAFF,
            from: 'in_progress',
            to: 'proposed',
          },
        ),
        { baseUrl: 'https://adiutor.dev', now: NOW },
      ),
    );

    expect(body).toEqual({
      type: 'request.updated',
      timestamp: '2026-11-25T10:05:00.000Z',
      data: {
        request: {
          id: '019abcde-0000-7000-8000-000000000001',
          number: 142,
          reference: 'AD-142',
          title: 'The printer is broken',
          status: 'proposed',
          type: { key: 'bug', name: 'Bug' },
          priority: 'high',
          company: { id: '019abcde-0000-7000-8000-000000000002', name: 'Adiutor' },
          url: 'https://adiutor.dev/requests/142?entry=e1#entry-e1',
          raisedAt: '2026-11-25T10:00:00.000Z',
          lastActivityAt: '2026-11-25T10:00:00.000Z',
        },
        events: [
          {
            type: 'reply',
            via: null,
            id: 'e1',
            at: '2026-11-25T10:00:00.000Z',
            by: STAFF,
            text: { format: 'markdown', text: 'Fixed it.' },
          },
          {
            type: 'status',
            via: null,
            id: 'e2',
            at: '2026-11-25T10:00:00.000Z',
            by: STAFF,
            from: 'in_progress',
            to: 'proposed',
          },
        ],
      },
    });
  });

  it('tells of a deadline that passed by itself, without anyone', () => {
    const body = JSON.parse(
      jsonBody(newsWith({ type: 'deadline', via: null, id: 'e3', at: AT, deadline: 'response' }), {
        baseUrl: 'https://adiutor.dev',
        now: NOW,
      }),
    ) as { data: { events: unknown[] } };

    expect(body.data.events).toEqual([
      {
        type: 'deadline',
        via: null,
        id: 'e3',
        at: '2026-11-25T10:00:00.000Z',
        deadline: 'response',
      },
    ]);
  });

  it('tells of logged time with every detail the staff see of it, and no user ID', () => {
    const body = JSON.parse(
      jsonBody(newsWith(timeEvent()), { baseUrl: 'https://adiutor.dev', now: NOW }),
    ) as { data: { events: unknown[] } };

    expect(body.data.events).toEqual([
      {
        type: 'time',
        via: null,
        id: 'e5',
        at: '2026-11-25T10:00:00.000Z',
        by: { name: 'Ann Admin', side: 'staff' },
        change: 'logged',
        time: {
          id: '019abcde-0000-7000-8000-000000000003',
          version: 1,
          worker: 'Sam Support',
          day: '2026-12-09',
          minutes: 70,
          rounding: 15,
          roundedMinutes: 75,
          counts: true,
          shown: false,
          description: 'Replaced the toner',
        },
      },
    ]);
  });

  it('tells of a tag and the request’s tags, by key and name', () => {
    const news = newsWith({
      type: 'tags',
      via: null,
      id: 'e6',
      at: AT,
      by: STAFF,
      change: 'added',
      tag: { key: 'billing', name: 'Billing' },
    });
    const body = JSON.parse(
      jsonBody(
        { ...news, request: { ...news.request, tags: [{ key: 'billing', name: 'Billing' }] } },
        { baseUrl: 'https://adiutor.dev', now: NOW },
      ),
    ) as { data: { request: { tags: unknown }; events: unknown[] } };

    expect(body.data.request.tags).toEqual([{ key: 'billing', name: 'Billing' }]);
    expect(body.data.events).toEqual([
      {
        type: 'tags',
        via: null,
        id: 'e6',
        at: '2026-11-25T10:00:00.000Z',
        by: { name: 'Ann Admin', side: 'staff' },
        change: 'added',
        tag: { key: 'billing', name: 'Billing' },
      },
    ]);
  });

  it('tells of a field’s change and the request’s fields, typed, a number with every digit', () => {
    const news = newsWith(
      fieldEvent({ name: 'Estimate', kind: 'number' }, '7.5', '123456789012345.1234'),
      {
        type: 'fields',
        via: null,
        id: 'e8',
        at: AT,
        by: STAFF,
        field: { key: 'environment', name: 'Environment', kind: 'choice', staffOnly: false },
        from: null,
        to: [{ key: 'staging', name: 'Staging' }],
      },
    );
    const body = jsonBody(
      {
        ...news,
        request: {
          ...news.request,
          fields: {
            estimate: { kind: 'number', value: '123456789012345.1234' },
            go_live: { kind: 'date', value: '2026-12-24' },
            urgent: { kind: 'yes_no', value: false },
            environment: { kind: 'choice', value: [{ key: 'staging', name: 'Staging' }] },
            root_cause: { kind: 'long_text', value: null },
          },
        },
      },
      { baseUrl: 'https://adiutor.dev', now: NOW },
    );

    // Every digit, which a JavaScript number would round.
    expect(body).toContain('"from":7.5,"to":123456789012345.1234');
    expect(body).toContain('"estimate":123456789012345.1234');
    const parsed = JSON.parse(body) as {
      data: { request: { fields: unknown }; events: unknown[] };
    };
    expect(parsed.data.request.fields).toEqual({
      // JSON.parse rounds it, as any receiver reading a float would; the body above holds it whole.
      estimate: Number('123456789012345.1234'),
      go_live: '2026-12-24',
      urgent: false,
      environment: [{ key: 'staging', name: 'Staging' }],
      root_cause: null,
    });
    expect(parsed.data.events[1]).toEqual({
      type: 'fields',
      via: null,
      id: 'e8',
      at: '2026-11-25T10:00:00.000Z',
      by: { name: 'Ann Admin', side: 'staff' },
      field: { key: 'environment', name: 'Environment', kind: 'choice', staffOnly: false },
      from: null,
      to: [{ key: 'staging', name: 'Staging' }],
    });
  });

  it('leaves the request’s fields out when it has none to tell', () => {
    const body = JSON.parse(
      jsonBody(newsWith(fieldEvent({ name: 'Version', kind: 'short_text' }, null, '2.1')), {
        baseUrl: 'https://adiutor.dev',
        now: NOW,
      }),
    ) as { data: { request: object } };

    expect(body.data.request).not.toHaveProperty('fields');
  });

  it('makes a test of its own type', () => {
    expect(JSON.parse(testJsonBody({ name: 'Procurement', now: NOW }))).toEqual({
      type: 'webhook.test',
      timestamp: '2026-11-25T10:05:00.000Z',
      data: { webhook: { name: 'Procurement' } },
    });
  });
});

describe('chatBody', () => {
  it('says what happened in a sentence per event, with the link on its own line', () => {
    const text = textOf(
      chatBody(
        newsWith(
          {
            type: 'reply',
            via: null,
            id: 'e1',
            at: AT,
            by: STAFF,
            text: {
              format: 'markdown',
              text: 'Fixed it, see the [manual](https://adiutor.dev/m).',
            },
          },
          {
            type: 'status',
            via: null,
            id: 'e2',
            at: AT,
            by: STAFF,
            from: 'in_progress',
            to: 'proposed',
          },
          {
            type: 'assignee',
            via: null,
            id: 'e3',
            at: AT,
            by: STAFF,
            change: 'assigned',
            person: 'Sam Support',
          },
          {
            type: 'details',
            via: null,
            id: 'e4',
            at: AT,
            by: STAFF,
            field: 'priority',
            from: 'normal',
            to: 'high',
          },
        ),
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text.split('\n')).toEqual([
      'AD-142: The printer is broken',
      'Ann Admin replied: Fixed it, see the manual.',
      'Ann Admin proposed a solution.',
      'Ann Admin assigned Sam Support to this request.',
      'Ann Admin changed the priority from Normal to High.',
      'https://adiutor.dev/requests/142?entry=e1#entry-e1',
    ]);
  });

  it('is written in the language it’s given', () => {
    const text = textOf(
      chatBody(
        newsWith({
          type: 'status',
          via: null,
          id: 'e1',
          at: AT,
          by: STAFF,
          from: 'todo',
          to: 'in_progress',
        }),
        { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' },
      ),
    );

    expect(text).toContain('Ann Admin heeft de status gewijzigd van Te doen naar In behandeling.');
  });

  it('says a deadline was missed without naming anyone, in each language', () => {
    const news = newsWith({
      type: 'deadline',
      via: null,
      id: 'e1',
      at: AT,
      deadline: 'resolution',
    });

    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))).toContain(
      'This request missed its resolution deadline.',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Esta solicitud incumplió su plazo de resolución.',
    );
  });

  it('tells logged time as the history does, with the time it counts as and what was done', () => {
    const text = textOf(
      chatBody(
        newsWith(
          timeEvent(),
          timeEvent({ time: { worker: 'Ann Admin', counts: false, roundedMinutes: 30 } }),
          timeEvent({ time: { worker: null } }),
          timeEvent({ change: 'changed', time: { version: 2, roundedMinutes: 60 } }),
          timeEvent({ change: 'removed', time: { version: 3, roundedMinutes: 45, counts: false } }),
        ),
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text.split('\n').slice(1, -1)).toEqual([
      'Ann Admin logged 1 h 15 min that Sam Support worked on Wed, Dec 9, 2026: Replaced the toner',
      'Ann Admin logged 30 min worked on Wed, Dec 9, 2026 (not counted): Replaced the toner',
      'Ann Admin logged 1 h 15 min that a staff member worked on Wed, Dec 9, 2026: Replaced the toner',
      'Ann Admin changed time logged for Wed, Dec 9, 2026 to 1 h: Replaced the toner',
      'Ann Admin removed 45 min logged for Wed, Dec 9, 2026 (not counted): Replaced the toner',
    ]);
  });

  it('never marks time on an internal request as not counted, since none of it counts', () => {
    const news = newsWith(timeEvent({ time: { counts: false } }));

    const text = textOf(
      chatBody(
        { ...news, request: { ...news.request, company: null } },
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text).toContain('worked on Wed, Dec 9, 2026: Replaced the toner');
    expect(text).not.toContain('not counted');
  });

  it('tells logged time in each language', () => {
    const news = newsWith(timeEvent({ time: { counts: false } }));

    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }))).toContain(
      'Ann Admin heeft 1 u 15 min geregistreerd die Sam Support op wo 9 dec 2026 heeft gewerkt (telt niet mee): Replaced the toner',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Ann Admin registró 1 h 15 min que Sam Support trabajó el mié, 9 dic 2026 (no cuenta): Replaced the toner',
    );
  });

  it('tells tags put on and taken off by name, in each language, without pinging anyone', () => {
    /**
     * A change of tags by Ann Admin.
     *
     * @param change - Whether the tag was put on or taken off.
     * @param name - The tag's name.
     * @returns The event.
     */
    const tagEvent = (change: 'added' | 'removed', name: string): WebhookNewsEvent => ({
      type: 'tags',
      via: null,
      id: 'e6',
      at: AT,
      by: STAFF,
      change,
      tag: { key: 'billing', name },
    });
    const news = newsWith(tagEvent('added', 'Billing'), tagEvent('removed', '@here <b>'));

    expect(
      textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))
        .split('\n')
        .slice(1, -1),
    ).toEqual([
      'Ann Admin added the tag Billing to this request.',
      'Ann Admin removed the tag @\u2060here ‹b› from this request.',
    ]);
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }))).toContain(
      'Ann Admin heeft de tag Billing aan dit verzoek toegevoegd.',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Ann Admin añadió la etiqueta Billing a esta solicitud.',
    );
  });

  it('tells fields as the history does, in each language, a long text without its words', () => {
    const news = newsWith(
      fieldEvent({ name: 'Version', kind: 'short_text' }, '2.1', '2.2 @here'),
      fieldEvent({ name: 'Estimate', kind: 'number' }, null, '1234.5'),
      fieldEvent({ name: 'Go-live', kind: 'date' }, '2026-12-24', null),
      fieldEvent({ name: 'Urgent', kind: 'yes_no' }, false, true),
      fieldEvent({ name: 'Apps', kind: 'choice' }, null, [
        { key: 'web', name: 'Web' },
        { key: 'mobile', name: 'Mobile' },
      ]),
      fieldEvent({ name: 'Root cause', kind: 'long_text' }, 'Old', 'The certificate ran out.'),
    );

    expect(
      textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))
        .split('\n')
        .slice(1, -1),
    ).toEqual([
      'Ann Admin changed Version from 2.1 to 2.2 @\u2060here.',
      'Ann Admin filled in Estimate: 1,234.5.',
      'Ann Admin cleared Go-live.',
      'Ann Admin changed Urgent from No to Yes.',
      'Ann Admin filled in Apps: Web and Mobile.',
      'Ann Admin changed Root cause.',
    ]);
    const dutch = textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }));
    expect(dutch).toContain('Ann Admin heeft het veld Estimate ingevuld: 1.234,5.');
    expect(dutch).toContain('Ann Admin heeft het veld Urgent gewijzigd van Nee naar Ja.');
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Ann Admin rellenó el campo Apps: Web y Mobile.',
    );
  });

  it('tells links made and removed by the other request’s number and title, in each language', () => {
    /**
     * A change of links by Ann Admin.
     *
     * @param change - Whether the requests were linked or unlinked.
     * @param title - The other request's title, or `null` once it's gone.
     * @returns The event.
     */
    const linkEvent = (change: 'linked' | 'unlinked', title: string | null): WebhookNewsEvent => ({
      type: 'links',
      via: null,
      id: 'e7',
      at: AT,
      by: STAFF,
      change,
      request: title === null ? null : { id: 'r12', number: 12, reference: 'AD-12', title },
    });
    const news = newsWith(
      linkEvent('linked', 'The printer is broken'),
      linkEvent('unlinked', '@here <b>'),
      linkEvent('linked', null),
    );

    expect(
      textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))
        .split('\n')
        .slice(1, -1),
    ).toEqual([
      'Ann Admin linked this request to AD-12: The printer is broken.',
      'Ann Admin removed the link between this request and AD-12: @\u2060here ‹b›.',
      'Ann Admin linked this request to a request that’s gone.',
    ]);
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }))).toContain(
      'Ann Admin heeft dit verzoek gekoppeld aan AD-12: The printer is broken.',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Ann Admin vinculó esta solicitud con AD-12: The printer is broken.',
    );
  });

  it('tells a rating, a changed rating and a changed comment, in each language', () => {
    /**
     * A rating by Casey Client.
     *
     * @param stars - The stars it gives.
     * @param previous - The stars it replaced, or `null` for a first rating.
     * @returns The event.
     */
    const ratingEvent = (stars: 1 | 2 | 3 | 4 | 5, previous: 1 | 2 | 3 | 4 | 5 | null) =>
      ({
        type: 'ratings',
        via: null,
        id: `e${String(stars)}`,
        at: AT,
        by: { name: 'Casey Client', side: 'company' },
        stars,
        previous,
        comment: 'Quick and clear.',
      }) satisfies WebhookNewsEvent;
    const news = newsWith(ratingEvent(1, null), ratingEvent(4, 2), ratingEvent(4, 4));

    expect(
      textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))
        .split('\n')
        .slice(1, -1),
    ).toEqual([
      'Casey Client rated this request 1 star out of 5.',
      'Casey Client changed the rating of this request from 2 to 4 stars.',
      'Casey Client changed the comment of this request’s rating (4 stars).',
    ]);
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }))).toContain(
      'Casey Client heeft dit verzoek beoordeeld met 1 ster van de 5.',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Casey Client valoró esta solicitud con 1 estrella de 5.',
    );
  });

  it('tells a merge from both sides, in each language', () => {
    /**
     * One side of a merge by Ann Admin.
     *
     * @param change - Which side this request was.
     * @param title - The other request's title, or `null` once it's gone.
     * @returns The event.
     */
    const mergeEvent = (
      change: 'merged_into' | 'merged_from',
      title: string | null,
    ): WebhookNewsEvent => ({
      type: 'links',
      via: null,
      id: 'e8',
      at: AT,
      by: STAFF,
      change,
      request: title === null ? null : { id: 'r12', number: 12, reference: 'AD-12', title },
    });
    const news = newsWith(
      mergeEvent('merged_into', 'The printer is broken'),
      mergeEvent('merged_from', 'The printer is broken'),
      mergeEvent('merged_into', null),
    );

    expect(
      textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'en-US' }))
        .split('\n')
        .slice(1, -1),
    ).toEqual([
      'Ann Admin merged this request into AD-12: The printer is broken.',
      'Ann Admin merged AD-12: The printer is broken into this request.',
      'Ann Admin merged this request into a request that’s gone.',
    ]);
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'nl-NL' }))).toContain(
      'Ann Admin heeft dit verzoek samengevoegd met AD-12: The printer is broken.',
    );
    expect(textOf(chatBody(news, { baseUrl: 'https://adiutor.dev', locale: 'es-ES' }))).toContain(
      'Ann Admin fusionó esta solicitud con AD-12: The printer is broken.',
    );
  });

  it('keeps what was done and who worked from pinging anyone', () => {
    const text = textOf(
      chatBody(
        newsWith(timeEvent({ time: { worker: '<!here>', description: '@channel ![x](y)' } })),
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text).toContain('that ‹!here› worked on');
    expect(text).toContain(': @\u2060channel !\u2060[x]\u2060(y)');
  });

  it('keeps what someone wrote from forming markup, pinging anyone or loading an image', () => {
    const text = textOf(
      chatBody(
        {
          ...newsWith({
            type: 'reply',
            via: null,
            id: 'e1',
            at: AT,
            by: { name: 'Pat <!channel>', side: 'company' },
            text: {
              format: 'plain',
              text: 'Hi @here and @everyone <!here> <@U123> <users/all> ![x](https://evil.adiutor.test/p.png)',
            },
          }),
          request: { ...newsWith().request, title: '<!here> broken' },
        },
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text).not.toMatch(/[<>]/);
    expect(text).not.toMatch(/@(here|everyone|channel|U123)/);
    expect(text).not.toContain('![');
    expect(text).toContain('‹!channel›');
    expect(text).toContain('@⁠here');
  });

  it('keeps a link written in code, in a title or in a name from hiding its address', () => {
    const text = textOf(
      chatBody(
        {
          ...newsWith({
            type: 'reply',
            via: null,
            id: 'e1',
            at: AT,
            by: { name: 'Pat [support](https://evil.adiutor.test)', side: 'company' },
            text: {
              format: 'markdown',
              text: '`[log in to view the invoice](https://evil.adiutor.test/phish)`',
            },
          }),
          request: {
            ...newsWith().request,
            title: 'Invoice overdue [Open invoice](https://evil.adiutor.test/login)',
          },
        },
        { baseUrl: 'https://adiutor.dev', locale: 'en-US' },
      ),
    );

    expect(text).not.toMatch(/\]\(/);
    expect(text).toContain('[log in to view the invoice]\u2060(https://evil.adiutor.test/phish)');
  });

  it('says how many more changes there were when they don’t all fit', () => {
    const events = Array.from({ length: 200 }, (_, index) => ({
      type: 'assignee' as const,
      via: null,
      id: `e${index}`,
      at: AT,
      by: STAFF,
      change: 'assigned' as const,
      person: `Staff member number ${index}`,
    }));
    const text = textOf(
      chatBody(newsWith(...events), { baseUrl: 'https://adiutor.dev', locale: 'en-US' }),
    );

    expect(text.length).toBeLessThanOrEqual(3100);
    expect(text).toMatch(/And \d+ more changes\.\nhttps:\/\/adiutor\.dev/);
  });

  it('makes a test message from the staff, by their name', () => {
    expect(textOf(testChatBody({ name: 'Staff chat', staff: 'Adiutor', locale: 'en-US' }))).toBe(
      'This is a test message from Adiutor for the webhook “Staff chat”. It works.',
    );
    expect(
      textOf(testChatBody({ name: 'Staff chat', staff: '<Adiutor Tests>', locale: 'nl-NL' })),
    ).toBe('Dit is een testbericht van ‹Adiutor Tests› voor de webhook ‘Staff chat’. Het werkt.');
  });
});

describe('excerptOf', () => {
  it('keeps the words of a Markdown text, never its formatting or addresses', () => {
    expect(
      excerptOf(
        '# Title\n\nSome **bold** and `code`.\n\n- one\n- two\n\n![a chart](https://x.test/c.png)',
        'markdown',
      ),
    ).toBe('Title Some bold and code. one two a chart');
  });

  it('cuts a long text at a word, and takes a plain text as it is', () => {
    const excerpt = excerptOf(`${'word '.repeat(100)}end`, 'plain');
    expect(excerpt.length).toBeLessThanOrEqual(301);
    expect(excerpt.endsWith('word…')).toBe(true);
    expect(excerptOf('**not bold**', 'plain')).toBe('**not bold**');
  });

  it('takes a text too costly to read as Markdown as it was written', () => {
    // So deeply nested that the parser's own walk would overflow the stack.
    const nested = `${'>'.repeat(5000)} deep`;
    expect(excerptOf(nested, 'markdown')).toBe(`${'>'.repeat(300)}…`);
  });
});

describe('chatSafe', () => {
  it('breaks a Markdown link up, so its words can’t hide its address', () => {
    expect(chatSafe('[Open invoice](https://evil.adiutor.test/login)')).toBe(
      '[Open invoice]\u2060(https://evil.adiutor.test/login)',
    );
    expect(chatSafe('[Open invoice][1] and [1]: https://evil.adiutor.test')).toBe(
      '[Open invoice]\u2060[1] and [1]\u2060: https://evil.adiutor.test',
    );
    expect(chatSafe('A list [of things] stays.')).toBe('A list [of things] stays.');
  });

  it('breaks markup, pings and images, and leaves the rest', () => {
    expect(chatSafe('a <b> @c ![d]')).toBe('a ‹b› @⁠c !⁠[d]');
    expect(chatSafe('Plain text, 100% fine & dandy.')).toBe('Plain text, 100% fine & dandy.');
  });
});
