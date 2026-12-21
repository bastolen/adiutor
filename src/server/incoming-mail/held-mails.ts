/**
 * @file The link to a held mail (decision 0075): the email that asks its
 * person makes it (`heldMailEmailFor`), its page reads the mail without
 * using it (`readHeldMail`), and the page's button raises it as that person
 * (`confirmHeldMail`), through the service every request is raised with, so
 * every rule of raising holds then: their access, the company, the type, the
 * lengths and their limits. A mail held as a reply to the request its
 * subject names is added through the service every reply is sent with, by
 * the same rules. The link works once, for 7 days, and acts for
 * its person alone, without a session, like the Approve and Deny links.
 * Opening the page changes nothing.
 */
import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { DatabaseTransaction } from '@/db';
import { heldMail, heldMailFile, request, user } from '@/db/schema';
import { mustSetUpMfa } from '@/lib/authz/mfa';
import { defined } from '@/lib/defined';
import {
  type HeldMailKind,
  type HeldMailProblem,
  type LeftOutFile,
  type LeftOutFiles,
  MAX_LEFT_OUT_NAMES,
} from '@/lib/incoming-mail';
import { formatRequestNumber } from '@/lib/requests';
import { generateToken, hashToken } from '@/lib/sign-in/tokens';

import { type Actor, loadActor } from '../actor';
import { discardUploads } from '../attachments';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import { assertRateLimit, ipRateLimitKey, RATE_LIMITS } from '../rate-limit';
import { emailRequestType, raiseRequest, replyableRequest, replyToRequest } from '../requests';
import { heldFileKey, type StoredFile } from '../storage';
import { mailHolder } from './hold-mail';
import uploadFilesAs, { type FileToUpload } from './mail-uploads';

/** A company a held mail can be raised in. */
export interface HeldMailCompany {
  /** Its ID, which the page's form sends. */
  id: string;
  /** Its name. */
  name: string;
  /** Its URL name, to tell apart companies of the same name. */
  slug: string;
}

/** The request a held mail is added to as a reply. */
export interface HeldMailTarget {
  /** Its number as people read it, e.g. `AD-12`, which its page's address holds too. */
  reference: string;
}

/** What every held mail that can be confirmed now shows, a new request or a reply. */
interface UsableBase {
  state: 'usable';
  /** Its text, as Markdown that shows it as it was written. */
  body: string;
  /** Its files that are added with it, unless an upload's rules refuse them then. */
  files: { name: string; size: number }[];
  /** Its files that were left out when it came. */
  leftOut: LeftOutFiles | null;
  /** When it came. */
  receivedAt: Date;
}

/**
 * What a held mail's link is now, for its page:
 * - `unknown`: there's no such link (it was never made, or deleted since);
 * - `expired`: it stopped working (after 7 days, or it was ended);
 * - `used`: it was confirmed, as the request it raised or was added to, when that's still there;
 * - `unavailable`: its person can't confirm it any more (their account is gone or
 *   deactivated, or they may no longer raise requests in a company, or reply to the request);
 * - `needsMfa`: their role needs MFA they haven't set up;
 * - `problem`: the mail can't be raised or added as it is ({@link HeldMailProblem});
 * - `usable`: it can be confirmed now, with what it holds: as a new request
 *   (`request`) or as a reply to the request its subject names (`reply`).
 *
 * A mail held as a reply names its request (`target`) only where the page
 * links to it: while it waits, once it was added, and, while its person may
 * still reply there, when it expired or can't be added as it is, so they
 * reply on the request's page instead.
 */
export type HeldMailView =
  | { state: 'unknown' }
  | {
      state: 'unavailable' | 'needsMfa';
      /** What it would have become. */
      kind: HeldMailKind;
    }
  | {
      state: 'expired';
      /** What it would have become. */
      kind: HeldMailKind;
      /** For a reply, the request it would have been added to. */
      target: HeldMailTarget | null;
    }
  | {
      state: 'problem';
      /** What it would have become. */
      kind: HeldMailKind;
      /** Why it can't be raised or added. */
      problem: HeldMailProblem;
      /** For a reply, the request it would have been added to. */
      target: HeldMailTarget | null;
    }
  | {
      state: 'used';
      /** What it became. */
      kind: HeldMailKind;
      /** The request it raised or was added to, when that's still there. */
      target: HeldMailTarget | null;
      /** Its files that were left out, when it came and when it was confirmed. */
      leftOut: LeftOutFiles | null;
    }
  | (UsableBase & {
      kind: 'request';
      /** The title it's raised with. */
      title: string;
      /** Where it can be raised; a choice only with more than one. */
      companies: HeldMailCompany[];
    })
  | (UsableBase & {
      kind: 'reply';
      /** The request it's added to, with its title as it is now. */
      request: HeldMailTarget & { title: string };
    });

/** The request a held reply is added to, joined apart from the request a held mail raised. */
const targetRequest = alias(request, 'held_mail_target');

/**
 * Finds a held mail by its link's token.
 *
 * @param ctx - Service context.
 * @param token - The token from the link.
 * @returns The mail, or `null` when there's none.
 */
async function findHeld(ctx: ServiceContext, token: string) {
  const [found] = await ctx.db
    .select({
      id: heldMail.id,
      userId: heldMail.userId,
      kind: heldMail.kind,
      requestId: heldMail.requestId,
      title: heldMail.title,
      body: heldMail.body,
      problem: heldMail.problem,
      leftOut: heldMail.leftOut,
      createdAt: heldMail.createdAt,
      usedAt: heldMail.usedAt,
      expired: sql<boolean>`${heldMail.expiresAt} <= now()`,
      raisedNumber: request.number,
      targetNumber: targetRequest.number,
    })
    .from(heldMail)
    .leftJoin(request, eq(request.id, heldMail.raisedRequestId))
    .leftJoin(targetRequest, eq(targetRequest.id, heldMail.requestId))
    .where(eq(heldMail.tokenHash, hashToken(token)));
  return found ?? null;
}

/** A held mail as found by its token. */
type FoundHeld = NonNullable<Awaited<ReturnType<typeof findHeld>>>;

/**
 * Notes a lookup with a link that doesn't exist against the visitor's IP
 * address, so links can't be guessed by trying them.
 *
 * @param ctx - Service context.
 * @throws {ServiceError} `rate_limited` past `RATE_LIMITS.heldMailLinkMissesPerIp`.
 */
async function noteMiss(ctx: ServiceContext): Promise<void> {
  await assertRateLimit(
    ctx,
    await ipRateLimitKey(ctx, 'held-mail-miss'),
    RATE_LIMITS.heldMailLinkMissesPerIp,
  );
}

/**
 * A request as a held mail's page names it.
 *
 * @param prefix - The staff's prefix.
 * @param number - The request's number; `null` when there's none.
 * @returns The request's reference, or `null`.
 */
function targetOf(prefix: string, number: number | null): HeldMailTarget | null {
  return number === null ? null : { reference: formatRequestNumber(prefix, number) };
}

/**
 * The request a mail held as a reply would have been added to, for a page
 * that can't add it (expired, or a mail that can't be added as it is): only
 * while its person may still reply there, so the page doesn't point them at
 * a request that's no longer theirs.
 *
 * @param ctx - Service context.
 * @param found - The held mail.
 * @param prefix - The staff's prefix.
 * @returns The request, or `null` for a new request or when they may not reply to it.
 */
async function shownTarget(
  ctx: ServiceContext,
  found: FoundHeld,
  prefix: string,
): Promise<HeldMailTarget | null> {
  if (found.kind !== 'reply' || found.requestId === null) {
    return null;
  }
  const person = await loadActor(ctx.db, found.userId);
  const replyable =
    person && person.deactivatedAt === null
      ? await replyableRequest(ctx, person, found.requestId)
      : null;
  return replyable ? targetOf(prefix, replyable.number) : null;
}

/** What a held mail's link is now, with what confirming it needs while it can. */
type Inspected =
  | { view: Exclude<HeldMailView, { state: 'usable' }> }
  | {
      view: Extract<HeldMailView, { state: 'usable' }>;
      found: FoundHeld & { title: string; body: string };
      person: Actor;
    };

/**
 * Looks at a held mail's link: what it is now, and while it can be
 * confirmed, the mail and its person. A reply also needs its person to be
 * able to reply to its request now (`replyableRequest`).
 *
 * @param ctx - Service context.
 * @param token - The token from the link.
 * @returns What it is.
 * @throws {ServiceError} `rate_limited` when the visitor has tried too many unknown links.
 */
async function inspect(ctx: ServiceContext, token: string): Promise<Inspected> {
  const found = await findHeld(ctx, token);
  if (!found) {
    await noteMiss(ctx);
    return { view: { state: 'unknown' } };
  }
  const { kind } = found;
  const prefix = await getRequestPrefix(ctx.db);
  if (found.usedAt !== null) {
    return {
      view: {
        state: 'used',
        kind,
        target: targetOf(prefix, kind === 'reply' ? found.targetNumber : found.raisedNumber),
        leftOut: found.leftOut,
      },
    };
  }
  if (found.expired) {
    return { view: { state: 'expired', kind, target: await shownTarget(ctx, found, prefix) } };
  }
  if (found.problem !== null || found.body === null) {
    return {
      view: {
        state: 'problem',
        kind,
        problem: found.problem ?? 'empty',
        target: await shownTarget(ctx, found, prefix),
      },
    };
  }
  const person = await loadActor(ctx.db, found.userId);
  const holder = person ? await mailHolder(ctx, { from: person.email }) : null;
  if (!person || !holder) {
    return { view: { state: 'unavailable', kind } };
  }
  if (mustSetUpMfa(person)) {
    return { view: { state: 'needsMfa', kind } };
  }
  const files = await ctx.db
    .select({ name: heldMailFile.name, size: heldMailFile.size })
    .from(heldMailFile)
    .where(eq(heldMailFile.heldMailId, found.id))
    .orderBy(asc(heldMailFile.position));
  const base = {
    state: 'usable',
    body: found.body,
    files,
    leftOut: found.leftOut,
    receivedAt: found.createdAt,
  } as const;
  const title = defined(found.title, 'the title of a held mail');
  const inspected = { found: { ...found, title, body: found.body }, person };
  if (kind === 'request') {
    return {
      view: {
        ...base,
        kind,
        title,
        companies: holder.companies.map(({ id, name, slug }) => ({ id, name, slug })),
      },
      ...inspected,
    };
  }
  const replyable =
    found.requestId === null ? null : await replyableRequest(ctx, person, found.requestId);
  if (!replyable) {
    return { view: { state: 'unavailable', kind } };
  }
  return {
    view: {
      ...base,
      kind,
      request: {
        reference: formatRequestNumber(prefix, replyable.number),
        title: replyable.title,
      },
    },
    ...inspected,
  };
}

/**
 * Reads a held mail's link for its page, without using it.
 *
 * @param ctx - Service context.
 * @param token - The token from the link.
 * @returns What the link is now.
 * @throws {ServiceError} `rate_limited` when the visitor has tried too many unknown links.
 */
export async function readHeldMail(ctx: ServiceContext, token: string): Promise<HeldMailView> {
  return (await inspect(ctx, token)).view;
}

/**
 * Reads a stored file whole.
 *
 * @param stored - The file, as the storage gives it.
 * @returns Its bytes.
 */
async function bytesOf(stored: StoredFile): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(stored.body).arrayBuffer());
}

/**
 * A held mail's files, as uploads read them from the storage once their
 * checks that need no reading pass.
 *
 * @param ctx - Service context.
 * @param heldMailId - The held mail.
 * @returns The files, in the order the mail held them.
 */
async function heldFiles(ctx: ServiceContext, heldMailId: string): Promise<FileToUpload[]> {
  const rows = await ctx.db
    .select({ id: heldMailFile.id, name: heldMailFile.name, size: heldMailFile.size })
    .from(heldMailFile)
    .where(eq(heldMailFile.heldMailId, heldMailId))
    .orderBy(asc(heldMailFile.position));
  return rows.map(({ id, name, size }) => {
    let lost = false;
    return {
      name,
      size,
      /**
       * Reads the file from the storage it was kept in.
       *
       * @returns Its bytes, or `null` when the storage no longer has it.
       */
      read: async () => {
        const storage = ctx.storage ? await ctx.storage() : null;
        const stored = storage ? await storage.get(heldFileKey(id)) : null;
        lost = stored === null;
        return stored ? bytesOf(stored) : null;
      },
      /**
       * Whether the storage no longer had it when it was read.
       *
       * @returns Whether it was gone.
       */
      lost: () => lost,
    };
  });
}

/**
 * Puts the files left out when a mail was confirmed after those left out
 * when it came, keeping the first `MAX_LEFT_OUT_NAMES` by name.
 *
 * @param earlier - Those left out when it came.
 * @param now - Those left out when it was confirmed.
 * @returns Both; `null` when none was left out.
 */
function withLeftOut(
  earlier: LeftOutFiles | null,
  now: readonly LeftOutFile[],
): LeftOutFiles | null {
  const files = [...(earlier?.files ?? []), ...now];
  const more = (earlier?.more ?? 0) + Math.max(0, files.length - MAX_LEFT_OUT_NAMES);
  return files.length === 0 && more === 0
    ? null
    : { files: files.slice(0, MAX_LEFT_OUT_NAMES), more };
}

/**
 * Deletes a held mail's files once it's confirmed: from the storage first,
 * then their rows. Never fails: what it couldn't delete, the hourly
 * `attachment-files` job deletes, as it does the files of every held mail
 * that was confirmed or expired.
 *
 * @param ctx - Service context.
 * @param heldMailId - The held mail.
 */
async function deleteHeldFiles(ctx: ServiceContext, heldMailId: string): Promise<void> {
  try {
    const storage = ctx.storage ? await ctx.storage() : null;
    const rows = await ctx.db
      .select({ id: heldMailFile.id })
      .from(heldMailFile)
      .where(eq(heldMailFile.heldMailId, heldMailId));
    if (!storage || rows.length === 0) {
      return;
    }
    await Promise.all(rows.map(({ id }) => storage.delete(heldFileKey(id))));
    await ctx.db.delete(heldMailFile).where(eq(heldMailFile.heldMailId, heldMailId));
  } catch {
    // Left for the hourly job.
  }
}

/** Thrown when a held mail's link was used, or ended, while it was being raised. */
class UsedMeanwhile extends Error {}

/**
 * Confirms a held mail as its person, once they pressed the page's button.
 * A new request is raised in the company they chose (or their only one),
 * with the type chosen for requests raised by email (`emailRequestType`) and
 * "by email" on it; a reply is added to the request its subject named, "by
 * email" too, through the service every reply is sent with. Its files are
 * uploaded as them once every check of raising or replying passed, with
 * every rule of an upload; a file refused then is left out, and named on the
 * page afterwards. The link is used in the request's or the reply's
 * transaction, while it's unused and unexpired, so a second press adds
 * nothing. A link that can't confirm changes nothing and says why, and so
 * does a press refused although the link still could (a company chosen that
 * was deactivated meanwhile, a type archived as it was raised).
 *
 * @param ctx - Service context.
 * @param token - The token from the link.
 * @param input - What the page's form sent.
 * @param input.company - The company a new request is raised in, when the person may raise in
 *   more than one.
 * @returns What the link is now: `used` once it raised the request or added the reply.
 * @throws {ServiceError} `rate_limited` when the visitor has tried too many unknown links, or
 *   the person has raised too many requests or sent too many replies; `invalid` without a
 *   company when a new request has a choice (`errors.heldMail.companyRequired`); `conflict`
 *   when raising or replying was refused but the link could still be confirmed: something
 *   changed since the page was read (`errors.heldMail.changed`).
 */
export async function confirmHeldMail(
  ctx: ServiceContext,
  token: string,
  input: { company?: string | null },
): Promise<HeldMailView> {
  const inspected = await inspect(ctx, token);
  if (!('found' in inspected)) {
    return inspected.view;
  }
  const { view, found, person } = inspected;
  let companyId: string | null = null;
  if (view.kind === 'request') {
    const only = view.companies.length === 1 ? view.companies[0]?.id : undefined;
    companyId = input.company || only || null;
    if (!companyId) {
      throw new ServiceError('invalid', 'errors.heldMail.companyRequired');
    }
  }
  const files = await heldFiles(ctx, found.id);
  // The uploads so far: discarded whenever the mail isn't stored, whatever stopped it.
  const uploads: string[] = [];
  let leftOut: LeftOutFile[] = [];
  let outcome: 'stored' | 'usedMeanwhile' | null = null;

  /**
   * Uploads the mail's files as its person, once every check of raising or replying passed.
   *
   * @returns The uploads, for the request or the reply to claim.
   */
  const uploadFiles = async () => {
    leftOut = await uploadFilesAs(ctx, person, files, uploads);
    return [...uploads];
  };

  /**
   * Notes the link used, with the request it raised and the files left out, in the request's
   * or the reply's transaction, while it's still unused and unexpired, and clears the mail's
   * title and text: the request or the reply holds them now.
   *
   * @param tx - That transaction.
   * @param raisedRequestId - The request it raised; `null` for a reply.
   * @throws {UsedMeanwhile} When it was used or ended meanwhile.
   */
  const markUsed = async (tx: DatabaseTransaction, raisedRequestId: string | null = null) => {
    const used = await tx
      .update(heldMail)
      .set({
        usedAt: sql`now()`,
        raisedRequestId,
        title: null,
        body: null,
        leftOut: withLeftOut(found.leftOut, leftOut),
      })
      .where(
        and(eq(heldMail.id, found.id), isNull(heldMail.usedAt), gt(heldMail.expiresAt, sql`now()`)),
      )
      .returning({ id: heldMail.id });
    if (used.length === 0) {
      throw new UsedMeanwhile();
    }
  };

  try {
    if (view.kind === 'reply') {
      await replyToRequest(
        ctx,
        person,
        { request: defined(found.requestId, 'the request of a held reply'), body: found.body },
        { via: 'email', uploadFiles, onStored: markUsed },
      );
    } else {
      // The last type that isn't archived can't be archived, so there's always one.
      const type = defined(await emailRequestType(ctx.db), 'the type of a request raised by email');
      /**
       * Notes the link used with the request it raised.
       *
       * @param tx - The request's transaction.
       * @param raised - The request.
       * @param raised.id - Its ID.
       * @returns Once it's noted.
       */
      const markRaised = (tx: DatabaseTransaction, raised: { id: string }) =>
        markUsed(tx, raised.id);
      await raiseRequest(
        ctx,
        person,
        {
          companyId: defined(companyId, 'the company of a held mail'),
          title: found.title,
          description: found.body,
          type,
        },
        { via: 'email', uploadFiles, onStored: markRaised },
      );
    }
    outcome = 'stored';
  } catch (error) {
    if (error instanceof UsedMeanwhile) {
      outcome = 'usedMeanwhile';
      return await readHeldMail(ctx, token);
    }
    if (
      error instanceof ServiceError &&
      (error.code === 'not_found' ||
        error.code === 'forbidden' ||
        error.key === 'errors.companyDeactivated' ||
        error.key === 'errors.requestTypes.unavailable')
    ) {
      // They may no longer raise it there, or reply to the request, or the type was archived.
      // When the link itself can't be confirmed now, its page says why; otherwise the page
      // would offer the mail again as if nothing happened, so the press says what stopped it.
      const now = await inspect(ctx, token);
      if (!('found' in now)) {
        return now.view;
      }
      throw new ServiceError('conflict', 'errors.heldMail.changed');
    }
    throw error;
  } finally {
    // Not stored, or stored by a press at the same moment, whose own uploads it claimed. Only
    // that one gives back the hits they counted, as it counted its own.
    if (outcome !== 'stored') {
      await discardUploads(ctx, person, uploads, { giveBackHits: outcome === 'usedMeanwhile' });
    }
  }
  await deleteHeldFiles(ctx, found.id);
  return readHeldMail(ctx, token);
}

/** What the email that asks a held mail's person needs. */
export interface HeldMailEmail {
  /** Their account's own address. */
  to: string;
  /** Their saved language, when they chose one. */
  locale: string | null;
  /** Their saved time zone, when they chose one. */
  timeZone: string | null;
  /** Their own time format, when they chose one. */
  timeFormat: string | null;
  /** Their ID. */
  userId: string;
  /** What the mail becomes. */
  kind: HeldMailKind;
  /** For a reply, the request it's added to, as people read its number (`AD-12`). */
  reference: string | null;
  /** When the mail came. */
  receivedAt: Date;
  /** The new token of the link to its page: only its hash is stored. */
  token: string;
}

/**
 * Makes the link for the email that asks a held mail's person, when it's
 * sent: a new token each time, whose hash replaces any earlier one's, so only
 * the email sent last works. Nothing for a mail that was never held (a run
 * that stopped before its files were written), was confirmed, expired or is
 * gone, or a person who can no longer raise requests by email (or, for a
 * reply, reply to its request).
 *
 * @param ctx - Service context.
 * @param heldMailId - The held mail.
 * @returns What the email needs, or `null` when it isn't sent.
 */
export async function heldMailEmailFor(
  ctx: ServiceContext,
  heldMailId: string,
): Promise<HeldMailEmail | null> {
  const [found] = await ctx.db
    .select({
      userId: heldMail.userId,
      kind: heldMail.kind,
      requestId: heldMail.requestId,
      receivedAt: heldMail.createdAt,
      locale: user.locale,
      timeZone: user.timeZone,
      timeFormat: user.timeFormat,
    })
    .from(heldMail)
    .innerJoin(user, eq(user.id, heldMail.userId))
    .where(
      and(
        eq(heldMail.id, heldMailId),
        isNotNull(heldMail.heldAt),
        isNull(heldMail.usedAt),
        gt(heldMail.expiresAt, sql`now()`),
      ),
    );
  const person = found ? await loadActor(ctx.db, found.userId) : null;
  if (!found || !person || !(await mailHolder(ctx, { from: person.email }))) {
    return null;
  }
  let reference: string | null = null;
  if (found.kind === 'reply') {
    const replyable =
      found.requestId === null ? null : await replyableRequest(ctx, person, found.requestId);
    if (!replyable) {
      return null;
    }
    reference = formatRequestNumber(await getRequestPrefix(ctx.db), replyable.number);
  }
  const token = generateToken();
  const made = await ctx.db
    .update(heldMail)
    .set({ tokenHash: hashToken(token) })
    .where(and(eq(heldMail.id, heldMailId), isNull(heldMail.usedAt)))
    .returning({ id: heldMail.id });
  if (made.length === 0) {
    return null;
  }
  return {
    to: person.email,
    locale: found.locale,
    timeZone: found.timeZone,
    timeFormat: found.timeFormat,
    userId: person.id,
    kind: found.kind,
    reference,
    receivedAt: found.receivedAt,
    token,
  };
}
