/**
 * @file The shape of every answer of the API (decision 0081), as zod schemas:
 * the routes' tests check their answers against them, and the OpenAPI
 * description is built from them, so the two can't drift apart.
 */
import { z } from 'zod';

import { API_SCOPES } from '@/lib/api-tokens';
import { COMPANY_ROLES, PLATFORM_ROLES } from '@/lib/authz/roles';
import {
  ENTRY_VIA,
  FIELD_KINDS,
  REQUEST_ENTRY_KINDS,
  REQUEST_PRIORITIES,
  REQUEST_SIDES,
  MOST_STARS,
  REQUEST_STATUSES,
} from '@/lib/requests';

/** A moment, as an ISO 8601 string in UTC. */
export const momentJson = z.iso.datetime().meta({ description: 'A moment in UTC (ISO 8601).' });

/** The caller: the token's owner and the token. */
export const meSchema = z
  .object({
    data: z.object({
      user: z.object({
        id: z.uuid(),
        name: z.string(),
        staffRole: z.enum(PLATFORM_ROLES).nullable().meta({
          description: 'Their role on the staff, or null for someone at a company.',
        }),
        companies: z.array(
          z.object({ id: z.uuid(), name: z.string(), role: z.enum(COMPANY_ROLES) }),
        ),
      }),
      token: z.object({ scopes: z.array(z.enum(API_SCOPES)), expiresAt: momentJson }),
    }),
  })
  .meta({ id: 'Me' });

/** A request type. */
export const requestTypeJson = z
  .object({
    key: z.string().meta({ description: 'What a request holds; never changes.' }),
    name: z.string(),
    description: z.string(),
    archived: z.boolean(),
    startingPriority: z
      .enum(REQUEST_PRIORITIES)
      .optional()
      .meta({ description: 'Only for the staff.' }),
  })
  .meta({ id: 'RequestType' });

/** Every request type, archived ones too, in order. */
export const requestTypesSchema = z.object({ data: z.array(requestTypeJson) });

/** The links of a page of a list: to itself and to the pages next to it. */
const pageLinks = z.object({
  self: z.string(),
  next: z.string().nullable(),
  prev: z.string().nullable(),
});

/**
 * A page of a list: its items, how many there are in all, and links.
 *
 * @param item - The schema of one item.
 * @returns The page's schema.
 */
function pageOf<T extends z.ZodType>(item: T) {
  return z.object({
    data: z.array(item),
    page: z.int().min(1),
    pageSize: z.int().min(1),
    total: z.int().min(0),
    links: pageLinks,
  });
}

/**
 * Someone a request names: by name and side only. Their user ID only for
 * readers who may see the users (the staff); never an address.
 */
export const personJson = z
  .object({
    name: z.string().nullable().meta({ description: 'Null once their account is gone.' }),
    side: z.enum(REQUEST_SIDES),
    userId: z.uuid().optional().meta({ description: 'Only for readers who may see the users.' }),
  })
  .meta({ id: 'Person' });

/** A custom field's value: text, a number with every digit, yes or no, chosen options, or none. */
const fieldValueJson = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.object({ key: z.string(), name: z.string() })),
  z.null(),
]);

/** What every reader of a request and of the list sees of it. */
const requestBase = {
  id: z.uuid(),
  number: z.int(),
  reference: z.string().meta({ description: 'The number with its prefix, e.g. AD-142.' }),
  title: z.string(),
  status: z.enum(REQUEST_STATUSES),
  type: z.object({ key: z.string(), name: z.string() }),
  company: z
    .object({ id: z.uuid(), name: z.string() })
    .nullable()
    .meta({ description: 'Null for an internal request.' }),
  assignees: z.array(personJson),
  lastActivityAt: momentJson,
  url: z.url(),
  priority: z.enum(REQUEST_PRIORITIES).optional().meta({ description: 'Only for the staff.' }),
  tags: z
    .array(z.object({ key: z.string(), name: z.string() }))
    .optional()
    .meta({ description: 'Only for the staff.' }),
};

/** A request in a list. */
export const requestListItemJson = z.object(requestBase).meta({ id: 'RequestListItem' });

/** A page of requests. */
export const requestListSchema = pageOf(requestListItemJson);

/** Another request one names. */
const otherRequestJson = z.object({
  number: z.int(),
  reference: z.string(),
  title: z.string(),
});

/** A request. */
export const requestJson = z
  .object({
    ...requestBase,
    description: z.string().meta({ description: 'Markdown; a mention reads as @ and the name.' }),
    raisedBy: personJson,
    raisedOnBehalfBy: personJson.optional().meta({
      description: 'The staff member who raised it for raisedBy, if one did.',
    }),
    subscribers: z.array(personJson),
    raisedAt: momentJson,
    firstResponseAt: momentJson.nullable(),
    fields: z.record(z.string(), fieldValueJson).meta({
      description: 'The custom fields the reader sees, by key.',
    }),
    rating: z
      .object({
        stars: z.int().min(1).max(MOST_STARS),
        comment: z.string().nullable(),
        ratedAt: momentJson,
        by: personJson,
      })
      .nullable(),
    mergedInto: otherRequestJson.nullable(),
    links: z
      .array(otherRequestJson.extend({ status: z.enum(REQUEST_STATUSES) }))
      .optional()
      .meta({ description: 'Only for the staff.' }),
  })
  .meta({ id: 'Request' });

/** One request. */
export const requestSchema = z.object({ data: requestJson });

/** An entry of a request's history. */
export const entryJson = z
  .object({
    id: z.uuid(),
    kind: z.enum(REQUEST_ENTRY_KINDS),
    at: momentJson,
    author: personJson,
    signedInAs: z
      .object({ staffName: z.string().nullable() })
      .optional()
      .meta({ description: 'Only for the author and for staff who may read the audit log.' }),
    via: z.enum(ENTRY_VIA).nullable(),
    text: z
      .string()
      .nullable()
      .meta({ description: 'A reply or note in Markdown; a mention reads as @ and the name.' }),
    from: z.string().nullable().meta({ description: 'What a change changed from.' }),
    to: z.string().nullable().meta({ description: 'What a change changed to.' }),
    subject: personJson.nullable().meta({ description: 'Who an assignment is about.' }),
    field: z
      .object({
        name: z.string(),
        kind: z.enum(FIELD_KINDS),
        change: z.enum(['filled', 'changed', 'cleared']),
        from: z.string().nullable(),
        to: z.string().nullable(),
        fromChoices: z.array(z.string()),
        toChoices: z.array(z.string()),
      })
      .nullable(),
    tag: z.object({ name: z.string() }).nullable(),
    related: otherRequestJson.nullable(),
    time: z
      .object({
        day: z.iso.date(),
        minutes: z.int(),
        counts: z.boolean(),
        worker: personJson,
      })
      .nullable(),
  })
  .meta({ id: 'Entry' });

/** A page of a request's history, oldest first. */
export const entryListSchema = pageOf(entryJson);
