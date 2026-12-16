/**
 * @file The shape of every answer of the API (decision 0081), as zod schemas:
 * the routes' tests check their answers against them, and the OpenAPI
 * description is built from them, so the two can't drift apart.
 */
import { z } from 'zod';

import { API_SCOPES } from '@/lib/api-tokens';
import { COMPANY_ROLES, PLATFORM_ROLES } from '@/lib/authz/roles';
import { HOURS_LEVELS, TIME_MAX_MINUTES } from '@/lib/hours';
import {
  ENTRY_VIA,
  FIELD_KINDS,
  REQUEST_ENTRY_KINDS,
  REQUEST_PRIORITIES,
  REQUEST_SIDES,
  MOST_STARS,
  REQUEST_STATUSES,
  SOLUTION_ANSWERS,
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
      token: z.object({
        scopes: z.array(z.enum(API_SCOPES)),
        expiresAt: momentJson,
        app: z.object({ name: z.string() }).nullable().meta({
          description:
            'The app the token was given to through OAuth, or null for a personal access token.',
        }),
      }),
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

/** Time logged on a request, as its reader may see it. */
export const requestTimeSchema = z.object({
  data: z
    .object({
      audience: z.enum(['staff', 'company']).meta({
        description: 'Whether the staff’s details are in it, or what the company sees.',
      }),
      entries: z.array(
        z.object({
          id: z.uuid(),
          day: z.iso.date(),
          worker: personJson,
          minutes: z
            .int()
            .meta({ description: 'For the staff, as typed; for a company, as counted.' }),
          roundedMinutes: z.int().optional().meta({ description: 'Only for the staff.' }),
          counts: z.boolean().meta({ description: 'Whether it counts against reserved hours.' }),
          shown: z.boolean().optional().meta({
            description: 'Only for the staff: whether the company sees it.',
          }),
          version: z.int().optional().meta({
            description:
              'Only for the staff: send it back to correct or remove the time, so a change made meanwhile isn’t lost.',
          }),
          description: z.string(),
        }),
      ),
      countedMinutes: z.int(),
      totalMinutes: z.int().optional().meta({ description: 'Only for the staff.' }),
    })
    .nullable()
    .meta({
      description: 'Null while logging time is turned off, or when a company sees no time on it.',
    }),
});

/** A company. */
export const companyJson = z
  .object({ id: z.uuid(), name: z.string(), slug: z.string(), deactivated: z.boolean() })
  .meta({ id: 'Company' });

/** A page of companies. */
export const companyListSchema = pageOf(companyJson);

/** A company's reserved hours. */
export const companyHoursSchema = z.object({
  data: z.object({
    audience: z.enum(['staff', 'company']),
    today: z.iso.date(),
    level: z.enum(HOURS_LEVELS),
    lowMinutes: z.int().meta({ description: 'Below this many minutes left, the hours run low.' }),
    balance: z.object({
      started: z.boolean(),
      leftMinutes: z.int(),
      upcomingMinutes: z.int(),
      usedMinutes: z.int(),
    }),
    bundles: z.array(
      z.object({
        id: z.uuid(),
        minutes: z.int(),
        startsOn: z.iso.date(),
        endsOn: z.iso.date().nullable(),
        reference: z.string().nullable(),
        note: z.string().nullable().optional().meta({ description: 'Only for the staff.' }),
        removed: z.boolean(),
        state: z.enum(['upcoming', 'current', 'ended']).nullable(),
        usedMinutes: z.int().nullable(),
        leftMinutes: z.int().nullable(),
        expiredMinutes: z.int().nullable(),
      }),
    ),
    months: z.array(
      z.object({
        month: z.string().meta({ description: 'YYYY-MM.' }),
        reservedMinutes: z.int(),
        countedMinutes: z.int(),
        notCountedMinutes: z.int().nullable().meta({ description: 'Only for the staff.' }),
      }),
    ),
  }),
});

/** A refusal: RFC 9457 problem details, in English. */
export const problemJson = z
  .object({
    type: z.literal('about:blank'),
    title: z.string(),
    status: z.int(),
    code: z.enum([
      'invalid',
      'unauthorized',
      'forbidden',
      'insufficient_scope',
      'not_found',
      'conflict',
      'payload_too_large',
      'unsupported_media_type',
      'idempotency_key_reused',
      'rate_limited',
    ]),
    detail: z.string(),
  })
  .meta({ id: 'Problem' });

/** A request's status that a change may set: any but waiting for approval, which a solution sets. */
const settableStatus = z.enum(REQUEST_STATUSES).exclude(['proposed']);

/** What raising a request takes (decision 0082). */
export const raiseBodySchema = z
  .object({
    company: z.string().min(1).nullable().meta({
      description:
        "The company's ID or URL name; `null` for an internal request, which only the staff raise.",
    }),
    title: z.string().meta({ description: 'What it is about, in one line.' }),
    description: z.string().meta({ description: 'What is asked, in Markdown.' }),
    type: z.string().meta({ description: "The request type's key, from /request-types." }),
    priority: z
      .enum(REQUEST_PRIORITIES)
      .optional()
      .meta({ description: "For the staff only; the type's starting priority when left out." }),
    fields: z
      .record(z.string(), z.union([z.string(), z.array(z.string()), z.null()]))
      .optional()
      .meta({
        description:
          'Custom fields by key: a text, or the keys of the options chosen. Required fields must be filled in.',
      }),
  })
  .meta({ id: 'RaiseRequest' });

/** What a reply takes (decision 0082). */
export const replyBodySchema = z
  .object({
    body: z.string().meta({ description: 'The reply, in Markdown.' }),
    status: settableStatus
      .optional()
      .meta({ description: 'A status to set with it, as far as the caller may set it.' }),
    solution: z.boolean().optional().meta({
      description:
        'For the staff: send the reply as the solution, which asks the company to approve it.',
    }),
  })
  .refine((reply) => !(reply.solution === true && reply.status !== undefined), {
    message: 'Send either a status or the solution, not both.',
    path: ['status'],
  })
  .meta({ id: 'Reply' });

/** What a reply or an answer to a solution leaves the request with. */
export const replyAnswerSchema = z.object({
  data: z.object({ status: z.enum(REQUEST_STATUSES) }),
});

/** What a change of status takes (decision 0082). */
export const statusBodySchema = z
  .object({
    status: settableStatus.meta({ description: 'The new status.' }),
    from: z.enum(REQUEST_STATUSES).optional().meta({
      description:
        'The status the caller saw: the change is refused with 409 when the request has another by then.',
    }),
  })
  .meta({ id: 'StatusChange' });

/** What a change of status leaves the request with. */
export const statusAnswerSchema = z.object({
  data: z.object({
    changed: z
      .boolean()
      .meta({ description: 'Whether the status changed: not when it already had it.' }),
    status: z.enum(REQUEST_STATUSES),
  }),
});

/** What an answer to a solution takes (decision 0082). */
export const solutionBodySchema = z
  .object({
    answer: z.enum(SOLUTION_ANSWERS).meta({ description: 'Approve or deny the solution.' }),
    reason: z
      .string()
      .optional()
      .meta({ description: 'Why it is not solved, for a denial, in Markdown; sent as a reply.' }),
  })
  .meta({ id: 'SolutionAnswer' });

/** What an internal note takes (decision 0082). */
export const noteBodySchema = z
  .object({ body: z.string().meta({ description: 'The note, in Markdown.' }) })
  .meta({ id: 'Note' });

/** The time worked, in minutes: from one minute up to a day. */
const workedMinutesJson = z
  .int()
  .min(1)
  .max(TIME_MAX_MINUTES)
  .meta({ description: 'The time worked, in minutes, as typed; rounded up as Settings says.' });

/** What logging time takes (decision 0082). */
export const logTimeBodySchema = z
  .object({
    day: z.iso
      .date()
      .meta({ description: 'The day it was worked: today or a day that has passed.' }),
    minutes: workedMinutesJson,
    description: z.string().meta({ description: 'What was done, in one line.' }),
    counts: z.boolean().default(true).meta({
      description:
        'Whether it counts against the company’s reserved hours; never on an internal request.',
    }),
    shown: z.boolean().default(false).meta({
      description: 'Whether the company sees it although it doesn’t count.',
    }),
    worker: z.uuid().optional().meta({
      description:
        'Who worked it, by user ID, for staff Admins and Managers; the token’s owner when left out.',
    }),
  })
  .meta({ id: 'LogTime' });

/** What correcting logged time takes: its version, and what changes (decision 0082). */
export const changeTimeBodySchema = z
  .object({
    version: z.int().meta({ description: 'The version the caller read, from /time.' }),
    day: z.iso.date().optional(),
    minutes: workedMinutesJson.optional(),
    description: z.string().optional(),
    counts: z.boolean().optional(),
    shown: z.boolean().optional(),
    worker: z.uuid().optional().meta({ description: 'Give it to another colleague.' }),
  })
  .meta({ id: 'ChangeTime' });

/** Logged time, as the staff read it on /time. */
export const loggedTimeSchema = z.object({
  data: requestTimeSchema.shape.data.unwrap().shape.entries.element,
});
