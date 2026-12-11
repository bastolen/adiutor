/**
 * @file The rules about webhooks that the server and the browser share: the
 * events and formats a webhook can choose, why it can be off, what makes its
 * address acceptable, and how a delivery can end. Pure and free of zod, so
 * client components and the database schema import it too. Where a webhook may send is also checked on the
 * server, on every connection (`src/server/webhooks/address-guard.ts`): an
 * address that passes here can still be refused there.
 */
import { WEBHOOK_URL_MAX_LENGTH } from './input-rules';
import { isSecureOrLocalUrl } from './local-host';
import type { RequestEntryKind } from './requests';

/**
 * What a webhook can be told about a request, each a choice of its own: the
 * request was raised (`raised`), someone replied (`reply`, a solution
 * included), wrote an internal note (`note`), changed its status
 * (`status`), assigned or removed a staff member (`assignee`), changed
 * its title, type or priority (`details`), one of its SLA deadlines
 * passed (`deadline`, decision 0061), someone logged, changed or removed
 * time on it (`time`, decision 0066), put a tag on it or took one off
 * (`tags`, decision 0073), filled in, changed or cleared one of its custom
 * fields (`fields`, decision 0078), or linked it to another request or
 * removed the link (`links`, decision 0077), or someone at the company rated
 * it or changed its rating (`ratings`, decision 0079). A webhook hears of an event only when
 * it chose it, so one added later reaches only the webhooks that choose it.
 */
export const WEBHOOK_EVENTS = [
  'raised',
  'reply',
  'note',
  'status',
  'assignee',
  'details',
  'deadline',
  'time',
  'tags',
  'fields',
  'links',
  'ratings',
] as const;

/** One kind of news a webhook can be told. */
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * The event each kind of entry of a request's history is for a webhook, or
 * `null` for an entry no webhook hears of (none, for now). A new kind of
 * entry fails to typecheck here until someone decides what webhooks hear of
 * it.
 */
export const WEBHOOK_EVENT_OF_ENTRY = {
  comment: 'reply',
  note: 'note',
  status: 'status',
  title: 'details',
  type: 'details',
  priority: 'details',
  assignee: 'assignee',
  deadline: 'deadline',
  time: 'time',
  tags: 'tags',
  field: 'fields',
  staff_field: 'fields',
  link: 'links',
  merge: 'links',
  rating: 'ratings',
} as const satisfies Record<RequestEntryKind, WebhookEvent | null>;

/** What decides whether a webhook hears of a piece of news. */
export interface WebhookChoices {
  /** What it's told about. */
  events: readonly WebhookEvent[];
  /** Whether it covers every request type. */
  allTypes: boolean;
  /** The types it covers otherwise. */
  types: readonly string[];
}

/**
 * Whether a webhook hears of a piece of news: it chose the event, and covers
 * the request's type (every type, or one of those chosen).
 *
 * @param webhook - What the webhook chose.
 * @param news - The news.
 * @param news.event - What happened.
 * @param news.typeKey - The request's type.
 * @returns Whether it's told.
 */
export function webhookCovers(
  webhook: WebhookChoices,
  news: { event: WebhookEvent; typeKey: string },
): boolean {
  return (
    webhook.events.includes(news.event) &&
    (webhook.allTypes || webhook.types.includes(news.typeKey))
  );
}

/**
 * How a webhook is sent: signed JSON with every detail (`json`, the Standard
 * Webhooks way), or a short message a chat app's incoming webhook shows as
 * it is (`chat`).
 */
export const WEBHOOK_FORMATS = ['json', 'chat'] as const;

/** One format a webhook is sent in. */
export type WebhookFormat = (typeof WEBHOOK_FORMATS)[number];

/**
 * Why a webhook is off: a staff Admin turned it off (`manual`), its
 * deliveries failed for days (`failing`), its receiver said it's gone for
 * good with `410 Gone` (`gone`), or its address or secret can't be decrypted
 * any more (`unreadable`).
 */
export const WEBHOOK_OFF_REASONS = ['manual', 'failing', 'gone', 'unreadable'] as const;

/** One reason a webhook is off. */
export type WebhookOffReason = (typeof WEBHOOK_OFF_REASONS)[number];

/**
 * Where a delivery stands: still to be sent or tried again (`pending`),
 * taken by the receiver (`delivered`), given up (`failed`), or dropped
 * because its webhook was turned off or no longer wants it (`cancelled`).
 */
export const WEBHOOK_DELIVERY_STATUSES = ['pending', 'delivered', 'failed', 'cancelled'] as const;

/** Where one delivery stands. */
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/**
 * How long a delivery waits after each failed attempt before the next, in
 * minutes: 5 minutes, half an hour, 2 hours, 8 hours and a day, so a
 * receiver that's down for a day and a half still gets it.
 */
export const WEBHOOK_RETRY_MINUTES = [5, 30, 120, 480, 1440] as const;

/** How many attempts a delivery gets: the first, and one after each wait. */
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_MINUTES.length + 1;

/** How many days of nothing but failed attempts turn a webhook off. */
export const WEBHOOK_FAILING_DAYS = 3;

/**
 * What can be wrong with a webhook's address:
 * - `too_long`: longer than {@link WEBHOOK_URL_MAX_LENGTH};
 * - `invalid`: not a web address;
 * - `scheme`: neither `https://` nor `http://`;
 * - `credentials`: a user name or password in it (the signature is how a
 *   receiver knows it's Adiutor);
 * - `insecure`: plain `http://` to another computer, in production.
 */
export type WebhookUrlProblem = 'too_long' | 'invalid' | 'scheme' | 'credentials' | 'insecure';

/**
 * What's wrong with a webhook's address, if anything. In production it must
 * be `https://`, or `http://` on this computer, as for the app's own address
 * (`isSecureOrLocalUrl`); outside production plain `http://` is fine, for a
 * receiver in development.
 *
 * @param value - The address as typed.
 * @param options - Where it's checked.
 * @param options.production - Whether Adiutor runs in production.
 * @returns The problem, or `null` when the address is acceptable.
 */
export function webhookUrlProblem(
  value: string,
  options: { production: boolean },
): WebhookUrlProblem | null {
  if (value.length > WEBHOOK_URL_MAX_LENGTH) {
    return 'too_long';
  }
  if (!URL.canParse(value)) {
    return 'invalid';
  }
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'scheme';
  }
  if (url.hostname === '') {
    return 'invalid';
  }
  if (url.username !== '' || url.password !== '') {
    return 'credentials';
  }
  if (options.production && !isSecureOrLocalUrl(url)) {
    return 'insecure';
  }
  return null;
}

/**
 * How an attempt to deliver to a webhook can fail, never with the receiver's
 * own answer:
 * - `timeout`: no answer in time;
 * - `dns`: its host name couldn't be found;
 * - `refused_address`: it points inside Adiutor's own network;
 * - `connection`: the connection was refused or broke off;
 * - `tls`: its certificate or encryption couldn't be trusted;
 * - `redirect`: it answered with a redirect, which is never followed;
 * - `http`: it answered with another status than 2xx (the status is kept);
 * - `unreadable`: its address or secret can't be decrypted any more.
 */
export const WEBHOOK_ERROR_KINDS = [
  'timeout',
  'dns',
  'refused_address',
  'connection',
  'tls',
  'redirect',
  'http',
  'unreadable',
] as const;

/** One way an attempt to deliver to a webhook can fail. */
export type WebhookErrorKind = (typeof WEBHOOK_ERROR_KINDS)[number];
