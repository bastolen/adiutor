/**
 * @file What the integration tests of copies of a company's data share:
 * their context, people who may make one, and making and downloading one as
 * the jobs and the route do.
 */
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';

import { companyCopy } from '@/db/schema';
import type { CompanyCopyKind } from '@/lib/company-copy';
import { defined } from '@/lib/defined';

import { unzipped } from '../../../tests/files/zips';
import {
  actorFor,
  enableTwoFactor,
  memberActor,
  sendQueuedEmails,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import type { FileStorage } from '../storage';
import { startCompanyCopy } from './copies';
import openCompanyCopy from './download';

/** The tests' context, and the emails and files it holds. */
export const { ctx, db, sent, storage } = setupTestContext();

/**
 * Signs someone in with a second step they confirmed just now, which making
 * and downloading a copy needs.
 *
 * @param userId - The user.
 * @returns The actor.
 */
export async function confirmed(userId: string): Promise<Actor> {
  await enableTwoFactor(db, userId);
  return actorFor(db, userId, { confirmedAt: new Date() });
}

/**
 * Makes someone a company's Admin, confirmed just now.
 *
 * @param companyId - The company.
 * @returns The actor.
 */
export async function companyAdmin(companyId: string): Promise<Actor> {
  return confirmed((await memberActor(db, companyId, 'admin')).id);
}

/**
 * Creates a staff Admin, confirmed just now.
 *
 * @returns The actor.
 */
export async function staffAdmin(): Promise<Actor> {
  return confirmed((await staffActor(db, 'platform_admin')).id);
}

/**
 * Reads a company's latest copy.
 *
 * @param companyId - The company.
 * @returns Its row, or `undefined` when it has none.
 */
export async function latestCopy(companyId: string) {
  const rows = await db
    .select()
    .from(companyCopy)
    .where(eq(companyCopy.companyId, companyId))
    .orderBy(companyCopy.id);
  return rows.at(-1);
}

/**
 * Runs the queue as two ticks do: a kind of job with nothing due sits out
 * the rest of its tick, so the email about a copy goes with the next one.
 */
export async function runJobs(): Promise<void> {
  await sendQueuedEmails(ctx);
  await sendQueuedEmails(ctx);
}

/**
 * Makes a whole copy: asks for it and runs its jobs, the email too.
 *
 * @param actor - Who asks.
 * @param companyId - The company.
 * @param kind - Whose copy.
 * @returns The copy's row.
 */
export async function madeCopy(actor: Actor, companyId: string, kind: CompanyCopyKind = 'company') {
  await startCompanyCopy(ctx, actor, { company: companyId, kind });
  await runJobs();
  return defined(await latestCopy(companyId), 'the copy');
}

/**
 * Downloads a part of a copy and unpacks it.
 *
 * @param actor - Who downloads it.
 * @param companyId - The company.
 * @param copyId - The copy.
 * @param options - What differs from the first part with the tests' context.
 * @param options.part - The part.
 * @param options.context - The context.
 * @returns Each file's text by its path.
 */
export async function downloaded(
  actor: Actor,
  companyId: string,
  copyId: string,
  { part = 1, context = ctx }: { part?: number; context?: ServiceContext } = {},
): Promise<Map<string, string>> {
  const download = await openCompanyCopy(context, actor, {
    company: companyId,
    copy: copyId,
    part: String(part),
  });
  const bytes = await new Response(download.stream(new AbortController().signal)).bytes();
  return new Map([...unzipped(bytes)].map(([path, data]) => [path, data.toString('utf8')]));
}

/**
 * The tests' context with another storage.
 *
 * @param changed - The storage; `null` for none.
 * @returns The context.
 */
export function withStorage(changed: FileStorage | null): ServiceContext {
  return { ...ctx, storage: vi.fn(() => Promise.resolve(changed)) };
}

/**
 * The tests' context with a storage that reads files its own way.
 *
 * @param get - Reads a file instead of the storage.
 * @returns The context.
 */
export function readingWith(get: FileStorage['get']): ServiceContext {
  const changed = new Proxy(storage, {
    /**
     * Gives everything of the storage but its `get`.
     *
     * @param target - The storage.
     * @param key - What's asked for.
     * @returns It.
     */
    get: (target, key) => (key === 'get' ? get : Reflect.get(target, key)),
  });
  return withStorage(changed);
}
