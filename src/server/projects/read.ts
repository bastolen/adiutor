/**
 * @file Reading projects (decision 0088): the list of the projects someone
 * may see, and one project as its pages show it, with who's in it. People
 * are named, never shown with an address, to everyone who reads the project;
 * an ID goes only to the staff who may open the person's or the company's
 * page (`users:view`, `company:view`), for the link.
 */
import { and, asc, eq, ilike, inArray, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { company, membership, project, projectCompany, projectMember, user } from '@/db/schema';
import {
  mayLeadProject,
  type ProjectPermission,
  WORKING_COMPANY_ROLES,
  WORKING_STAFF_ROLES,
} from '@/lib/authz/projects';
import type { CompanyRole, PlatformRole } from '@/lib/authz/roles';
import { type ProjectLevel, WORK_LEVEL } from '@/lib/projects';
import type { RequestTextFormat } from '@/lib/requests';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { PROJECTS_TABLE, type ProjectSort } from '@/lib/tables/tables';

import { getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError } from '../errors';
import { orderTerms, paginate, textOrder } from '../pagination';
import containsPattern from '../search';
import { getProjectAccess, projectReaderOf, visibleProjects } from './access';
import { assertProjectsOn } from './setting';

/** A project's lead, as the list joins their `user` row. */
const leadUser = alias(user, 'lead');

/** A project as the list shows it. */
export interface ProjectListItem {
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
  /** Its lead's name, or `null` without one or with one who no longer counts (see {@link leadCountsSql}). */
  lead: string | null;
  /** How many active companies have access. */
  companies: number;
  /** When it was created. */
  createdAt: Date;
  /** Whether it's archived. */
  archived: boolean;
}

/** Options for {@link listProjects}. */
export interface ListProjectsOptions extends Partial<TableState<ProjectSort>> {
  /** Text the name or the key contains. */
  search?: string;
  /** The archived projects instead of the ones worked on. */
  archived?: boolean;
}

/**
 * The condition that a project's lead counts now, for the list: an active
 * account that works on the project, as `mayLeadProject` decides it (one of
 * its staff members whose staff role works, or an Admin or Client at an
 * active company with Work access). A lead who no longer counts isn't named,
 * so nobody learns who left a project through its list.
 *
 * @returns The condition.
 */
function leadCountsSql(): SQL {
  return sql`(${leadUser.deactivatedAt} is null and (
    (${inArray(leadUser.platformRole, [...WORKING_STAFF_ROLES])} and exists (select 1 from ${projectMember} where ${projectMember.projectId} = ${project.id} and ${projectMember.userId} = ${leadUser.id}))
    or exists (select 1 from ${projectCompany} inner join ${company} on ${company.id} = ${projectCompany.companyId} inner join ${membership} on ${membership.companyId} = ${projectCompany.companyId} where ${projectCompany.projectId} = ${project.id} and ${projectCompany.level} = ${WORK_LEVEL} and ${company.deactivatedAt} is null and ${membership.userId} = ${leadUser.id} and ${inArray(membership.role, [...WORKING_COMPANY_ROLES])})
  ))`;
}

/**
 * Lists the projects someone may see, worked on or archived, by the table's
 * sort, ending with the ID, each with its lead while they count
 * ({@link leadCountsSql}).
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param options - The table's state, a search and which projects.
 * @returns A page of projects.
 * @throws {ServiceError} `not_found` while projects are off.
 */
export async function listProjects(
  ctx: ServiceContext,
  actor: Actor,
  options: ListProjectsOptions = {},
): Promise<Paged<ProjectListItem>> {
  await assertProjectsOn(ctx.db);
  const { search = '', archived = false, ...table } = options;
  const state = resolveTableState(PROJECTS_TABLE, table);
  const term = search.trim();
  const pattern = containsPattern(term);
  const where = and(
    visibleProjects(actor),
    archived ? isNotNull(project.archivedAt) : isNull(project.archivedAt),
    term ? or(ilike(project.name, pattern), ilike(project.key, pattern)) : undefined,
  );
  const order =
    state.sort === 'created'
      ? orderTerms(state.dir, project.createdAt, project.id)
      : orderTerms(state.dir, textOrder(project.name), project.id);
  const companies = sql<number>`(select count(*)::int from ${projectCompany} inner join ${company} on ${company.id} = ${projectCompany.companyId} where ${projectCompany.projectId} = ${project.id} and ${company.deactivatedAt} is null)`;
  return paginate(
    state,
    () => ctx.db.$count(project, where),
    async (limit, offset) => {
      const rows = await ctx.db
        .select({
          key: project.key,
          name: project.name,
          lead: sql<string | null>`case when ${leadCountsSql()} then ${leadUser.name} end`,
          companies,
          createdAt: project.createdAt,
          archivedAt: project.archivedAt,
        })
        .from(project)
        .leftJoin(leadUser, eq(leadUser.id, project.leadId))
        .where(where)
        .orderBy(...order)
        .limit(limit)
        .offset(offset);
      return rows.map(({ archivedAt, ...row }) => ({ ...row, archived: archivedAt !== null }));
    },
  );
}

/** One of a project's staff members, as its page shows them. */
export interface ProjectMemberView {
  /** Their user ID, for the staff who may open their page; `null` for everyone else. */
  id: string | null;
  /** Their name. */
  name: string;
  /**
   * Their staff role, for the staff who may open their page (`users:view`);
   * `null` for everyone else, as nothing about who someone is but their name
   * reaches a company's people.
   */
  role: PlatformRole | null;
}

/** A company given access to a project, as its page shows it. */
export interface ProjectCompanyView {
  /** Its ID, for the staff who may open its page; `null` for everyone else. */
  id: string | null;
  /** Its name. */
  name: string;
  /** Its level there. */
  level: ProjectLevel;
  /** Whether it's deactivated: its people don't see the project then (the staff alone see it listed). */
  deactivated: boolean;
}

/** A project's lead, as its page shows them. */
export interface ProjectLeadView {
  /** Their user ID, for the staff who may open their page; `null` for everyone else. */
  id: string | null;
  /** Their name. */
  name: string;
  /**
   * Whether they're one of the project's staff members, whom the page lists
   * by name for every reader, so their initials take the staff's colour.
   */
  staff: boolean;
  /**
   * Whether they count as the lead now: they work on the project. Only the
   * staff who manage it see a lead who doesn't, to choose another.
   */
  counts: boolean;
}

/** One project, as its pages show it. */
export interface ProjectView {
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
  /** What it's about; empty for nothing. */
  description: string;
  /** The format `description` is written in, to show it as that format. */
  descriptionFormat: RequestTextFormat;
  /** Whether it's archived. */
  archived: boolean;
  /** When it was created. */
  createdAt: Date;
  /** Its lead, or `null` without one (or, for readers who don't manage it, one who doesn't count). */
  lead: ProjectLeadView | null;
  /** Its staff members who are still on the staff and active, by name. */
  members: ProjectMemberView[];
  /** The companies given access, by name: active ones, and for the staff deactivated ones too. */
  companies: ProjectCompanyView[];
  /** What the reader may do there. */
  permissions: ProjectPermission[];
  /**
   * Whether the reader may add themself to its staff members ("Add
   * myself"): they manage it, it isn't archived, and they aren't one yet.
   */
  mayAddSelf: boolean;
}

/**
 * Works out whether a project's lead counts now: they work on it.
 *
 * @param ctx - Service context.
 * @param found - The project.
 * @param found.id - Its ID.
 * @param found.leadId - Its lead's user ID.
 * @param leadRole - The lead's staff role, or `null`.
 * @returns Whether they count.
 */
async function leadCounts(
  ctx: ServiceContext,
  found: { id: string; leadId: string },
  leadRole: PlatformRole | null,
): Promise<boolean> {
  const rows = await ctx.db
    .select({ companyId: membership.companyId, role: membership.role })
    .from(membership)
    .where(eq(membership.userId, found.leadId));
  const memberships: Record<string, CompanyRole> = Object.fromEntries(
    rows.map(({ companyId, role }) => [companyId, role]),
  );
  return mayLeadProject(
    await projectReaderOf(ctx.db, found, {
      id: found.leadId,
      platformRole: leadRole,
      memberships,
    }),
  );
}

/**
 * Reads a project for its pages: what it is, its lead, its staff members and
 * the companies given access, with what the reader may do there. Everyone
 * who reads the project sees who's in it by name (decision 0088); deactivated
 * companies only the staff.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param keyRef - The project's key, as its address names it.
 * @returns The project.
 * @throws {ServiceError} `not_found` if it doesn't exist, isn't visible or projects are off.
 */
export async function getProject(
  ctx: ServiceContext,
  actor: Actor,
  keyRef: string,
): Promise<ProjectView> {
  const access = await getProjectAccess(ctx.db, actor, keyRef);
  const found = access.project;
  const global = getGlobalPermissions(actor);
  const seesPeople = global.has('users:view');
  const seesCompanies = global.has('company:view');
  const manages = access.permissions.has('project:manage');

  const [members, companies, leadRows] = await Promise.all([
    ctx.db
      .select({ id: user.id, name: user.name, role: user.platformRole })
      .from(projectMember)
      .innerJoin(user, eq(user.id, projectMember.userId))
      .where(
        and(
          eq(projectMember.projectId, found.id),
          isNotNull(user.platformRole),
          isNull(user.deactivatedAt),
        ),
      )
      .orderBy(sql`lower(${user.name})`, asc(user.id)),
    ctx.db
      .select({
        id: company.id,
        name: company.name,
        level: projectCompany.level,
        deactivatedAt: company.deactivatedAt,
      })
      .from(projectCompany)
      .innerJoin(company, eq(company.id, projectCompany.companyId))
      .where(
        and(
          eq(projectCompany.projectId, found.id),
          seesCompanies ? undefined : isNull(company.deactivatedAt),
        ),
      )
      .orderBy(sql`lower(${company.name})`, asc(company.id)),
    found.leadId === null
      ? []
      : ctx.db
          .select({ id: user.id, name: user.name, role: user.platformRole })
          .from(user)
          .where(and(eq(user.id, found.leadId), isNull(user.deactivatedAt))),
  ]);

  let lead: ProjectLeadView | null = null;
  const [leadRow] = leadRows;
  if (leadRow && found.leadId !== null) {
    const counts = await leadCounts(ctx, { id: found.id, leadId: found.leadId }, leadRow.role);
    if (counts || manages) {
      lead = {
        id: seesPeople ? leadRow.id : null,
        name: leadRow.name,
        staff: leadRow.role !== null && members.some(({ id }) => id === leadRow.id),
        counts,
      };
    }
  }

  return {
    key: found.key,
    name: found.name,
    description: found.description,
    descriptionFormat: found.descriptionFormat,
    archived: found.archivedAt !== null,
    createdAt: found.createdAt,
    lead,
    members: members.flatMap(({ id, name, role }) =>
      role === null ? [] : [{ id: seesPeople ? id : null, name, role: seesPeople ? role : null }],
    ),
    companies: companies.map(({ id, name, level, deactivatedAt }) => ({
      id: seesCompanies ? id : null,
      name,
      level,
      deactivated: deactivatedAt !== null,
    })),
    permissions: [...access.permissions],
    mayAddSelf: manages && found.archivedAt === null && !members.some(({ id }) => id === actor.id),
  };
}

/** Someone who may lead a project, for the lead's picker. */
export interface LeadChoice {
  /** Their user ID. */
  id: string;
  /** Their name. */
  name: string;
  /** Their company's name, or `null` for the staff. */
  company: string | null;
}

/**
 * Lists who may lead a project, for the staff who manage it: its staff
 * members who work on tasks, and the Admins and Clients at its active
 * companies with Work access, by name. Someone at two such companies is
 * listed once, with the first company by name.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param keyRef - The project's key.
 * @returns The choices.
 * @throws {ServiceError} `forbidden`, `not_found`.
 */
export async function listLeadChoices(
  ctx: ServiceContext,
  actor: Actor,
  keyRef: string,
): Promise<LeadChoice[]> {
  const access = await getProjectAccess(ctx.db, actor, keyRef);
  if (!access.permissions.has('project:manage')) {
    throw forbiddenError();
  }
  const projectId = access.project.id;
  const [staff, people] = await Promise.all([
    ctx.db
      .select({ id: user.id, name: user.name })
      .from(projectMember)
      .innerJoin(user, eq(user.id, projectMember.userId))
      .where(
        and(
          eq(projectMember.projectId, projectId),
          isNull(user.deactivatedAt),
          inArray(user.platformRole, [...WORKING_STAFF_ROLES]),
        ),
      )
      .orderBy(sql`lower(${user.name})`, asc(user.id)),
    ctx.db
      .select({ id: user.id, name: user.name, company: company.name })
      .from(projectCompany)
      .innerJoin(company, eq(company.id, projectCompany.companyId))
      .innerJoin(membership, eq(membership.companyId, projectCompany.companyId))
      .innerJoin(user, eq(user.id, membership.userId))
      .where(
        and(
          eq(projectCompany.projectId, projectId),
          eq(projectCompany.level, WORK_LEVEL),
          isNull(company.deactivatedAt),
          isNull(user.deactivatedAt),
          inArray(membership.role, [...WORKING_COMPANY_ROLES]),
        ),
      )
      .orderBy(sql`lower(${user.name})`, asc(user.id), sql`lower(${company.name})`),
  ]);
  const seen = new Set<string>();
  return [
    ...staff.map(({ id, name }) => ({ id, name, company: null })),
    ...people.map(({ id, name, company: companyName }) => ({ id, name, company: companyName })),
  ].filter(({ id }) => {
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
}
