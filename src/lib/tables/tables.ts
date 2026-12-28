/**
 * @file The app's sortable, paginated tables: how each one can be sorted,
 * its default order and the prefix of its query parameters (see
 * `src/lib/tables/table-state.ts`). Tables that share a page have different
 * prefixes, and the ones that aren't a page's main table name the anchor of
 * their card (`section`). A card's anchor is unique across the app, not just
 * its page: Next keeps the pages shown last in the document, hidden, so a
 * table on two pages gets a definition per page, with the same prefix (the
 * same address parameters) and its own section. People and companies are
 * sorted by name A to Z until the viewer picks another order; invitations,
 * invite links and devices newest first.
 */
import { dateSort, type SortDefinition, type TableDefinition, textSort } from './table-state';

/** How a list of people (users, staff, members) can be sorted. */
export type PeopleSort = 'name' | 'email' | 'last-active' | 'joined';

/** How the companies list can be sorted. */
export type CompanySort = 'name' | 'added';

/** How the projects list can be sorted. */
export type ProjectSort = 'name' | 'created';

/** How a user's companies can be sorted. */
export type UserCompanySort = 'name' | 'joined';

/** How open invitations can be sorted. */
export type InvitationSort = 'email' | 'sent';

/** How invite links can be sorted. */
export type InviteLinkSort = 'created';

/** How signed-in devices can be sorted. */
export type DeviceSort = 'signed-in';

/** How the audit log can be sorted. */
export type AuditLogSort = 'time';

/** How the recent errors can be sorted. */
export type ErrorSort = 'time';

/** How the runs of background jobs can be sorted: by when they started. */
export type JobRunSort = 'time';

/** How the failed queued jobs can be sorted: by when they were given up. */
export type FailedJobSort = 'time';

/** How a webhook's deliveries can be sorted: by when they were made. */
export type WebhookDeliverySort = 'time';

/**
 * How the people connected to a company's app can be sorted: by name, by when
 * they connected it, or by when the app last acted as them.
 */
export type AppConnectionSort = 'name' | 'connected' | 'last-used';

/** How the closed days for SLAs can be sorted: by their date. */
export type SlaClosedDaySort = 'date';

/** How saved replies can be sorted: by title, or by when they were added. */
export type SavedReplySort = 'title' | 'added';

/** How the time on a company's Hours tab can be sorted: by the date it was worked. */
export type CompanyTimeSort = 'date';

/** How the companies on the hours report can be sorted: by name. */
export type HoursCompanySort = 'name';

/** How the companies on the Requests report can be sorted: by name. */
export type RequestsCompanySort = 'name';

/**
 * How the reserved hours left on the hours report can be sorted: by what's
 * left, or by the company's name.
 */
export type HoursBalanceSort = 'left' | 'name';

/** How a list of requests can be sorted by everyone who sees it. */
export type RequestSort = 'activity' | 'raised';

/**
 * How the staff can sort a list of requests: also by priority and by the next
 * deadline, which only they get.
 */
export type StaffRequestSort = RequestSort | 'priority' | 'due';

/** The sorts of a list of tasks: a project's, and My tasks (decision 0088). */
export type TaskSort = 'activity' | 'created' | 'priority' | 'due';

/**
 * How the workload on a project's overview can be sorted: by the open tasks
 * a person has, by their overdue ones, or by name.
 */
export type WorkloadSort = 'open' | 'overdue' | 'name';

/**
 * The sorts of a list of people, the same wherever people are listed. What
 * "Joined" sorts by is up to each list: the account's or the membership's
 * creation.
 */
const PEOPLE_SORTS: TableDefinition<PeopleSort>['sorts'] = {
  name: textSort('name'),
  email: textSort('email'),
  'last-active': dateSort('lastActive', { desc: 'mostRecentFirst', asc: 'leastRecentFirst' }),
  joined: dateSort('joined'),
};

/** The users list (`/admin/users`); Joined is when the account was created. */
export const USERS_TABLE: TableDefinition<PeopleSort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: PEOPLE_SORTS,
};

/** The staff (`/admin/settings/staff`); Joined is when the account was created. */
export const STAFF_TABLE: TableDefinition<PeopleSort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: PEOPLE_SORTS,
};

/** A company's members; Joined is when they joined the company. */
export const MEMBERS_TABLE: TableDefinition<PeopleSort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: PEOPLE_SORTS,
};

/** The companies list (`/admin/companies`). */
export const COMPANIES_TABLE: TableDefinition<CompanySort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: { name: textSort('company'), added: dateSort('added') },
};

/** The projects list (`/projects`, decision 0088): by name until the viewer picks another order. */
export const PROJECTS_TABLE: TableDefinition<ProjectSort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: { name: textSort('name'), created: dateSort('created') },
};

/** The companies of one user, on their page (`/admin/users/[userId]`). */
export const USER_COMPANIES_TABLE: TableDefinition<UserCompanySort> = {
  prefix: 'companies-',
  section: 'companies',
  defaultSort: 'name',
  sorts: { name: textSort('company'), joined: dateSort('joined') },
};

/** Open invitations, on the staff settings (`/admin/settings/staff`). */
export const INVITATIONS_TABLE: TableDefinition<InvitationSort> = {
  prefix: 'inv-',
  section: 'invitations',
  defaultSort: 'sent',
  sorts: { email: textSort('email'), sent: dateSort('sent') },
};

/** Open invitations on a company's Members page: {@link INVITATIONS_TABLE} with its own anchor. */
export const COMPANY_INVITATIONS_TABLE: TableDefinition<InvitationSort> = {
  ...INVITATIONS_TABLE,
  section: 'company-invitations',
};

/** Invite links, on the staff settings (`/admin/settings/staff`). */
export const INVITE_LINKS_TABLE: TableDefinition<InviteLinkSort> = {
  prefix: 'links-',
  section: 'invite-links',
  defaultSort: 'created',
  sorts: { created: dateSort('created') },
};

/** Invite links on a company's Members page: {@link INVITE_LINKS_TABLE} with its own anchor. */
export const COMPANY_INVITE_LINKS_TABLE: TableDefinition<InviteLinkSort> = {
  ...INVITE_LINKS_TABLE,
  section: 'company-invite-links',
};

/** Your own signed-in devices, on your account's Activity page (`/account/activity`). */
export const DEVICES_TABLE: TableDefinition<DeviceSort> = {
  prefix: 'devices-',
  section: 'devices',
  defaultSort: 'signed-in',
  sorts: { 'signed-in': dateSort('signedIn') },
};

/** A user's signed-in devices, on their Activity tab: {@link DEVICES_TABLE} with its own anchor. */
export const USER_DEVICES_TABLE: TableDefinition<DeviceSort> = {
  ...DEVICES_TABLE,
  section: 'user-devices',
};

/** The audit log (`/admin/logs`): every recorded event, newest first. */
export const AUDIT_LOG_TABLE: TableDefinition<AuditLogSort> = {
  prefix: '',
  defaultSort: 'time',
  sorts: { time: dateSort('time') },
};

/** The errors recorded in the last 7 days (`/admin/logs/errors`), newest first. */
export const ERRORS_TABLE: TableDefinition<ErrorSort> = {
  prefix: '',
  defaultSort: 'time',
  sorts: { time: dateSort('time') },
};

/** A webhook's deliveries of the last 30 days, on its page (`/admin/settings/webhooks/[webhookId]`), newest first. */
export const WEBHOOK_DELIVERIES_TABLE: TableDefinition<WebhookDeliverySort> = {
  prefix: '',
  defaultSort: 'time',
  sorts: { time: dateSort('time') },
};

/** The people connected to a company's app, on the app's page (decision 0106): by name. */
export const APP_CONNECTIONS_TABLE: TableDefinition<AppConnectionSort> = {
  prefix: '',
  defaultSort: 'name',
  sorts: {
    name: textSort('name'),
    connected: dateSort('connected'),
    'last-used': dateSort('lastUsed', { desc: 'mostRecentFirst', asc: 'leastRecentFirst' }),
  },
};

/**
 * The closed days for SLAs, on the SLAs tab of Settings (`/admin/settings/slas`), its only
 * table: the latest first, so the days still to come lead.
 */
export const SLA_CLOSED_DAYS_TABLE: TableDefinition<SlaClosedDaySort> = {
  prefix: '',
  defaultSort: 'date',
  sorts: { date: dateSort('date', { desc: 'latestFirst', asc: 'earliestFirst' }) },
};

/**
 * The shared replies, on the Requests tab of Settings (`/admin/settings/requests`), in the card
 * of their own (`shared-replies`, decision 0074): by title.
 */
export const SHARED_REPLIES_TABLE: TableDefinition<SavedReplySort> = {
  prefix: 'replies-',
  section: 'shared-replies',
  defaultSort: 'title',
  sorts: { title: textSort('title'), added: dateSort('added') },
};

/**
 * A staff member's own saved replies, on their account's Preferences tab
 * (`/account/preferences`, decision 0074), its only table: by title.
 */
export const OWN_SAVED_REPLIES_TABLE: TableDefinition<SavedReplySort> = {
  prefix: '',
  defaultSort: 'title',
  sorts: { title: textSort('title'), added: dateSort('added') },
};

/**
 * The time logged on a company's requests, on its Hours tab (`/companies/[companyId]/hours`,
 * decision 0068), its only table: the latest day first.
 */
export const COMPANY_TIME_TABLE: TableDefinition<CompanyTimeSort> = {
  prefix: '',
  defaultSort: 'date',
  sorts: { date: dateSort('date', { desc: 'latestFirst', asc: 'earliestFirst' }) },
};

/**
 * The reserved hours each company has left, on the Hours tab of Reports
 * (`/admin/reports/hours`), in the card of its own (`hours-balances`), the
 * last on the page, so sorting and paging come back to it: the least left
 * first, so the companies that need hours lead; companies whose bundles
 * haven't started come last either way.
 */
export const HOURS_BALANCES_TABLE: TableDefinition<HoursBalanceSort> = {
  prefix: 'left-',
  defaultSort: 'left',
  sorts: {
    left: { label: 'left', first: 'asc', directions: { asc: 'lowestFirst', desc: 'highestFirst' } },
    name: textSort('company'),
  },
  section: 'hours-balances',
};

/**
 * The hours reserved for each company and the time logged on its requests,
 * on the Hours tab of Reports, in the card of its own (`hours-companies`):
 * by name, A to Z.
 */
export const HOURS_COMPANIES_TABLE: TableDefinition<HoursCompanySort> = {
  prefix: 'co-',
  defaultSort: 'name',
  sorts: { name: textSort('company') },
  section: 'hours-companies',
};

/**
 * The requests of each company, on the Requests tab of Reports, in the card
 * of totals (`requests-companies`): by name, A to Z.
 */
export const REQUESTS_COMPANIES_TABLE: TableDefinition<RequestsCompanySort> = {
  prefix: 'co-',
  defaultSort: 'name',
  sorts: { name: textSort('company') },
  section: 'requests-companies',
};

/** The runs of background jobs in the last 30 days (`/admin/logs/jobs`), newest first. */
export const JOB_RUNS_TABLE: TableDefinition<JobRunSort> = {
  prefix: '',
  defaultSort: 'time',
  sorts: { time: dateSort('time') },
};

/** The queued jobs that were given up, on the Jobs page, latest first. */
export const FAILED_JOBS_TABLE: TableDefinition<FailedJobSort> = {
  prefix: 'failed-',
  section: 'failed-jobs',
  defaultSort: 'time',
  sorts: { time: dateSort('time') },
};

/** The sorts of a list of requests: by their last activity, or by when they were raised. */
const REQUEST_SORTS: TableDefinition<RequestSort>['sorts'] = {
  activity: dateSort('activity', { desc: 'mostRecentFirst', asc: 'leastRecentFirst' }),
  raised: dateSort('raised'),
};

/** Sorting by priority, the highest first unless the viewer picks the other way. */
const PRIORITY_SORT: SortDefinition = {
  label: 'priority',
  first: 'desc',
  directions: { desc: 'highestFirst', asc: 'lowestFirst' },
};

/**
 * Sorting by the next SLA deadline that runs (decision 0061), the soonest
 * first unless the viewer picks the other way; requests without one come
 * last either way.
 */
const DUE_SORT: SortDefinition = {
  label: 'due',
  first: 'asc',
  directions: { asc: 'soonestFirst', desc: 'latestDueFirst' },
};

/**
 * A list of requests (`/requests`, and a company's page), as company users
 * see it: by default the request with the latest activity first.
 */
export const REQUESTS_TABLE: TableDefinition<RequestSort> = {
  prefix: '',
  defaultSort: 'activity',
  sorts: REQUEST_SORTS,
};

/**
 * The same list as the staff see it, who can also sort it by priority and by
 * the next deadline.
 */
export const STAFF_REQUESTS_TABLE: TableDefinition<StaffRequestSort> = {
  prefix: '',
  defaultSort: 'activity',
  sorts: { ...REQUEST_SORTS, priority: PRIORITY_SORT, due: DUE_SORT },
};

/**
 * The sorts of a list of tasks (decision 0088): by the latest activity, by
 * when they were created, by priority, and by due date, the soonest first,
 * tasks without one last.
 */
const TASK_SORTS: TableDefinition<TaskSort>['sorts'] = {
  activity: dateSort('activity', { desc: 'mostRecentFirst', asc: 'leastRecentFirst' }),
  created: dateSort('created'),
  priority: PRIORITY_SORT,
  due: {
    label: 'dueDate',
    first: 'asc',
    directions: { asc: 'soonestFirst', desc: 'latestDueFirst' },
  },
};

/**
 * A project's tasks (`/projects/[key]/tasks`, decision 0088): by default the
 * task with the latest activity first.
 */
export const PROJECT_TASKS_TABLE: TableDefinition<TaskSort> = {
  prefix: '',
  defaultSort: 'activity',
  sorts: TASK_SORTS,
};

/**
 * My tasks (`/tasks`): the tasks assigned to the reader across their
 * projects, sorted like a project's tasks, by default the task with the
 * latest activity first.
 */
export const MY_TASKS_TABLE: TableDefinition<TaskSort> = {
  prefix: '',
  defaultSort: 'activity',
  sorts: TASK_SORTS,
};

/** How a count's directions are said: the most first, or the fewest. */
const COUNT_DIRECTIONS = { desc: 'mostFirst', asc: 'fewestFirst' } as const;

/**
 * The workload on a project's overview (`/projects/[key]`), in the card of
 * its own (`project-workload`): each person's open tasks, the most first
 * unless the viewer picks another order.
 */
export const PROJECT_WORKLOAD_TABLE: TableDefinition<WorkloadSort> = {
  prefix: 'workload-',
  section: 'project-workload',
  defaultSort: 'open',
  sorts: {
    open: { label: 'openTasks', first: 'desc', directions: COUNT_DIRECTIONS },
    overdue: { label: 'overdue', first: 'desc', directions: COUNT_DIRECTIONS },
    name: textSort('name'),
  },
};
