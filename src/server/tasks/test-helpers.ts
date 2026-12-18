/**
 * @file The test context shared by the integration tests of tasks, and a
 * project with every kind of reader a task can have: the staff on it and
 * not, and people at companies with each level and none.
 */
import type { CompanyRole } from '@/lib/authz/roles';

import {
  companyPersonOf,
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
  staffMemberOf,
  storeProject,
  turnOnProjects,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import type { ProjectRow } from '../projects';

/**
 * The context every tasks test file shares: one database client, emptied
 * before each test, as when a file called `setupTestContext()` itself, the
 * storage its files are kept in, and the emails it sent.
 */
export const { ctx, db, storage, sent } = setupTestContext();

/** A project with projects turned on, and its readers. */
export interface TaskProject {
  /** The project. */
  project: ProjectRow;
  /** Its key. */
  key: string;
  /** A Client at a company with Work access. */
  worker: Actor;
  /** The company with Work access. */
  workCompanyId: string;
  /** A Watcher at the company with Work access: reads only. */
  watcher: Actor;
  /** A Client at a company with Follow access: reads and comments. */
  follower: Actor;
  /** The company with Follow access. */
  followCompanyId: string;
  /** A Support staff member on the project: works on it. */
  staff: Actor;
  /** A Finance staff member on the project: follows it. */
  finance: Actor;
  /** A Manager who isn't on the project: reads and manages it, without working on it. */
  manager: Actor;
  /** A Support staff member who isn't on the project: doesn't see it. */
  otherStaff: Actor;
  /** A Client at a company without access: doesn't see it. */
  outsider: Actor;
}

/**
 * Turns projects on and stores a project with a reader of every kind.
 *
 * @param values - What differs in the project from an unarchived one with a unique key.
 * @param values.archived - Whether it's archived.
 * @returns The project and its readers.
 */
export async function storeTaskProject(values: { archived?: boolean } = {}): Promise<TaskProject> {
  await turnOnProjects(db);
  const project = await storeProject(db, values.archived ? { archivedAt: new Date() } : {});
  const work = await companyPersonOf(db, project.id, 'work', 'client');
  const follow = await companyPersonOf(db, project.id, 'follow', 'client');
  const outside = await createCompany(db);
  /**
   * Someone else at a company.
   *
   * @param companyId - The company.
   * @param role - Their role there.
   * @returns The actor.
   */
  const at = (companyId: string, role: CompanyRole) => memberActor(db, companyId, role);
  return {
    project,
    key: project.key,
    worker: work.person,
    workCompanyId: work.companyId,
    watcher: await at(work.companyId, 'watcher'),
    follower: follow.person,
    followCompanyId: follow.companyId,
    staff: await staffMemberOf(db, project.id, 'support'),
    finance: await staffMemberOf(db, project.id, 'finance'),
    manager: await staffActor(db, 'manager'),
    otherStaff: await staffActor(db, 'support'),
    outsider: await at(outside.id, 'client'),
  };
}
