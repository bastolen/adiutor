/**
 * @file Turns what the request services give a reader into the API's
 * answers (decision 0081, `schemas.ts`): people by name and side (their user
 * ID only where the services give it, to readers who may see the users),
 * texts in Markdown with each mention as "@" and the name, times in ISO 8601,
 * and what only the staff see only where the services give it.
 */
import type { z } from 'zod';

import {
  formatRequestNumber,
  mentionsAsText,
  nameStoredMentions,
  requestPath,
} from '@/lib/requests';

import fieldValueJson from '../field-json';
import type {
  RequestDetail,
  RequestEntryView,
  RequestListItem,
  RequestPerson,
  RequestText,
} from '../requests';
import type { entryJson, personJson, requestJson, requestListItemJson } from './schemas';

/** Where the answers' links point. */
export interface PresentContext {
  /** Adiutor's address, without a trailing slash. */
  baseUrl: string;
  /** The requests' prefix, e.g. `AD`. */
  prefix: string;
}

/**
 * Someone a request names.
 *
 * @param person - As the services give them.
 * @returns The answer.
 */
export function personOf(person: RequestPerson): z.input<typeof personJson> {
  return {
    name: person.name,
    side: person.side,
    ...(person.userId !== null && { userId: person.userId }),
  };
}

/**
 * A text in Markdown, each of its mentions as "@" and the name: a mention
 * that names nobody it can show is just the "@".
 *
 * @param text - As the services give it.
 * @returns The Markdown.
 */
export function markdownOf(text: RequestText): string {
  return mentionsAsText(nameStoredMentions(text.text, (id) => text.mentions?.[id]?.name ?? null));
}

/**
 * Another request one names.
 *
 * @param context - Where links point.
 * @param other - Its number and title.
 * @param other.number - Its number.
 * @param other.title - Its title.
 * @returns The answer.
 */
function otherRequestOf(context: PresentContext, other: { number: number; title: string }) {
  return {
    number: other.number,
    reference: formatRequestNumber(context.prefix, other.number),
    title: other.title,
  };
}

/**
 * A request in a list.
 *
 * @param context - Where links point.
 * @param item - As `listRequests` gives it.
 * @returns The answer.
 */
export function listItemOf(
  context: PresentContext,
  item: RequestListItem,
): z.input<typeof requestListItemJson> {
  return {
    id: item.id,
    number: item.number,
    reference: formatRequestNumber(context.prefix, item.number),
    title: item.title,
    status: item.status,
    type: { key: item.type, name: item.typeName },
    company: item.company && { id: item.company.id, name: item.company.name },
    assignees: item.assignees.map(personOf),
    lastActivityAt: item.lastActivityAt.toISOString(),
    url: `${context.baseUrl}${requestPath(formatRequestNumber(context.prefix, item.number))}`,
    // The list gives a priority only to the staff, who are the only ones to see tags too.
    ...(item.priority !== null && {
      priority: item.priority,
      tags: item.tags.map(({ key, name }) => ({ key, name })),
    }),
  };
}

/**
 * A request.
 *
 * @param context - Where links point.
 * @param request - As `getRequest` gives it.
 * @returns The answer.
 */
export function requestOf(
  context: PresentContext,
  request: RequestDetail,
): z.input<typeof requestJson> {
  return {
    id: request.id,
    number: request.number,
    reference: formatRequestNumber(context.prefix, request.number),
    title: request.title,
    status: request.status,
    type: { key: request.type, name: request.typeName },
    company: request.company && { id: request.company.id, name: request.company.name },
    assignees: request.assignees.map(personOf),
    lastActivityAt: request.lastActivityAt.toISOString(),
    url: `${context.baseUrl}${requestPath(formatRequestNumber(context.prefix, request.number))}`,
    ...(request.priority !== null && { priority: request.priority }),
    ...(request.tags !== null && { tags: request.tags.map(({ key, name }) => ({ key, name })) }),
    description: markdownOf(request.description),
    raisedBy: personOf(request.raisedBy),
    ...(request.raisedOnBehalf && { raisedOnBehalfBy: personOf(request.raisedOnBehalf) }),
    subscribers: request.subscribers.map(personOf),
    raisedAt: request.createdAt.toISOString(),
    firstResponseAt: request.firstResponseAt?.toISOString() ?? null,
    fields: Object.fromEntries(
      request.fields.map(({ key, kind, value, chosen }) => [
        key,
        value?.kind === 'choice'
          ? chosen.map((choice) => ({ key: choice.key, name: choice.name }))
          : fieldValueJson(kind, value?.value ?? null),
      ]),
    ) as Record<string, z.input<typeof requestJson>['fields'][string]>,
    rating: request.rating && {
      stars: request.rating.stars,
      comment: request.rating.comment,
      ratedAt: request.rating.ratedAt.toISOString(),
      by: personOf(request.rating.by),
    },
    mergedInto: request.mergedInto && otherRequestOf(context, request.mergedInto),
    ...(request.links !== null && {
      links: request.links.map((link) => ({
        ...otherRequestOf(context, link),
        status: link.status,
      })),
    }),
  };
}

/**
 * An entry of a request's history.
 *
 * @param context - Where links point.
 * @param entry - As `getRequest` gives it.
 * @returns The answer.
 */
export function entryOf(
  context: PresentContext,
  entry: RequestEntryView,
): z.input<typeof entryJson> {
  return {
    id: entry.id,
    kind: entry.kind,
    at: entry.createdAt.toISOString(),
    author: personOf(entry.author),
    ...(entry.signedInAs && { signedInAs: { staffName: entry.signedInAs.staffName } }),
    via: entry.via,
    text: entry.body && markdownOf(entry.body),
    from: entry.from,
    to: entry.to,
    subject: entry.subject && personOf(entry.subject),
    field: entry.field && {
      name: entry.field.name,
      kind: entry.field.kind,
      change: entry.field.change,
      from: entry.field.from,
      to: entry.field.to,
      fromChoices: entry.field.fromChoices,
      toChoices: entry.field.toChoices,
    },
    tag: entry.tag && { name: entry.tag.name },
    related: entry.related && otherRequestOf(context, entry.related),
    time: entry.time && {
      day: entry.time.day,
      minutes: entry.time.roundedMinutes,
      counts: entry.time.counts,
      worker: personOf(entry.time.worker),
    },
  };
}
