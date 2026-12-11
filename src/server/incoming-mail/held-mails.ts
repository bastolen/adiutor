/**
 * @file The link to a held mail (decision 0075): the email that asks its
 * person makes it (`heldMailEmailFor`), its page reads the mail without
 * using it (`readHeldMail`), and the page's button raises it as that person
 * (`confirmHeldMail`), through the service every request is raised with, so
 * every rule of raising holds then: their access, the company, the type, the
 * lengths and their limits. The link works once, for 7 days, and acts for
 * its person alone, without a session, like the Approve and Deny links.
 * Opening the page changes nothing.
 */
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';

import { heldMail, heldMailFile, request, user } from '@/db/schema';
import { mustSetUpMfa } from '@/lib/authz/mfa';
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
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import { assertRateLimit, ipRateLimitKey, RATE_LIMITS } from '../rate-limit';
import { discardUploads, emailRequestType, raiseRequest } from '../requests';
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

/**
 * What a held mail's link is now, for its page:
 * - `unknown`: there's no such link (it was never made, or deleted since);
 * - `expired`: it stopped working (after 7 days, or it was ended);
 * - `used`: it was confirmed, as the request it was raised as, when that's still there;
 * - `unavailable`: its person can't raise it any more (their account is gone or
 *   deactivated, or they may no longer raise requests in a company);
 * - `needsMfa`: their role needs MFA they haven't set up;
 * - `problem`: the mail can't be raised as it is ({@link HeldMailProblem});
 * - `usable`: it can be raised now, with what it holds.
 */
export type HeldMailView =
  | { state: 'unknown' | 'expired' | 'unavailable' | 'needsMfa' }
  | {
      state: 'problem';
      /** Why it can't be raised. */
      problem: HeldMailProblem;
    }
  | {
      state: 'used';
      /** What it became. */
      kind: HeldMailKind;
      /** The request's number, when it's still there. */
      number: number | null;
      /** The number as people read it, e.g. `AD-12`. */
      reference: string | null;
      /** Its files that were left out, when it came and when it was confirmed. */
      leftOut: LeftOutFiles | null;
    }
  | {
      state: 'usable';
      /** What it becomes. */
      kind: HeldMailKind;
      /** The title it's raised with. */
      title: string;
      /** Its text, as Markdown that shows it as it was written. */
      body: string;
      /** Its files that are added with it, unless an upload's rules refuse them then. */
      files: { name: string; size: number }[];
      /** Its files that were left out when it came. */
      leftOut: LeftOutFiles | null;
      /** Where it can be raised; a choice only with more than one. */
      companies: HeldMailCompany[];
      /** When it came. */
      receivedAt: Date;
    };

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
      title: heldMail.title,
      body: heldMail.body,
      problem: heldMail.problem,
      leftOut: heldMail.leftOut,
      createdAt: heldMail.createdAt,
      usedAt: heldMail.usedAt,
      expired: sql<boolean>`${heldMail.expiresAt} <= now()`,
      number: request.number,
    })
    .from(heldMail)
    .leftJoin(request, eq(request.id, heldMail.raisedRequestId))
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

/** What a held mail's link is now, with what raising it needs while it can. */
type Inspected =
  | { view: Exclude<HeldMailView, { state: 'usable' }> }
  | {
      view: Extract<HeldMailView, { state: 'usable' }>;
      found: FoundHeld & { body: string };
      person: Actor;
    };

/**
 * Looks at a held mail's link: what it is now, and while it can be raised,
 * the mail and its person.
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
  if (found.usedAt !== null) {
    const prefix = found.number === null ? null : await getRequestPrefix(ctx.db);
    return {
      view: {
        state: 'used',
        kind: found.kind,
        number: found.number,
        reference:
          found.number === null || prefix === null
            ? null
            : formatRequestNumber(prefix, found.number),
        leftOut: found.leftOut,
      },
    };
  }
  if (found.expired) {
    return { view: { state: 'expired' } };
  }
  if (found.problem !== null || found.body === null) {
    return { view: { state: 'problem', problem: found.problem ?? 'empty' } };
  }
  const person = await loadActor(ctx.db, found.userId);
  const holder = person ? await mailHolder(ctx, { from: person.email }) : null;
  if (!person || !holder) {
    return { view: { state: 'unavailable' } };
  }
  if (mustSetUpMfa(person)) {
    return { view: { state: 'needsMfa' } };
  }
  const files = await ctx.db
    .select({ name: heldMailFile.name, size: heldMailFile.size })
    .from(heldMailFile)
    .where(eq(heldMailFile.heldMailId, found.id))
    .orderBy(asc(heldMailFile.position));
  return {
    view: {
      state: 'usable',
      kind: found.kind,
      title: found.title,
      body: found.body,
      files,
      leftOut: found.leftOut,
      companies: holder.companies.map(({ id, name, slug }) => ({ id, name, slug })),
      receivedAt: found.createdAt,
    },
    found: { ...found, body: found.body },
    person,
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
 * Raises a held mail as its person, once they pressed the page's button: as
 * a new request in the company they chose (or their only one), with the type
 * chosen for requests raised by email (`emailRequestType`) and "by email" on
 * it. Its files are uploaded as them once every check of raising passed, with
 * every rule of an upload; a file refused then is left out, and named on the
 * page afterwards. The link is used in the request's transaction, while it's
 * unused and unexpired, so a second press raises nothing. A link that can't
 * raise changes nothing and says why.
 *
 * @param ctx - Service context.
 * @param token - The token from the link.
 * @param input - What the page's form sent.
 * @param input.company - The company it's raised in, when the person may raise in more than one.
 * @returns What the link is now: `used` once it raised the request.
 * @throws {ServiceError} `rate_limited` when the visitor has tried too many unknown links, or
 *   the person has raised too many requests; `invalid` without a company when there's a choice
 *   (`errors.heldMail.companyRequired`).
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
  const only = view.companies.length === 1 ? view.companies[0]?.id : undefined;
  const companyId = input.company || only;
  if (!companyId) {
    throw new ServiceError('invalid', 'errors.heldMail.companyRequired');
  }
  const type = await emailRequestType(ctx.db);
  const files = await heldFiles(ctx, found.id);
  // The uploads so far: discarded whenever the request isn't stored, whatever stopped it.
  const uploads: string[] = [];
  let leftOut: LeftOutFile[] = [];
  let outcome: 'raised' | 'usedMeanwhile' | null = null;
  try {
    await raiseRequest(
      ctx,
      person,
      { companyId, title: found.title, description: found.body, type: type ?? '' },
      {
        via: 'email',
        /**
         * Uploads the mail's files as its person, once every check of raising passed.
         *
         * @returns The uploads, for the request to claim.
         */
        uploadFiles: async () => {
          leftOut = await uploadFilesAs(ctx, person, files, uploads);
          return [...uploads];
        },
        /**
         * Notes the link used, with the request and the files left out, in the request's
         * transaction, while it's still unused and unexpired.
         *
         * @param tx - The request's transaction.
         * @param raised - The new request.
         * @throws {UsedMeanwhile} When it was used or ended meanwhile.
         */
        onStored: async (tx, raised) => {
          const used = await tx
            .update(heldMail)
            .set({
              usedAt: sql`now()`,
              raisedRequestId: raised.id,
              leftOut: withLeftOut(found.leftOut, leftOut),
            })
            .where(
              and(
                eq(heldMail.id, found.id),
                isNull(heldMail.usedAt),
                gt(heldMail.expiresAt, sql`now()`),
              ),
            )
            .returning({ id: heldMail.id });
          if (used.length === 0) {
            throw new UsedMeanwhile();
          }
        },
      },
    );
    outcome = 'raised';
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
      // They may no longer raise it there, or there's no type to give.
      return { state: 'unavailable' };
    }
    throw error;
  } finally {
    // Not raised, or raised by a press at the same moment, whose own uploads it claimed. Only
    // that one gives back the hits they counted, as it counted its own.
    if (outcome !== 'raised') {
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
  /** Their ID. */
  userId: string;
  /** What the mail becomes. */
  kind: HeldMailKind;
  /** When the mail came. */
  receivedAt: Date;
  /** The new token of the link to its page: only its hash is stored. */
  token: string;
}

/**
 * Makes the link for the email that asks a held mail's person, when it's
 * sent: a new token each time, whose hash replaces any earlier one's, so only
 * the email sent last works. Nothing for a mail that was confirmed, expired
 * or is gone, or a person who can no longer raise requests by email.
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
      receivedAt: heldMail.createdAt,
      locale: user.locale,
      timeZone: user.timeZone,
    })
    .from(heldMail)
    .innerJoin(user, eq(user.id, heldMail.userId))
    .where(
      and(eq(heldMail.id, heldMailId), isNull(heldMail.usedAt), gt(heldMail.expiresAt, sql`now()`)),
    );
  const person = found ? await loadActor(ctx.db, found.userId) : null;
  if (!found || !person || !(await mailHolder(ctx, { from: person.email }))) {
    return null;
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
    userId: person.id,
    kind: found.kind,
    receivedAt: found.receivedAt,
    token,
  };
}
