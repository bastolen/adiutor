/**
 * @file Deleting a company for good (decision 0104): a staff Admin plans it
 * for a deactivated company, it waits `DELETION_WAIT_DAYS`, during which any
 * staff Admin can cancel it, and the `planned-deletions` job then deletes it.
 * The job works above this module and the requests': it starts what's due
 * ({@link startCompanyDeletion}), has the requests delete themselves a few
 * at a time, deletes the accounts of the people who were only there when
 * that was chosen ({@link eraseNextAccountOf}), and ends here
 * ({@link finishCompanyDeletion}). From the moment it's started the company
 * and its requests are "not found" for everyone, so nobody reads one that's
 * half gone, and nothing can stop it.
 *
 * Planning, cancelling, reactivating and every step of the job hold the
 * company's row, so they take turns. The company's row comes first in the
 * lock order, then the people's rows, then the copies' lock, then requests'.
 */
import { and, asc, eq, isNull, lte, notInArray, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { auditEvent, company, membership, plannedDeletion, request, user } from '@/db/schema';
import { DELETION_WAIT_DAYS } from '@/lib/deletion';

import {
  assertMayDeleteForGood,
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
  getCompanyAccess,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { forgetCompanyCopies, lockCompanyCopies } from '../forget-company-copies';
import { tellStaffAdminsOfPlannedDeletion } from '../planned-deletion-notice';
import { eraseAccount, type ErasedAccount } from './user-admin';

/** The longest name typed to confirm that's compared at all; a company's name is far shorter. */
const MAX_TYPED_NAME = 500;

/** A company's planned deletion, as the staff read it on its page. */
export interface CompanyDeletion {
  /** When it's due. */
  dueAt: Date;
  /** Whether the accounts of the people who are only at the company go too. */
  deleteAccounts: boolean;
}

/**
 * The people whose accounts go with a company when that was chosen: at that
 * company, on no other and not on the staff. Worked out when it's asked, so
 * someone who joined another company or the staff meanwhile stays.
 *
 * @param companyId - The company.
 * @returns The condition on `user`.
 */
function onlyAt(companyId: string) {
  return and(
    isNull(user.platformRole),
    sql`exists (select 1 from ${membership} where ${membership.userId} = ${user.id} and ${membership.companyId} = ${companyId})`,
    sql`not exists (select 1 from ${membership} as other where other.user_id = ${user.id} and other.company_id <> ${companyId})`,
  );
}

/**
 * Counts the people whose accounts would go with the company, for the
 * dialog that plans its deletion.
 *
 * @param db - Database client.
 * @param companyId - The company.
 * @returns How many.
 */
async function countOnlyAt(db: DatabaseOrTransaction, companyId: string): Promise<number> {
  return db.$count(user, onlyAt(companyId));
}

/**
 * Whether a name typed to confirm is the company's: the same once spaces
 * around it are left out, in any case.
 *
 * @param typed - What was typed.
 * @param name - The company's name.
 * @returns Whether it matches.
 */
function namesCompany(typed: string, name: string): boolean {
  return (
    typed.length <= MAX_TYPED_NAME &&
    typed.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()
  );
}

/**
 * Locks a company's row for a change to its deletion, as the first lock of
 * the transaction, so planning, cancelling, reactivating and the job take
 * turns.
 *
 * @param tx - The transaction.
 * @param companyId - The company.
 * @returns What the change needs of it.
 * @throws {ServiceError} `not_found` when it's gone or its deletion has started.
 */
async function lockCompany(tx: DatabaseTransaction, companyId: string) {
  const [locked] = await tx
    .select({
      name: company.name,
      deactivatedAt: company.deactivatedAt,
      deletionStartedAt: company.deletionStartedAt,
    })
    .from(company)
    .where(eq(company.id, companyId))
    .for('no key update');
  if (!locked || locked.deletionStartedAt !== null) {
    throw notFoundError();
  }
  return locked;
}

/**
 * Reads a company's planned deletion for its page, for the staff who see
 * the notice: those who may deactivate it. Nobody at the company reads of
 * it.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param companyRef - The company's ID or URL name.
 * @returns The planned deletion, or `null` when there's none or it isn't for them.
 * @throws {ServiceError} `not_found` when the company isn't theirs to see.
 */
export async function readCompanyDeletion(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string,
): Promise<CompanyDeletion | null> {
  const access = await getCompanyAccess(ctx.db, actor, companyRef);
  if (!access.permissions.has('company:deactivate')) {
    return null;
  }
  const [planned] = await ctx.db
    .select({ dueAt: plannedDeletion.dueAt, deleteAccounts: plannedDeletion.deleteAccounts })
    .from(plannedDeletion)
    .where(eq(plannedDeletion.companyId, access.company.id));
  return planned ?? null;
}

/**
 * How many people's accounts could go with the company, for the dialog that
 * plans its deletion.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:delete` (staff Admins).
 * @param companyRef - The company's ID or URL name.
 * @returns How many are at that company alone, and not on the staff.
 * @throws {ServiceError} `not_found`, `forbidden`.
 */
export async function countAccountsOnlyAt(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string,
): Promise<number> {
  const access = await getCompanyAccess(ctx.db, actor, companyRef);
  assertPermission(access.permissions, 'company:delete');
  return countOnlyAt(ctx.db, access.company.id);
}

/**
 * Plans to delete a deactivated company for good, with its requests and all
 * they hold, and, if chosen, the accounts of the people who are only there,
 * and emails the other staff Admins, who can cancel it as well.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:delete` (staff Admins), and a confirmation with
 *   their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.company - The company's ID or URL name.
 * @param input.confirmName - Its name as they typed it to confirm.
 * @param input.deleteAccounts - Whether the accounts of the people who are only there go too.
 * @returns The company's name, and when it's due, for the confirmation.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found`, `forbidden`,
 *   `invalid` when the name typed isn't the company's (`errors.deletion.wrongName`) or it isn't
 *   deactivated (`errors.deletion.deactivateFirst`), `confirmation_required`, `rate_limited` past
 *   `RATE_LIMITS.deletionsPerUser`, `conflict` when it's planned already
 *   (`errors.deletion.companyAlreadyPlanned`).
 */
export async function planCompanyDeletion(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string; confirmName: string; deleteAccounts: boolean },
): Promise<{ name: string; dueAt: Date }> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, 'company:delete');
  if (!namesCompany(input.confirmName, access.company.name)) {
    throw new ServiceError('invalid', 'errors.deletion.wrongName');
  }
  await assertMayDeleteForGood(ctx, actor);

  const companyId = access.company.id;
  return ctx.db.transaction(async (tx) => {
    const locked = await lockCompany(tx, companyId);
    await assertStillManages(tx, actor, companyId, 'company:delete', { asStaff: true });
    if (locked.deactivatedAt === null) {
      throw new ServiceError('invalid', 'errors.deletion.deactivateFirst');
    }
    const [planned] = await tx
      .insert(plannedDeletion)
      .values({
        companyId,
        deleteAccounts: input.deleteAccounts,
        dueAt: sql`now() + make_interval(days => ${DELETION_WAIT_DAYS})`,
        plannedBy: actor.id,
      })
      .onConflictDoNothing({ target: plannedDeletion.companyId })
      .returning({ id: plannedDeletion.id, dueAt: plannedDeletion.dueAt });
    if (!planned) {
      throw new ServiceError('conflict', 'errors.deletion.companyAlreadyPlanned');
    }
    await recordEvent(
      ctx,
      {
        action: 'company_deletion_planned',
        actorUserId: actor.id,
        targetUserId: null,
        companyId,
        details: { name: locked.name, deleteAccounts: input.deleteAccounts },
      },
      tx,
    );
    await tellStaffAdminsOfPlannedDeletion(tx, { deletionId: planned.id, byUserId: actor.id });
    return { name: locked.name, dueAt: planned.dueAt };
  });
}

/**
 * Cancels a company's planned deletion, which leaves it deactivated. It asks
 * for no confirmation with a second step: it gives nothing away, and
 * stopping a mistake shouldn't wait for one.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:delete` (staff Admins).
 * @param input - Form input.
 * @param input.company - The company's ID or URL name.
 * @returns Whether it was still planned (someone else may have cancelled it).
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `forbidden`, `not_found`, also
 *   once the deletion has started.
 */
export async function cancelCompanyDeletion(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, 'company:delete');
  const companyId = access.company.id;
  return ctx.db.transaction(async (tx) => {
    const locked = await lockCompany(tx, companyId);
    await assertStillManages(tx, actor, companyId, 'company:delete', { asStaff: true });
    const cancelled = await tx
      .delete(plannedDeletion)
      .where(eq(plannedDeletion.companyId, companyId))
      .returning({ id: plannedDeletion.id });
    if (cancelled.length === 0) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      {
        action: 'company_deletion_cancelled',
        actorUserId: actor.id,
        targetUserId: null,
        companyId,
        details: { name: locked.name },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Whether a company has a planned deletion, read in a transaction that holds
 * its row: reactivating it is refused until the deletion is cancelled.
 *
 * @param tx - The transaction.
 * @param companyId - The company.
 * @returns Whether one is planned.
 */
export async function hasPlannedDeletion(
  tx: DatabaseTransaction,
  companyId: string,
): Promise<boolean> {
  return (await tx.$count(plannedDeletion, eq(plannedDeletion.companyId, companyId))) > 0;
}

/**
 * Finds the next company whose deletion is due: first one that an earlier
 * run started and didn't finish, then the one that has been due longest.
 *
 * @param ctx - Service context, or just a database client.
 * @param ctx.db - Where to look.
 * @param except - Companies to pass over, since this run is done with them.
 * @returns Its ID, or `null` when nothing is due.
 */
export async function nextCompanyToDelete(
  ctx: Pick<ServiceContext, 'db'>,
  except: readonly string[],
): Promise<string | null> {
  const [found] = await ctx.db
    .select({ id: company.id })
    .from(plannedDeletion)
    .innerJoin(company, eq(company.id, plannedDeletion.companyId))
    .where(
      and(
        lte(plannedDeletion.dueAt, sql`now()`),
        except.length > 0 ? notInArray(company.id, [...except]) : undefined,
      ),
    )
    .orderBy(sql`${company.deletionStartedAt} asc nulls last`, asc(plannedDeletion.dueAt))
    .limit(1);
  return found?.id ?? null;
}

/**
 * Starts a company's deletion if it's still planned, due and deactivated
 * while its row is locked, so it takes turns with cancelling it and with
 * reactivating it. One that was started before stays started. Starting it
 * throws away every copy of the company's data.
 *
 * @param ctx - Service context, or just a database client.
 * @param ctx.db - The database.
 * @param companyId - The company ({@link nextCompanyToDelete}).
 * @returns Whether it's being deleted now.
 */
export async function startCompanyDeletion(
  ctx: Pick<ServiceContext, 'db'>,
  companyId: string,
): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ deactivatedAt: company.deactivatedAt, startedAt: company.deletionStartedAt })
      .from(company)
      .where(eq(company.id, companyId))
      .for('no key update');
    if (!locked || locked.deactivatedAt === null) {
      return false;
    }
    if (locked.startedAt !== null) {
      return true;
    }
    const [due] = await tx
      .select({ id: plannedDeletion.id })
      .from(plannedDeletion)
      .where(and(eq(plannedDeletion.companyId, companyId), lte(plannedDeletion.dueAt, sql`now()`)));
    if (!due) {
      return false;
    }
    // After the company's row, before any request's (step 6 of "Lock order"). From now on the
    // company is "not found", so no later copy has it.
    await lockCompanyCopies(tx);
    await forgetCompanyCopies(tx, companyId);
    await tx
      .update(company)
      .set({ deletionStartedAt: sql`now()` })
      .where(eq(company.id, companyId));
    return true;
  });
}

/**
 * Locks a company whose deletion has started, for deleting some of what it
 * holds in the same transaction, so two runs of the job take turns.
 *
 * @param tx - The transaction.
 * @param companyId - The company.
 * @returns Whether it's there and being deleted.
 */
export async function lockCompanyBeingDeleted(
  tx: DatabaseTransaction,
  companyId: string,
): Promise<boolean> {
  const [locked] = await tx
    .select({ startedAt: company.deletionStartedAt })
    .from(company)
    .where(eq(company.id, companyId))
    .for('no key update');
  return locked !== undefined && locked.startedAt !== null;
}

/**
 * Deletes the account of one more person who's only at a company being
 * deleted, when that was chosen, in a transaction of its own: decided again
 * with the person's row locked, so someone who joined another company or the
 * staff meanwhile stays. Deleting it is as deleting one account is
 * (`eraseAccount`); the caller sends the security email once this has
 * committed.
 *
 * @param ctx - Service context.
 * @param companyId - The company.
 * @returns The deleted account, for its security email, or `null` once there's nobody left.
 */
export async function eraseNextAccountOf(
  ctx: ServiceContext,
  companyId: string,
): Promise<ErasedAccount | null> {
  return ctx.db.transaction(async (tx) => {
    if (!(await lockCompanyBeingDeleted(tx, companyId))) {
      return null;
    }
    const [planned] = await tx
      .select({ deleteAccounts: plannedDeletion.deleteAccounts })
      .from(plannedDeletion)
      .where(eq(plannedDeletion.companyId, companyId));
    if (!planned?.deleteAccounts) {
      return null;
    }
    // The next person, their row locked, then the check again in a statement of its own: at Read
    // Committed a statement sees what committed before it started, so only a new one reads a
    // membership or a staff role that was given while this waited for their row.
    let passedOver: string[] = [];
    for (;;) {
      // eslint-disable-next-line no-await-in-loop -- one person at a time, in this transaction
      const [next] = await tx
        .select({ id: user.id })
        .from(user)
        .where(
          and(
            onlyAt(companyId),
            passedOver.length > 0 ? notInArray(user.id, passedOver) : undefined,
          ),
        )
        .orderBy(asc(user.id))
        .limit(1);
      if (!next) {
        return null;
      }
      // eslint-disable-next-line no-await-in-loop -- the lock before the check
      await tx.select({ id: user.id }).from(user).where(eq(user.id, next.id)).for('update');
      // eslint-disable-next-line no-await-in-loop -- the check, with the row held
      const [target] = await tx
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(and(eq(user.id, next.id), onlyAt(companyId)));
      if (target) {
        return eraseAccount(ctx, tx, target, null);
      }
      passedOver = [...passedOver, next.id];
    }
  });
}

/**
 * Ends a company's deletion once its requests and, when chosen, the
 * accounts of the people only there are gone: records the deletion, writes
 * the company's name onto its audit events so the log still says which
 * company they were about, and deletes it. What else it had goes with it:
 * its memberships, invitations and invite links, its bundles of reserved
 * hours, its SLA and its access to projects, which stay. Time logged on its
 * requests stays, without a company.
 *
 * @param ctx - Service context.
 * @param companyId - The company.
 * @returns Whether it deleted it (another run may have, or something is still left).
 */
export async function finishCompanyDeletion(
  ctx: ServiceContext,
  companyId: string,
): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ name: company.name, startedAt: company.deletionStartedAt })
      .from(company)
      .where(eq(company.id, companyId))
      .for('update');
    if (!locked || locked.startedAt === null) {
      return false;
    }
    if ((await tx.$count(request, eq(request.companyId, companyId))) > 0) {
      return false;
    }
    await recordEvent(
      ctx,
      {
        action: 'company_deleted',
        // The job deletes it; who planned it is in the event of that.
        actorUserId: null,
        targetUserId: null,
        companyId,
        details: { name: locked.name },
      },
      tx,
    );
    await tx
      .update(auditEvent)
      .set({ companyName: locked.name })
      .where(eq(auditEvent.companyId, companyId));
    await tx.delete(company).where(eq(company.id, companyId));
    return true;
  });
}

/**
 * Whether the accounts that were to go with a company are gone, for the job
 * to know it may finish.
 *
 * @param db - Database client.
 * @param companyId - The company.
 * @returns Whether none is left to delete.
 */
export async function accountsGoneFrom(
  db: DatabaseOrTransaction,
  companyId: string,
): Promise<boolean> {
  const [planned] = await db
    .select({ deleteAccounts: plannedDeletion.deleteAccounts })
    .from(plannedDeletion)
    .where(eq(plannedDeletion.companyId, companyId));
  return !planned?.deleteAccounts || (await countOnlyAt(db, companyId)) === 0;
}
