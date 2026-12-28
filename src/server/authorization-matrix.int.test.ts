/**
 * @file The authorization matrix: every role calls every service behind a
 * server action, and every page loader that checks roles, on their own
 * company, another company, the staff and another user, and the outcome must
 * match the permission tables in `docs/companies-and-roles.md`, down to the
 * kind of refusal (`forbidden` or `not_found`). The expected results are
 * written out by hand (not derived from `src/lib/authz/permissions.ts`), so a
 * change to the rules shows up here as a deliberate edit. Role refusals are
 * checked here, not in the service tests. The refusal of role grants without
 * a recent confirmation (reactivating an account that kept a staff role or
 * a company Admin role included) is in `people/grant-confirmation.int.test.ts`:
 * it needs actors with a second step, and these have none. The same goes for
 * changing or first setting a password (`changeOwnPassword`,
 * `setFirstPassword`), which need a second step or a fresh sign-in and are
 * covered in `auth/accounts.int.test.ts`. Signing in as a user needs strong
 * MFA and a recent confirmation with it, so the matrix gives the actor those
 * and a session, leaving only the role to decide; the rest of its rules are
 * in `auth/impersonation.int.test.ts`. The own-account services that take
 * an ID (`revokeOwnSession`, `confirmConnectedProvider`) are tried with
 * another user's ID, and `deactivateOwnAccount` with a password; its refusal
 * of the last Admin is the last test below.
 *
 * An operation the permission checks let through must also succeed: another
 * refusal (invalid input, a missing confirmation, a limit) fails the matrix
 * unless the operation's row in `ALSO_ALLOWED` names its code, so a service
 * that refuses for the wrong reason can't pass as "allowed".
 *
 * While a staff member is signed in as the acting user, every operation that
 * changes something is refused (`signed_in_as`, see `assertNotSignedInAs`),
 * except the user's own work (`OWN_WORK`), and the reads (`READS`) give what
 * they give the user; a new operation counts as a change unless it's listed.
 *
 * Each role's operations run one after another on one world, so every
 * operation that uses up or removes its target (resending, revoking,
 * removing, reactivating, accepting) gets a target of its own in
 * `createWorld`.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { and, eq, isNull } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  company as companyTable,
  companyCopy,
  apiToken,
  impersonation,
  invitation,
  inviteLink,
  membership,
  companySla,
  oauthApp,
  oauthGrant,
  plannedDeletion,
  project,
  projectCompany,
  projectLabel,
  projectMember,
  projectMilestone,
  requestEntry,
  requestTextVersion,
  requestTime,
  savedReply,
  sla,
  slaClosedDay,
  task,
  taskChecklistItem,
  taskEntry,
  taskTextVersion,
  taskTime,
  user,
  webhookDelivery,
} from '@/db/schema';
import type { CompanyRole, PlatformRole } from '@/lib/authz/roles';
import { defined, firstRow } from '@/lib/defined';
import { HOURS_NOTICES_ON } from '@/lib/hours';
import { INTERNAL_CHOICE } from '@/lib/requests';
import { hashToken } from '@/lib/sign-in/tokens';

import {
  actorFor,
  addMember as addMembership,
  connectProvider,
  createCompany,
  createSession,
  createStaffSettings,
  saveSettings,
  storeAttachment,
  storeBundle,
  createUser,
  inSequence,
  memberActor,
  setupTestContext,
  staffActor,
  storeQueuedJob,
  storeRequest,
  storeField,
  storeTag,
  storeWebhook,
  tokenFrom,
  addPassword,
} from '../../tests/integration/helpers';
import type { Actor } from './actor';
import {
  createApiToken,
  getApiEnabled,
  hashApiToken,
  listOwnApiTokens,
  listUserApiTokens,
  revokeApiToken,
  setApiEnabled,
} from './api';
import { loadAttachment, uploadAttachment } from './attachment-access';
import { setVideoFrame } from './attachments';
import { listAuditEvents, listAuditLog } from './audit';
import { confirmConnectedProvider } from './auth/accounts';
import {
  impersonationVerdictFor,
  setStaffSignInAllowed,
  startImpersonation,
} from './auth/impersonation';
import {
  getSignInProviderSettings,
  saveSignInProvider,
  turnOffSignInProvider,
} from './auth/provider-settings';
import { revokeOwnSession } from './auth/sessions';
import {
  getBrandColours,
  getBrandImageSettings,
  getForcedTheme,
  removeBrandImage,
  setBrandColours,
  setBrandImage,
  setForcedTheme,
} from './branding';
import { listCompanyCopies, openCompanyCopy, startCompanyCopy } from './company-copy';
import { notFoundError, ServiceError, type ServiceErrorCode } from './errors';
import {
  addBundle,
  changeBundle,
  exportBundles,
  exportTime,
  getCompanyHours,
  getHoursReport,
  getHoursSettings,
  listCompanyTime,
  removeBundle,
  setHoursSettings,
} from './hours';
import {
  getIncomingMailSettings,
  removeIncomingMailSettings,
  saveIncomingMailSettings,
} from './incoming-mail';
import {
  discardFailedJobs,
  listFailedJobs,
  listJobRuns,
  loadJobsOverview,
  pauseJob,
  resumeJob,
  retryFailedJobs,
  runJobFromPage,
} from './jobs';
import {
  addApp,
  approveApp,
  disconnect,
  disconnectFromApp,
  editApp,
  getApp,
  listAppConnections,
  listApps,
  listOwnConnections,
  listUserConnections,
  removeApp,
  renewAppSecret,
} from './oauth';
import {
  listCompanies,
  showsCompanies,
  registerCompany,
  setCompanyActive,
  updateCompany,
} from './people/companies';
import {
  cancelCompanyDeletion,
  countAccountsOnlyAt,
  planCompanyDeletion,
} from './people/company-deletion';
import { setOwnHoursEmails } from './people/hours-emails';
import {
  acceptInvitation,
  inviteByEmail,
  inviteManyByEmail,
  listPendingInvitations,
  resendInvitation,
  revokeInvitation,
} from './people/invitations';
import {
  claimInviteLink,
  createInviteLink,
  joinWithInviteLink,
  listInviteLinks,
  revokeInviteLink,
} from './people/invite-links';
import {
  addMember,
  changeMemberRole,
  listAddableCompanies,
  listMembers,
  removeMember,
} from './people/members';
import { dismissMfaRecommendation } from './people/mfa-recommendation';
import setOwnLocale from './people/own-locale';
import setOwnTimeFormat from './people/own-time-format';
import saveFirstTimeZone, { setOwnTimeZone } from './people/own-time-zone';
import { setOwnPicture } from './people/pictures';
import { setOwnNewRequestEmails, setOwnRequestEmails } from './people/request-emails';
import {
  changeStaffRole,
  getStaffSettings,
  listStaff,
  removeFromStaff,
  renameStaff,
  setDefaultTimeFormat,
  setDefaultTimeZone,
  setLanguages,
  setRequestPrefix,
} from './people/staff';
import { setOwnTaskEmails } from './people/task-emails';
import {
  deactivateOwnAccount,
  deactivateUser,
  deleteUser,
  getUserDetail,
  listUserCompanies,
  listUserDevices,
  reactivateUser,
  resetUserMfa,
  signOutUserEverywhere,
} from './people/user-admin';
import { registerUser } from './people/user-registration';
import { listUsers } from './people/users';
import {
  addProjectLabel,
  addProjectMember,
  addProjectMilestone,
  archiveProject,
  cancelProjectDeletion,
  archiveProjectLabel,
  changeCompanyLevel,
  changeProjectLabel,
  changeProjectMilestone,
  closeProjectMilestone,
  createProject,
  describeProject,
  getProject,
  getProjectsEnabled,
  giveCompanyAccess,
  listLeadChoices,
  listProjectChoices,
  listProjectLabels,
  listProjectMilestones,
  listProjects,
  removeCompanyAccess,
  planProjectDeletion,
  removeProjectMember,
  renameProject,
  reopenProjectMilestone,
  restoreProject,
  restoreProjectLabel,
  setProjectLead,
  setProjectsEnabled,
} from './projects';
import { findErrorReference, listRecentErrors } from './recorded-errors';
import { getRequestsReport, showsReports } from './reports';
import {
  createTaskFromRequest,
  linkRequestToTask,
  linkTaskToRequest,
  requestsOfTask,
  tasksOfRequestPage,
  unlinkRequestAndTask,
} from './request-tasks';
import {
  addNote,
  addRequestField,
  addRequestType,
  addTag,
  answerSolution,
  archiveRequestField,
  archiveRequestType,
  archiveTag,
  changeAssignees,
  changeRequestFields,
  changeRequestTags,
  changeRequestStatus,
  linkRequests,
  mergeRequest,
  rateRequest,
  unlinkRequests,
  changeSubscribers,
  countAssignedRequests,
  countOpenRequests,
  countOverdueRequests,
  deleteRequest,
  deleteRequestTextVersion,
  editReply,
  editRequestDescription,
  findRequest,
  getRequest,
  listAssignableStaff,
  listBoard,
  listMentionable,
  listRaisableFor,
  listRequestCompanies,
  showsRequests,
  listRequestFields,
  listRequests,
  listRequestTypes,
  listTags,
  changeTime,
  listSubscribable,
  logTime,
  moveRequestField,
  moveRequestType,
  raiseRequest,
  removeTime,
  replyToRequest,
  restoreRequestField,
  restoreRequestType,
  restoreTag,
  setActivityView,
  setEmailRequestType,
  subscribe,
  unsubscribe,
  updateRequestDetails,
  updateRequestField,
  updateRequestType,
  updateTag,
  removeAttachment,
  addSavedReply,
  listOwnSavedReplies,
  listSavedRepliesFor,
  listSharedSavedReplies,
  removeSavedReply,
  updateSavedReply,
} from './requests';
import {
  dismissSetupNotice,
  finishSetup,
  isSetupStepSet,
  passSetupStep,
  readServerChecks,
  saveSetupBasics,
} from './setup';
import { signedInAsWork } from './signed-in-as';
import {
  addClosedDay,
  addSla,
  archiveSla,
  getBusinessHours,
  companySlas,
  getCompanySla,
  getSlaReport,
  listClosedDays,
  listSlas,
  removeClosedDay,
  restoreSla,
  setBusinessHours,
  setCompanySla,
  updateSla,
} from './slas';
import { getSmtpSettings, saveSmtpSettings, sendTestEmail } from './smtp';
import {
  getAttachmentSettings,
  saveAttachmentLimit,
  saveAttachmentsEnabled,
  saveAttachmentStorage,
  setUpStorage,
} from './storage';
import {
  addChecklistItem,
  addSubtask,
  changeTaskAssignees,
  changeTaskLabels,
  changeTaskTime,
  changeTaskStatus,
  changeTaskSubscribers,
  commentOnTask,
  countMyOpenTasks,
  createTask,
  deleteTask,
  deleteTaskTextVersion,
  editChecklistItem,
  editTaskComment,
  editTaskDescription,
  getTask,
  linkTask,
  listAssignable,
  listMyTaskProjects,
  listMyTasks,
  listTaskAssigneeChoices,
  listTaskBoard,
  listTaskMentionable,
  listTasks,
  listTaskSubscribable,
  logTaskTime,
  moveChecklistItem,
  readProjectOverview,
  removeChecklistItem,
  removeSubtask,
  removeTaskAttachment,
  removeTaskTime,
  setTaskMilestone,
  subscribeToTask,
  taskForNewSubtask,
  tickChecklistItem,
  unlinkTask,
  unsubscribeFromTask,
  updateTaskDetails,
} from './tasks';
import {
  addWebhook,
  getWebhook,
  listDeliveries,
  listWebhookEvents,
  listWebhooks,
  removeWebhook,
  renewWebhookSecret,
  resendDelivery,
  sendTestEvent,
  setWebhookOn,
  updateWebhook,
} from './webhooks';

const { ctx, db, sent, storage } = setupTestContext();

/** An environment that chooses no sign-in provider's credentials, so Settings decides. */
const NO_PROVIDERS = { github: null, google: null, microsoft: null };

/**
 * Downloads an attached file, refusing as "not found" when there's none for
 * the reader (`loadAttachment` answers nothing then), as the route does.
 *
 * @param actor - The reader.
 * @param id - The attachment.
 */
async function download(actor: Actor, id: string): Promise<void> {
  if (!(await loadAttachment(ctx, actor, id))) {
    throw notFoundError();
  }
}

/**
 * Finds the task the new-task form would create a subtask under, refusing as
 * "not found" when there's none for the reader (`taskForNewSubtask` answers
 * nothing then), as the page leaves the parent out.
 *
 * @param actor - The reader.
 * @param key - The project's key.
 * @param parent - The parent, as the form's address names it.
 */
async function newSubtaskParent(actor: Actor, key: string, parent: string): Promise<void> {
  if (!(await taskForNewSubtask(ctx, actor, key, parent))) {
    throw notFoundError();
  }
}

/** The roles in the matrix. Company roles are members of company A. */
const ROLES = [
  'watcher',
  'client',
  'company admin',
  'support',
  'finance',
  'manager',
  'platform admin',
] as const;

/** One role in the matrix. */
type MatrixRole = (typeof ROLES)[number];

/** Everything a role is tried on. */
interface World {
  /** The acting user. */
  actor: Actor;
  /** Company A (the company roles' own company). */
  own: { id: string; name: string; slug: string };
  /** Company B (nobody's company in the matrix). */
  other: { id: string; name: string; slug: string };
  /** A Client membership in each company, to change. */
  memberships: { own: string; other: string };
  /** A user outside every company. */
  outsider: string;
  /** A session of that user, which isn't the acting user's. */
  othersSession: string;
  /** An unconfirmed provider account of that user, which isn't the acting user's. */
  othersAccount: string;
  /** A user to delete. */
  deletable: string;
  /** A staff member to change. */
  staffMember: string;
  /** The token of an unused Watcher invite link to company B. */
  linkToOther: string;
  /** An open invitation in each company, to resend. */
  invitationsToResend: { own: string; other: string };
  /** Another open invitation in each company, to revoke. */
  invitationsToRevoke: { own: string; other: string };
  /** The ID of an unused invite link in each company, to revoke. */
  linksToRevoke: { own: string; other: string };
  /** Another Client membership in each company, to remove. */
  membershipsToRemove: { own: string; other: string };
  /**
   * A deactivated user without roles, to reactivate: one that kept a staff
   * role or a company Admin role needs a recent confirmation, which these
   * actors can't have (see `people/grant-confirmation.int.test.ts`).
   */
  deactivated: string;
  /** Another staff member, to take off the staff. */
  staffToRemove: string;
  /**
   * The token of an open invitation to company B, addressed to the acting
   * user, that an invite link sent (claimed with their address).
   */
  invitationFromLink: string;
  /** A queued job that was given up, to retry, and another to discard. */
  failedJobs: { retry: string; discard: string };
  /**
   * The number of a request in each company, raised by its Admin, and of an internal request
   * (decision 0048), raised by a staff member.
   */
  requests: { own: string; other: string; internal: string };
  /**
   * A request in each company and an internal one, each to merge as a duplicate into the
   * request of its place above (decision 0077).
   */
  duplicates: { own: string; other: string; internal: string };
  /** A request in each company and an internal one, each to delete for good (decision 0099). */
  deletableRequests: { own: string; other: string; internal: string };
  /** The numbers of the above, typed to confirm deleting them. */
  deletableNumbers: { own: string; other: string; internal: string };
  /** An earlier version of the description of each of the above, to delete first. */
  versions: { own: string; other: string; internal: string };
  /** Done requests to rate (decision 0079): the own company's, the other's and an internal one. */
  done: { own: string; other: string; internal: string };
  /**
   * A file attached to each request's description, one to an internal note on the own one, and
   * one on the own one to remove.
   */
  attachments: { own: string; other: string; ownNote: string; removable: string };
  /**
   * A webhook to view, test and change, with a failed delivery to send again;
   * one that's off (to turn on); and one to remove.
   */
  webhooks: { kept: string; failed: string; off: string; removable: string };
  /** The key of each company's Admin, to raise a request for (`listRaisableFor`). */
  raiseFor: { own: string; other: string };
  /** An SLA to edit, archive and restore, and a closed day to remove. */
  slas: { kept: string; closedDay: string };
  /** The key of a tag to edit, archive and restore (decision 0073). */
  tag: string;
  /** The key of a custom field to edit, move, archive and restore (decision 0078). */
  field: string;
  /** A Support staff member nothing else changes, to log time for (decision 0066). */
  timeWorker: string;
  /**
   * Logged time to correct or remove, one entry for each operation that does: the actor's own on
   * each request, and that colleague's on the own request.
   */
  times: {
    own: string;
    other: string;
    internal: string;
    removable: string;
    colleagues: string;
    colleaguesRemovable: string;
  };
  /** A bundle of reserved hours of company A to change, and another to remove (decision 0068). */
  bundles: { kept: string; removable: string };
  /** An access token of the acting user's and one of the outsider's (decision 0081). */
  apiTokens: { own: string; others: string };
  /**
   * A registered app to view, change and allow, another to remove, and a
   * connection of the acting user's and one of the outsider's (decision 0086).
   */
  oauth: { app: string; removable: string; ownConnection: string; othersConnection: string };
  /** An app of each company's own (decision 0106), with a connection of the outsider's to it. */
  companyApps: Record<'own' | 'other', { app: string; connection: string }>;
  /**
   * The keys of two projects (decision 0088): one company A has Work access to, with the acting
   * user one of its staff members when they're on the staff, and one only company B has access to.
   * Each has two tasks, numbers 1 and 2, the first with a checklist item (`items`), and the
   * acting user commented on project A's first (`ownComment`). Their files (decision 0089): one
   * on each first task's description, one more on project A's to remove, and one on the acting
   * user's comment. Each first task has time logged (decision 0093): an entry of the acting
   * user's and one of the outsider's (`times`); `workerKey` names company A's Admin in project A,
   * someone who works on it, to log time for. Each project has an open milestone (`milestones`)
   * and a label keyed `design`.
   */
  projects: {
    own: string;
    other: string;
    ownComment: string;
    items: { own: string; other: string };
    files: { own: string; other: string; removable: string; onOwnComment: string };
    times: Record<'own' | 'other', { mine: string; others: string }>;
    versions: { own: string; other: string };
    workerKey: string;
    milestones: { own: string; other: string };
  };
}

/**
 * A request's details as the staff's form sends them, with a new title, and
 * the details it started from: those of {@link NEW_REQUEST}, a bug.
 */
const NEW_DETAILS = {
  title: 'The printer on floor 2 is broken',
  type: 'hotfix',
  priority: 'high',
  was: { title: 'The printer is broken', type: 'bug', priority: 'normal' },
};

/** A project's milestone as whoever edits the project fills it in. */
const NEW_MILESTONE = { name: 'Beta', description: 'The first look.', due: '2027-03-01' };

/** How the time to correct is changed: to half an hour, keeping who worked it. */
const CHANGED_TIME = {
  worker: '',
  day: '2026-11-30',
  hours: '',
  minutes: '30',
  description: 'Replaced the toner.',
  counts: true,
  shown: false,
};

/**
 * A bundle as its form sends it, without its company: 10 hours from 1 December 2026, with a
 * reference.
 */
const NEW_BUNDLE = {
  hours: '10',
  minutes: '',
  startsOn: '2026-12-01',
  endsOn: '',
  reference: 'INV-2026-12',
  note: '',
};

/** A task as its form sends it, without its project (decision 0088). */
const NEW_TASK = {
  title: 'Replace the hero image',
  description: 'The new one is in the shared folder.',
  priority: 'high',
  due: '2026-12-18',
} as const;

/**
 * A request as its form sends it, without its company: with the stored
 * custom field filled in, which `edit request field` may have made required.
 */
const NEW_REQUEST = {
  title: 'The printer is broken',
  description: 'It prints blank pages.',
  type: 'bug',
  fields: { order_number: 'PO-1001' },
} as const;

/** An app's fields, as the staff's form sends them (decision 0086). */
const NEW_APP = {
  name: 'Adiutor Tests Sync',
  scopes: ['read', 'write'],
  redirectUris: ['https://adiutor.test/oauth/callback'],
};

/** The password the acting user is given in `deactivate own account`. */
const OWN_PASSWORD = 'correct horse battery';

/** One operation: what it does, on which target, and how to run it in a world. */
type Operation = [name: string, run: (world: World) => Promise<unknown>];

/**
 * Finds the actor's own membership in company A, first making staff (who
 * aren't members) a Watcher there, so everyone has a role of their own to
 * try to raise.
 *
 * @param world - The world.
 * @returns The membership ID.
 */
async function ownMembership(world: World): Promise<string> {
  const [found] = await db
    .select({ id: membership.id })
    .from(membership)
    .where(and(eq(membership.companyId, world.own.id), eq(membership.userId, world.actor.id)));
  return found?.id ?? addMembership(db, world.own.id, world.actor.id, 'watcher');
}

/**
 * Stores a saved reply of its own for an operation that changes or removes
 * one, so each role's operation has a target.
 *
 * @param ownerUserId - Whose own reply it is, or `null` for a shared one.
 * @returns Its ID.
 */
async function storeSavedReply(ownerUserId: string | null): Promise<string> {
  const { id } = firstRow(
    await db
      .insert(savedReply)
      .values({ ownerUserId, title: 'Thanks', body: 'Hi' })
      .returning({ id: savedReply.id }),
    'the saved reply',
  );
  return id;
}

/**
 * Lists the operations, each named after what it does and on which target.
 *
 * @returns The operations.
 */
function listOperations(): Operation[] {
  return [
    ['list members (own)', (w) => listMembers(ctx, w.actor, w.own.id)],
    ['list members (other)', (w) => listMembers(ctx, w.actor, w.other.id)],
    ['list invitations (own)', (w) => listPendingInvitations(ctx, w.actor, w.own.id)],
    ['list invitations (other)', (w) => listPendingInvitations(ctx, w.actor, w.other.id)],
    ['list invite links (own)', (w) => listInviteLinks(ctx, w.actor, w.own.id)],
    ['list invite links (other)', (w) => listInviteLinks(ctx, w.actor, w.other.id)],
    [
      'invite (own)',
      (w) =>
        inviteByEmail(ctx, w.actor, {
          companyId: w.own.id,
          email: 'new@adiutor.test',
          role: 'watcher',
        }),
    ],
    [
      'invite (other)',
      (w) =>
        inviteByEmail(ctx, w.actor, {
          companyId: w.other.id,
          email: 'new@adiutor.test',
          role: 'watcher',
        }),
    ],
    [
      'bulk invite (own)',
      (w) =>
        inviteManyByEmail(ctx, w.actor, {
          companyId: w.own.id,
          emails: 'bulk.one@adiutor.test, bulk.two@adiutor.test',
          role: 'watcher',
        }),
    ],
    [
      'bulk invite (other)',
      (w) =>
        inviteManyByEmail(ctx, w.actor, {
          companyId: w.other.id,
          emails: 'bulk.one@adiutor.test, bulk.two@adiutor.test',
          role: 'watcher',
        }),
    ],
    [
      'resend invitation (own)',
      (w) =>
        resendInvitation(ctx, w.actor, {
          companyId: w.own.id,
          invitationId: w.invitationsToResend.own,
        }),
    ],
    [
      'resend invitation (other)',
      (w) =>
        resendInvitation(ctx, w.actor, {
          companyId: w.other.id,
          invitationId: w.invitationsToResend.other,
        }),
    ],
    [
      'revoke invitation (own)',
      (w) =>
        revokeInvitation(ctx, w.actor, {
          companyId: w.own.id,
          invitationId: w.invitationsToRevoke.own,
        }),
    ],
    [
      'revoke invitation (other)',
      (w) =>
        revokeInvitation(ctx, w.actor, {
          companyId: w.other.id,
          invitationId: w.invitationsToRevoke.other,
        }),
    ],
    [
      'create invite link (own)',
      (w) => createInviteLink(ctx, w.actor, { companyId: w.own.id, role: 'watcher', validDays: 1 }),
    ],
    [
      'create invite link (other)',
      (w) =>
        createInviteLink(ctx, w.actor, { companyId: w.other.id, role: 'watcher', validDays: 1 }),
    ],
    [
      'revoke invite link (own)',
      (w) => revokeInviteLink(ctx, w.actor, { companyId: w.own.id, linkId: w.linksToRevoke.own }),
    ],
    [
      'revoke invite link (other)',
      (w) =>
        revokeInviteLink(ctx, w.actor, { companyId: w.other.id, linkId: w.linksToRevoke.other }),
    ],
    ['join with invite link (other)', (w) => joinWithInviteLink(ctx, w.linkToOther, w.actor)],
    [
      'accept invitation a link sent (other)',
      async (w) => {
        const result = await acceptInvitation(ctx, w.invitationFromLink, w.actor);
        // Anything but joining means the world is wrong, not that the rules refused it.
        if (result.status !== 'joined') {
          throw new Error(`Not accepted: ${result.status}`);
        }
      },
    ],
    [
      'change role (own)',
      (w) =>
        changeMemberRole(ctx, w.actor, {
          companyId: w.own.id,
          membershipId: w.memberships.own,
          role: 'watcher',
        }),
    ],
    [
      'change role (other)',
      (w) =>
        changeMemberRole(ctx, w.actor, {
          companyId: w.other.id,
          membershipId: w.memberships.other,
          role: 'watcher',
        }),
    ],
    [
      'remove member (own)',
      (w) =>
        removeMember(ctx, w.actor, {
          companyId: w.own.id,
          membershipId: w.membershipsToRemove.own,
        }),
    ],
    [
      'remove member (other)',
      (w) =>
        removeMember(ctx, w.actor, {
          companyId: w.other.id,
          membershipId: w.membershipsToRemove.other,
        }),
    ],
    [
      'raise own role (own)',
      async (w) =>
        changeMemberRole(ctx, w.actor, {
          companyId: w.own.id,
          membershipId: await ownMembership(w),
          role: 'admin',
        }),
    ],
    [
      'add existing user (own)',
      (w) => addMember(ctx, w.actor, { companyId: w.own.id, userId: w.outsider, role: 'watcher' }),
    ],
    [
      'add existing user (other)',
      (w) =>
        addMember(ctx, w.actor, { companyId: w.other.id, userId: w.outsider, role: 'watcher' }),
    ],
    // A new name each, so the rename changes something; the URL name stays.
    [
      'rename company (own)',
      (w) =>
        updateCompany(ctx, w.actor, {
          companyId: w.own.id,
          name: `${w.own.name} Renamed`,
          slug: w.own.slug,
        }),
    ],
    [
      'rename company (other)',
      (w) =>
        updateCompany(ctx, w.actor, {
          companyId: w.other.id,
          name: `${w.other.name} Renamed`,
          slug: w.other.slug,
        }),
    ],
    // Each company is deactivated and then reactivated, so both really change it and the
    // operations after them find it active again.
    [
      'deactivate company (own)',
      (w) => setCompanyActive(ctx, w.actor, { companyId: w.own.id, active: false }),
    ],
    [
      'reactivate company (own)',
      (w) => setCompanyActive(ctx, w.actor, { companyId: w.own.id, active: true }),
    ],
    [
      'deactivate company (other)',
      (w) => setCompanyActive(ctx, w.actor, { companyId: w.other.id, active: false }),
    ],
    [
      'reactivate company (other)',
      (w) => setCompanyActive(ctx, w.actor, { companyId: w.other.id, active: true }),
    ],
    ['list companies', (w) => listCompanies(ctx, w.actor)],
    ['see whether Companies shows', (w) => showsCompanies(ctx, w.actor)],
    [
      'add company',
      (w) =>
        registerCompany(ctx, w.actor, {
          name: 'Adiutor Tests New',
          slug: 'adiutor-tests-new',
          adminEmail: 'boss@adiutor.test',
        }),
    ],
    [
      'invite staff',
      (w) =>
        inviteByEmail(ctx, w.actor, {
          companyId: null,
          email: 'staff@adiutor.test',
          role: 'support',
        }),
    ],
    [
      'create staff invite link',
      (w) =>
        createInviteLink(ctx, w.actor, { companyId: null, role: 'platform_admin', validDays: 1 }),
    ],
    ['list staff invitations', (w) => listPendingInvitations(ctx, w.actor, null)],
    ['list staff', (w) => listStaff(ctx, w.actor)],
    ['view staff settings', (w) => getStaffSettings(ctx, w.actor)],
    ['view brand colours', (w) => getBrandColours(ctx, w.actor)],
    ['view the logo and icon settings', (w) => getBrandImageSettings(ctx, w.actor)],
    ['view the light or dark mode', (w) => getForcedTheme(ctx, w.actor)],
    ['choose own language', (w) => setOwnLocale(ctx, w.actor, 'nl-NL')],
    ['save own first time zone', (w) => saveFirstTimeZone(ctx, w.actor, 'Europe/Amsterdam')],
    ['choose own time zone', (w) => setOwnTimeZone(ctx, w.actor, 'Europe/Amsterdam')],
    ['choose own time format', (w) => setOwnTimeFormat(ctx, w.actor, '12h')],
    ['choose own picture', (w) => setOwnPicture(ctx, w.actor, 'initials')],
    ['turn off own emails about requests', (w) => setOwnRequestEmails(ctx, w.actor, false)],
    ['turn on own emails about new requests', (w) => setOwnNewRequestEmails(ctx, w.actor, true)],
    ['turn off own emails about tasks', (w) => setOwnTaskEmails(ctx, w.actor, false)],
    ['turn off own emails about reserved hours', (w) => setOwnHoursEmails(ctx, w.actor, false)],
    [
      'choose how own request activity reads',
      (w) => setActivityView(ctx, w.actor, { order: 'newest', groups: ['replies'] }),
    ],
    ['dismiss own MFA recommendation', (w) => dismissMfaRecommendation(ctx, w.actor)],
    ['turn off sign-ins by staff', (w) => setStaffSignInAllowed(ctx, w.actor, false)],
    ["sign out another user's device", (w) => revokeOwnSession(ctx, w.actor, w.othersSession)],
    [
      "confirm another user's provider account",
      // With a fresh sign-in, which the actors here lack, so only the account's owner decides.
      (w) => confirmConnectedProvider(ctx, { ...w.actor, signedInAt: new Date() }, w.othersAccount),
    ],
    [
      'save the setup basics',
      (w) =>
        saveSetupBasics(ctx, w.actor, {
          name: 'Adiutor Tests',
          defaultLocale: 'nl-NL',
          offered: ['en-US', 'nl-NL'],
          timeZone: 'Europe/Amsterdam',
          timeFormat: '24h',
          pageLocale: 'en-US',
        }),
    ],
    ['dismiss the setup notice', (w) => dismissSetupNotice(ctx, w.actor)],
    ['leave a setup step', (w) => passSetupStep(ctx, w.actor, 'branding', 'done')],
    ['see whether a setup step is set', (w) => isSetupStepSet(ctx, w.actor, 'branding')],
    ['view the server check', (w) => readServerChecks(ctx, w.actor)],
    [
      'send a test email',
      (w) => sendTestEmail(ctx, w.actor, { SMTP_URL: 'smtp://smtp.adiutor.test:587' }),
    ],
    ['finish the setup', (w) => finishSetup(ctx, w.actor)],
    ['rename staff', (w) => renameStaff(ctx, w.actor, 'Adiutor Tests')],
    [
      'set languages',
      (w) => setLanguages(ctx, w.actor, { defaultLocale: 'nl-NL', offered: ['en-US', 'nl-NL'] }),
    ],
    ['set default time format', (w) => setDefaultTimeFormat(ctx, w.actor, '12h')],
    ['set default time zone', (w) => setDefaultTimeZone(ctx, w.actor, 'Europe/Amsterdam')],
    [
      'set brand colours',
      (w) => setBrandColours(ctx, w.actor, { accent: '#c2185b', accentDark: '', tint: '' }),
    ],
    [
      'upload the logo',
      (w) => setBrandImage(ctx, w.actor, 'logo', readFileSync('public/brand/logo.png')),
    ],
    ['remove the logo', (w) => removeBrandImage(ctx, w.actor, 'logo')],
    ['keep every page in dark mode', (w) => setForcedTheme(ctx, w.actor, 'dark')],
    ['set request prefix', (w) => setRequestPrefix(ctx, w.actor, 'HELP')],
    [
      'choose the type of requests raised by email',
      (w) => setEmailRequestType(ctx, w.actor, 'bug'),
    ],
    // Settings decide, whatever the checkout's environment says (`{}`); a new folder for each try.
    ['view attachment settings', (w) => getAttachmentSettings(ctx, w.actor, {})],
    [
      'choose where attachments are kept',
      (w) =>
        saveAttachmentStorage(
          ctx,
          w.actor,
          { driver: 'local', dir: mkdtempSync(join(tmpdir(), 'adiutor-matrix-')) },
          {},
        ),
    ],
    ['choose the largest attachment', (w) => saveAttachmentLimit(ctx, w.actor, '20', {})],
    [
      'set up where attachments are kept',
      (w) =>
        setUpStorage(ctx, w.actor, {
          ATTACHMENTS_STORAGE: 'local',
          ATTACHMENTS_DIR: mkdtempSync(join(tmpdir(), 'adiutor-matrix-')),
        }),
    ],
    // A file nobody may download is missing to them: `loadAttachment` answers nothing.
    ["download a description's file (own)", (w) => download(w.actor, w.attachments.own)],
    ["download a description's file (other)", (w) => download(w.actor, w.attachments.other)],
    ["download an internal note's file (own)", (w) => download(w.actor, w.attachments.ownNote)],
    ["download a task's file (own)", (w) => download(w.actor, w.projects.files.own)],
    ["download a task's file (other)", (w) => download(w.actor, w.projects.files.other)],
    [
      'upload a file to attach',
      (w) =>
        uploadAttachment(ctx, w.actor, {
          name: 'screenshot.png',
          size: 8,
          /**
           * Reads the file's bytes.
           *
           * @returns The bytes.
           */
          read: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        }),
    ],
    [
      'give an uploaded video its frame',
      async (w) => {
        const { signedInAsStaffId } = signedInAsWork(w.actor);
        const video = await storeAttachment(db, storage, {
          uploadedBy: w.actor.id,
          name: 'demo.webm',
          contentType: 'video/webm',
          ...(signedInAsStaffId && { signedInAsStaffId }),
        });
        return setVideoFrame(ctx, w.actor, { attachment: video, frame: new Uint8Array([0xff]) });
      },
    ],
    // After the upload, which it would refuse.
    ['turn attaching files off', (w) => saveAttachmentsEnabled(ctx, w.actor, false, {})],
    [
      'remove an attachment',
      (w) =>
        removeAttachment(ctx, w.actor, {
          request: w.requests.own,
          attachment: w.attachments.removable,
        }),
    ],
    // Settings decide (`{}`), and the test email goes nowhere: what's checked is who may.
    ['view email settings', (w) => getSmtpSettings(ctx, w.actor, {})],
    [
      'choose the mail server',
      (w) =>
        saveSmtpSettings(
          ctx,
          w.actor,
          {
            host: 'localhost',
            port: '1025',
            security: 'none',
            username: '',
            password: '',
            fromName: '',
            fromAddress: 'no-reply@adiutor.test',
          },
          {},
          async () => {},
        ),
    ],
    // Settings decide (`{}`), and the test login goes nowhere: what's checked is who may.
    ['view incoming mail settings', (w) => getIncomingMailSettings(ctx, w.actor, {})],
    [
      'choose the mailbox for replies',
      (w) =>
        saveIncomingMailSettings(
          ctx,
          w.actor,
          {
            host: 'localhost',
            port: '143',
            security: 'none',
            username: 'replies@adiutor.test',
            password: 'secret',
            replyAddress: 'support@adiutor.test',
          },
          {},
          async () => {},
        ),
    ],
    ['turn off replies by email', (w) => removeIncomingMailSettings(ctx, w.actor, {})],
    // Settings decide, and the provider isn't asked: what's checked is who may.
    ['view sign-in providers', (w) => getSignInProviderSettings(ctx, w.actor, NO_PROVIDERS)],
    [
      'set up a sign-in provider',
      (w) =>
        saveSignInProvider(
          ctx,
          w.actor,
          { provider: 'google', clientId: 'adiutor-tests', clientSecret: 'secret' },
          NO_PROVIDERS,
          async () => {},
        ),
    ],
    [
      'turn off a sign-in provider',
      (w) => turnOffSignInProvider(ctx, w.actor, 'google', NO_PROVIDERS),
    ],
    ['list request types', (w) => listRequestTypes(ctx, w.actor)],
    [
      'add request type',
      (w) =>
        addRequestType(ctx, w.actor, {
          name: 'Printers',
          description: 'A printer acts up.',
          startingPriority: 'normal',
        }),
    ],
    [
      'edit request type',
      (w) =>
        updateRequestType(ctx, w.actor, {
          type: 'support',
          name: 'Help',
          description: 'A question.',
          startingPriority: 'normal',
        }),
    ],
    ['move request type', (w) => moveRequestType(ctx, w.actor, { type: 'bug', direction: 'up' })],
    ['archive request type', (w) => archiveRequestType(ctx, w.actor, { type: 'new_feature' })],
    ['restore request type', (w) => restoreRequestType(ctx, w.actor, { type: 'new_feature' })],
    ['list tags', (w) => listTags(ctx, w.actor)],
    ['add tag', (w) => addTag(ctx, w.actor, { name: 'Onboarding', tone: 'green' })],
    ['edit tag', (w) => updateTag(ctx, w.actor, { tag: w.tag, name: 'Invoices', tone: 'blue' })],
    ['archive tag', (w) => archiveTag(ctx, w.actor, { tag: w.tag })],
    ['restore tag', (w) => restoreTag(ctx, w.actor, { tag: w.tag })],
    ['list request fields', (w) => listRequestFields(ctx, w.actor)],
    [
      'add request field',
      (w) =>
        addRequestField(ctx, w.actor, {
          name: 'Version',
          description: '',
          kind: 'short_text',
          filledBy: 'company',
          required: false,
          multiple: false,
          placement: 'details',
          options: [],
        }),
    ],
    [
      'edit request field',
      (w) =>
        updateRequestField(ctx, w.actor, {
          field: w.field,
          name: 'Purchase order',
          description: 'From your system.',
          required: true,
          placement: 'card',
          options: [],
        }),
    ],
    [
      'move request field',
      (w) => moveRequestField(ctx, w.actor, { field: w.field, direction: 'down' }),
    ],
    ['archive request field', (w) => archiveRequestField(ctx, w.actor, { field: w.field })],
    ['restore request field', (w) => restoreRequestField(ctx, w.actor, { field: w.field })],
    [
      'list saved replies for a request',
      (w) => listSavedRepliesFor(ctx, w.actor, { request: w.requests.own }),
    ],
    ['list own saved replies', (w) => listOwnSavedReplies(ctx, w.actor)],
    ['add own saved reply', (w) => addSavedReply(ctx, w.actor, { title: 'Thanks', body: 'Hi' })],
    [
      'edit own saved reply',
      async (w) =>
        updateSavedReply(ctx, w.actor, {
          reply: await storeSavedReply(w.actor.id),
          title: 'Thanks again',
          body: 'Hi',
        }),
    ],
    [
      'remove own saved reply',
      async (w) => removeSavedReply(ctx, w.actor, { reply: await storeSavedReply(w.actor.id) }),
    ],
    ['list shared replies', (w) => listSharedSavedReplies(ctx, w.actor)],
    [
      'add shared reply',
      (w) => addSavedReply(ctx, w.actor, { shared: true, title: 'Welcome', body: 'Hi' }),
    ],
    [
      'edit shared reply',
      async (w) =>
        updateSavedReply(ctx, w.actor, {
          reply: await storeSavedReply(null),
          shared: true,
          title: 'Welcome back',
          body: 'Hi',
        }),
    ],
    [
      'remove shared reply',
      async (w) =>
        removeSavedReply(ctx, w.actor, { reply: await storeSavedReply(null), shared: true }),
    ],
    ['list SLAs', (w) => listSlas(ctx, w.actor)],
    ['add SLA', (w) => addSla(ctx, w.actor, { name: 'Gold', times: [] })],
    [
      'edit SLA',
      (w) =>
        updateSla(ctx, w.actor, {
          sla: w.slas.kept,
          name: 'Silver',
          times: [
            {
              type: 'bug',
              counting: 'business_hours',
              responseHours: '4',
              responseMinutes: '',
              resolutionHours: '40',
              resolutionMinutes: '',
            },
          ],
        }),
    ],
    ['archive SLA', (w) => archiveSla(ctx, w.actor, { sla: w.slas.kept })],
    ['restore SLA', (w) => restoreSla(ctx, w.actor, { sla: w.slas.kept })],
    ['view business hours', (w) => getBusinessHours(ctx, w.actor)],
    [
      'set business hours',
      (w) =>
        setBusinessHours(ctx, w.actor, {
          opensAt: '08:00',
          closesAt: '16:00',
          workingDays: ['1', '2', '3', '4', '5'],
        }),
    ],
    ['list closed days', (w) => listClosedDays(ctx, w.actor)],
    [
      'add closed day',
      (w) => addClosedDay(ctx, w.actor, { day: '2026-12-26', name: 'Boxing Day' }),
    ],
    ['remove closed day', (w) => removeClosedDay(ctx, w.actor, { closedDay: w.slas.closedDay })],
    ['view company SLA (own)', (w) => getCompanySla(ctx, w.actor, { company: w.own.id })],
    ['view company SLA (other)', (w) => getCompanySla(ctx, w.actor, { company: w.other.id })],
    ["list companies' SLAs", (w) => companySlas(ctx, w.actor, [w.own.id, w.other.id])],
    ['view SLA report (own)', (w) => getSlaReport(ctx, w.actor, { company: w.own.id })],
    ['view SLA report (other)', (w) => getSlaReport(ctx, w.actor, { company: w.other.id })],
    ['view SLA report (every company)', (w) => getSlaReport(ctx, w.actor)],
    ['view requests report', (w) => getRequestsReport(ctx, w.actor)],
    ['see whether Reports shows', (w) => showsReports(ctx, w.actor)],
    [
      'set company SLA (own)',
      (w) => setCompanySla(ctx, w.actor, { company: w.own.id, sla: w.slas.kept }),
    ],
    [
      'set company SLA (other)',
      (w) => setCompanySla(ctx, w.actor, { company: w.other.id, sla: '' }),
    ],
    ['list webhooks', (w) => listWebhooks(ctx, w.actor)],
    ['list webhook events', (w) => listWebhookEvents(ctx, w.actor)],
    ['view webhook', (w) => getWebhook(ctx, w.actor, { webhook: w.webhooks.kept })],
    [
      'add webhook',
      (w) =>
        addWebhook(ctx, w.actor, {
          name: 'Procurement',
          url: 'https://hooks.adiutor.test/in',
          format: 'json',
          events: ['raised', 'reply'],
          allTypes: true,
          types: [],
        }),
    ],
    [
      'change webhook',
      (w) =>
        updateWebhook(ctx, w.actor, {
          webhook: w.webhooks.kept,
          name: 'Purchasing',
          url: '',
          format: 'chat',
          events: ['raised'],
          allTypes: false,
          types: ['bug'],
        }),
    ],
    ['renew webhook secret', (w) => renewWebhookSecret(ctx, w.actor, { webhook: w.webhooks.kept })],
    ['list webhook deliveries', (w) => listDeliveries(ctx, w.actor, { webhook: w.webhooks.kept })],
    // To an address that never resolves (`.test`): it fails at once, which a test only reports.
    ['send a webhook test', (w) => sendTestEvent(ctx, w.actor, { webhook: w.webhooks.kept })],
    [
      'send a webhook delivery again',
      (w) =>
        resendDelivery(ctx, w.actor, { webhook: w.webhooks.kept, delivery: w.webhooks.failed }),
    ],
    [
      'turn webhook off',
      (w) => setWebhookOn(ctx, w.actor, { webhook: w.webhooks.kept, on: false }),
    ],
    ['turn webhook on', (w) => setWebhookOn(ctx, w.actor, { webhook: w.webhooks.off, on: true })],
    ['remove webhook', (w) => removeWebhook(ctx, w.actor, { webhook: w.webhooks.removable })],
    [
      'change staff role',
      (w) => changeStaffRole(ctx, w.actor, { userId: w.staffMember, role: 'finance' }),
    ],
    ['remove from staff', (w) => removeFromStaff(ctx, w.actor, w.staffToRemove)],
    ['list users', (w) => listUsers(ctx, w.actor)],
    ['view user', (w) => getUserDetail(ctx, w.actor, w.outsider)],
    ["list a user's companies", (w) => listUserCompanies(ctx, w.actor, w.outsider)],
    ["list a user's devices", (w) => listUserDevices(ctx, w.actor, w.outsider)],
    ['check signing in as a user', (w) => impersonationVerdictFor(ctx, w.actor, w.outsider)],
    ['list addable companies', (w) => listAddableCompanies(ctx, w.actor, w.outsider)],
    [
      'sign in as a user',
      // Before `deactivate user` deactivates the outsider. In a session of their own, with the
      // strong MFA it needs, which the actors here lack, so only the role decides.
      async (w) =>
        startImpersonation(
          ctx,
          {
            ...w.actor,
            sessionId: await createSession(db, w.actor.id),
            strongMfa: true,
            strongMfaConfirmedUntil: new Date(Date.now() + 60_000),
          },
          { userId: w.outsider },
        ),
    ],
    ['register user', (w) => registerUser(ctx, w.actor, 'registered@adiutor.test')],
    ['reset MFA', (w) => resetUserMfa(ctx, w.actor, w.outsider)],
    ['sign out everywhere', (w) => signOutUserEverywhere(ctx, w.actor, w.outsider)],
    ['deactivate user', (w) => deactivateUser(ctx, w.actor, w.outsider)],
    ['reactivate user', (w) => reactivateUser(ctx, w.actor, w.deactivated)],
    ['delete user', (w) => deleteUser(ctx, w.actor, w.deletable, 'deletable@adiutor.test')],
    ['view audit log', (w) => listAuditEvents(ctx, w.actor, w.outsider)],
    ['list the audit log', (w) => listAuditLog(ctx, w.actor)],
    ['look up an error reference', (w) => findErrorReference(ctx, w.actor, '7KQ2-M9XD')],
    ['list recent errors', (w) => listRecentErrors(ctx, w.actor)],
    ['view jobs', (w) => loadJobsOverview(ctx, w.actor)],
    ['list job runs', (w) => listJobRuns(ctx, w.actor)],
    ['list failed queued jobs', (w) => listFailedJobs(ctx, w.actor)],
    // Pausing first, so resuming finds it paused when it's allowed.
    ['pause a job', (w) => pauseJob(ctx, w.actor, 'retention')],
    ['resume a job', (w) => resumeJob(ctx, w.actor, 'retention')],
    ['run a job now', (w) => runJobFromPage(ctx, w.actor, 'retention')],
    ['retry a failed queued job', (w) => retryFailedJobs(ctx, w.actor, { id: w.failedJobs.retry })],
    [
      'discard a failed queued job',
      (w) => discardFailedJobs(ctx, w.actor, { id: w.failedJobs.discard }),
    ],
    // Last: it deactivates the acting user.
    ['list requests', (w) => listRequests(ctx, w.actor)],
    ['see whether Requests shows', (w) => showsRequests(ctx, w.actor)],
    ['list requests (own)', (w) => listRequests(ctx, w.actor, { company: w.own.id })],
    ['list requests (other)', (w) => listRequests(ctx, w.actor, { company: w.other.id })],
    ['show requests as a board', (w) => listBoard(ctx, w.actor)],
    ['show requests as a board (own)', (w) => listBoard(ctx, w.actor, { company: w.own.id })],
    ['show requests as a board (other)', (w) => listBoard(ctx, w.actor, { company: w.other.id })],
    ['list requests (internal)', (w) => listRequests(ctx, w.actor, { company: INTERNAL_CHOICE })],
    [
      'show requests as a board (internal)',
      (w) => listBoard(ctx, w.actor, { company: INTERNAL_CHOICE }),
    ],
    ['list companies to raise a request for', (w) => listRequestCompanies(ctx, w.actor)],
    ['look up a request (own)', (w) => findRequest(ctx, w.actor, w.requests.own)],
    ['look up a request (other)', (w) => findRequest(ctx, w.actor, w.requests.other)],
    ['view request (own)', (w) => getRequest(ctx, w.actor, w.requests.own)],
    ['view request (other)', (w) => getRequest(ctx, w.actor, w.requests.other)],
    ['look up a request (internal)', (w) => findRequest(ctx, w.actor, w.requests.internal)],
    ['view request (internal)', (w) => getRequest(ctx, w.actor, w.requests.internal)],
    [
      'raise request (internal)',
      (w) => raiseRequest(ctx, w.actor, { ...NEW_REQUEST, companyId: INTERNAL_CHOICE }),
    ],
    [
      'raise request for someone (internal)',
      (w) =>
        raiseRequest(ctx, w.actor, {
          ...NEW_REQUEST,
          companyId: INTERNAL_CHOICE,
          raisedFor: w.raiseFor.own,
        }),
    ],
    [
      'reply to request (internal)',
      (w) => replyToRequest(ctx, w.actor, { request: w.requests.internal, body: 'Any news?' }),
    ],
    [
      'send a reply as the solution (internal)',
      (w) =>
        replyToRequest(ctx, w.actor, {
          request: w.requests.internal,
          body: 'Renewed.',
          status: 'proposed',
        }),
    ],
    [
      'answer a solution (internal)',
      (w) => answerSolution(ctx, w.actor, { request: w.requests.internal, answer: 'approve' }),
    ],
    [
      'rate a request (internal)',
      (w) => rateRequest(ctx, w.actor, { request: w.done.internal, stars: 4, comment: '' }),
    ],
    [
      'set request status (internal)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.internal, status: 'todo' }),
    ],
    [
      'edit request details (internal)',
      (w) => updateRequestDetails(ctx, w.actor, { ...NEW_DETAILS, request: w.requests.internal }),
    ],
    [
      'change request tags (internal)',
      (w) =>
        changeRequestTags(ctx, w.actor, { request: w.requests.internal, add: [w.tag], remove: [] }),
    ],
    [
      'link requests (internal)',
      (w) => linkRequests(ctx, w.actor, { request: w.requests.internal, other: w.requests.own }),
    ],
    [
      'merge a duplicate (internal)',
      (w) =>
        mergeRequest(ctx, w.actor, { request: w.duplicates.internal, into: w.requests.internal }),
    ],
    [
      'assign request (internal)',
      (w) =>
        changeAssignees(ctx, w.actor, {
          request: w.requests.internal,
          add: [w.actor.id],
          remove: [],
        }),
    ],
    [
      'change request fields (internal)',
      (w) =>
        changeRequestFields(ctx, w.actor, {
          request: w.requests.internal,
          values: { [w.field]: { was: null, to: 'PO-1001' } },
        }),
    ],
    [
      'edit request description (internal)',
      (w) =>
        editRequestDescription(ctx, w.actor, {
          request: w.requests.internal,
          text: 'The certificates run out on Friday.',
          edits: 0,
        }),
    ],
    [
      'add internal note (internal)',
      (w) => addNote(ctx, w.actor, { request: w.requests.internal, body: 'Ask the host.' }),
    ],
    [
      'list who can be mentioned in a request (internal)',
      (w) => listMentionable(ctx, w.actor, { request: w.requests.internal }),
    ],
    [
      'list who can be mentioned in a new request (internal)',
      (w) => listMentionable(ctx, w.actor, { internal: true }),
    ],
    [
      'subscribe to request (internal)',
      (w) => subscribe(ctx, w.actor, { request: w.requests.internal }),
    ],
    [
      'unsubscribe from request (internal)',
      (w) => unsubscribe(ctx, w.actor, { request: w.requests.internal }),
    ],
    [
      'change request subscribers (internal)',
      (w) => changeSubscribers(ctx, w.actor, { request: w.requests.internal, add: [], remove: [] }),
    ],
    [
      'list who can be subscribed to a request (internal)',
      (w) => listSubscribable(ctx, w.actor, w.requests.internal),
    ],
    [
      'raise request (own)',
      (w) => raiseRequest(ctx, w.actor, { ...NEW_REQUEST, companyId: w.own.id }),
    ],
    [
      'raise request (other)',
      (w) => raiseRequest(ctx, w.actor, { ...NEW_REQUEST, companyId: w.other.id }),
    ],
    ['list who a request can be raised for (own)', (w) => listRaisableFor(ctx, w.actor, w.own.id)],
    [
      'list who a request can be raised for (other)',
      (w) => listRaisableFor(ctx, w.actor, w.other.id),
    ],
    [
      'raise request for someone (own)',
      (w) =>
        raiseRequest(ctx, w.actor, {
          ...NEW_REQUEST,
          companyId: w.own.id,
          raisedFor: w.raiseFor.own,
        }),
    ],
    [
      'raise request for someone (other)',
      (w) =>
        raiseRequest(ctx, w.actor, {
          ...NEW_REQUEST,
          companyId: w.other.id,
          raisedFor: w.raiseFor.other,
        }),
    ],
    [
      'reply to request (own)',
      (w) => replyToRequest(ctx, w.actor, { request: w.requests.own, body: 'Any news?' }),
    ],
    [
      'reply to request (other)',
      (w) => replyToRequest(ctx, w.actor, { request: w.requests.other, body: 'Any news?' }),
    ],
    [
      'reply and wait for the company (own)',
      (w) =>
        replyToRequest(ctx, w.actor, {
          request: w.requests.own,
          body: 'Which printer is it?',
          status: 'waiting',
        }),
    ],
    // In this order, each on the request as the one before left it: done, then cancelled or
    // (for the company, which can't cancel a done request) still done, then open again.
    [
      'mark request done (own)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.own, status: 'done' }),
    ],
    [
      'cancel request (own)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.own, status: 'cancelled' }),
    ],
    [
      'reopen request (own)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.own, status: 'open' }),
    ],
    // The staff send a solution; the company answers one (here the request only waits for an
    // approval when a staff role sent it just before, so the company's answer finds it changed).
    [
      'send a reply as the solution (own)',
      (w) =>
        replyToRequest(ctx, w.actor, {
          request: w.requests.own,
          body: 'Fixed: the toner was empty.',
          status: 'proposed',
        }),
    ],
    [
      'answer a solution (own)',
      (w) => answerSolution(ctx, w.actor, { request: w.requests.own, answer: 'approve' }),
    ],
    [
      'rate a request (own)',
      (w) => rateRequest(ctx, w.actor, { request: w.done.own, stars: 4, comment: '' }),
    ],
    [
      'rate a request (other)',
      (w) => rateRequest(ctx, w.actor, { request: w.done.other, stars: 4, comment: '' }),
    ],
    [
      'set request status (own)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.own, status: 'todo' }),
    ],
    [
      'set request status (other)',
      (w) => changeRequestStatus(ctx, w.actor, { request: w.requests.other, status: 'todo' }),
    ],
    [
      'edit request details (own)',
      (w) => updateRequestDetails(ctx, w.actor, { ...NEW_DETAILS, request: w.requests.own }),
    ],
    [
      'edit request details (other)',
      (w) => updateRequestDetails(ctx, w.actor, { ...NEW_DETAILS, request: w.requests.other }),
    ],
    // The actor assigns themselves: anyone who may assign can be assigned.
    [
      'assign request (own)',
      (w) =>
        changeAssignees(ctx, w.actor, { request: w.requests.own, add: [w.actor.id], remove: [] }),
    ],
    [
      'assign request (other)',
      (w) =>
        changeAssignees(ctx, w.actor, { request: w.requests.other, add: [w.actor.id], remove: [] }),
    ],
    // Tags are the staff's (decision 0073): the staff who work on requests put them on.
    [
      'change request tags (own)',
      (w) => changeRequestTags(ctx, w.actor, { request: w.requests.own, add: [w.tag], remove: [] }),
    ],
    [
      'change request tags (other)',
      (w) =>
        changeRequestTags(ctx, w.actor, { request: w.requests.other, add: [w.tag], remove: [] }),
    ],
    // A company field (decision 0078): the company's people who take part fill it in too.
    [
      'change request fields (own)',
      (w) =>
        changeRequestFields(ctx, w.actor, {
          request: w.requests.own,
          values: { [w.field]: { was: null, to: 'PO-1001' } },
        }),
    ],
    [
      'change request fields (other)',
      (w) =>
        changeRequestFields(ctx, w.actor, {
          request: w.requests.other,
          values: { [w.field]: { was: null, to: 'PO-1001' } },
        }),
    ],
    // Links are the staff's (decision 0077): the staff who work on requests make and remove them.
    [
      'link requests (own)',
      (w) => linkRequests(ctx, w.actor, { request: w.requests.own, other: w.requests.internal }),
    ],
    [
      'link requests (other)',
      (w) => linkRequests(ctx, w.actor, { request: w.requests.other, other: w.requests.internal }),
    ],
    [
      'unlink requests (own)',
      (w) => unlinkRequests(ctx, w.actor, { request: w.requests.own, other: w.requests.internal }),
    ],
    [
      'unlink requests (other)',
      (w) =>
        unlinkRequests(ctx, w.actor, { request: w.requests.other, other: w.requests.internal }),
    ],
    [
      'merge a duplicate (own)',
      (w) => mergeRequest(ctx, w.actor, { request: w.duplicates.own, into: w.requests.own }),
    ],
    [
      'merge a duplicate (other)',
      (w) => mergeRequest(ctx, w.actor, { request: w.duplicates.other, into: w.requests.other }),
    ],
    ...((['own', 'other', 'internal'] as const).flatMap((which) => [
      [
        `delete an earlier version of a request’s text (${which})`,
        (w: World) =>
          deleteRequestTextVersion(ctx, w.actor, {
            request: w.deletableRequests[which],
            version: w.versions[which],
          }),
      ],
      [
        `delete a request (${which})`,
        (w: World) =>
          deleteRequest(ctx, w.actor, {
            request: w.deletableRequests[which],
            confirmNumber: w.deletableNumbers[which],
          }),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ['list staff to assign', (w) => listAssignableStaff(ctx, w.actor)],
    [
      'edit request description (own)',
      (w) =>
        editRequestDescription(ctx, w.actor, {
          request: w.requests.own,
          text: 'The printer prints blank pages since Monday.',
          edits: 0,
        }),
    ],
    [
      'edit request description (other)',
      (w) =>
        editRequestDescription(ctx, w.actor, {
          request: w.requests.other,
          text: 'The printer prints blank pages since Monday.',
          edits: 0,
        }),
    ],
    // Nobody in the world wrote a reply to edit: past the permission, it's someone else's.
    [
      'edit a reply that is not your own (own)',
      (w) =>
        editReply(ctx, w.actor, {
          request: w.requests.own,
          entry: '0198a8c0-0000-7000-8000-000000000099',
          text: 'Mine now.',
          edits: 0,
        }),
    ],
    [
      'add internal note (own)',
      (w) => addNote(ctx, w.actor, { request: w.requests.own, body: 'Probably the toner.' }),
    ],
    [
      'add internal note (other)',
      (w) => addNote(ctx, w.actor, { request: w.requests.other, body: 'Probably the toner.' }),
    ],
    [
      'list who can be mentioned in a request (own)',
      (w) => listMentionable(ctx, w.actor, { request: w.requests.own }),
    ],
    [
      'list who can be mentioned in a request (other)',
      (w) => listMentionable(ctx, w.actor, { request: w.requests.other }),
    ],
    [
      'list who can be mentioned in a new request (own)',
      (w) => listMentionable(ctx, w.actor, { company: w.own.id }),
    ],
    [
      'list who can be mentioned in a new request (other)',
      (w) => listMentionable(ctx, w.actor, { company: w.other.id }),
    ],
    ['count own assigned requests', (w) => countAssignedRequests(ctx, w.actor)],
    ['count overdue requests', (w) => countOverdueRequests(ctx, w.actor)],
    ['count open requests', (w) => countOpenRequests(ctx, w.actor)],
    ['subscribe to request (own)', (w) => subscribe(ctx, w.actor, { request: w.requests.own })],
    ['subscribe to request (other)', (w) => subscribe(ctx, w.actor, { request: w.requests.other })],
    [
      'unsubscribe from request (own)',
      (w) => unsubscribe(ctx, w.actor, { request: w.requests.own }),
    ],
    [
      'unsubscribe from request (other)',
      (w) => unsubscribe(ctx, w.actor, { request: w.requests.other }),
    ],
    // A change that names nobody: the rights to change other people's subscriptions are checked
    // all the same (people are named by a key, which `subscribers.int.test.ts` covers).
    [
      'change request subscribers (own)',
      (w) => changeSubscribers(ctx, w.actor, { request: w.requests.own, add: [], remove: [] }),
    ],
    [
      'change request subscribers (other)',
      (w) => changeSubscribers(ctx, w.actor, { request: w.requests.other, add: [], remove: [] }),
    ],
    [
      'list who can be subscribed to a request (own)',
      (w) => listSubscribable(ctx, w.actor, w.requests.own),
    ],
    [
      'list who can be subscribed to a request (other)',
      (w) => listSubscribable(ctx, w.actor, w.requests.other),
    ],
    [
      'log time (own)',
      (w) =>
        logTime(ctx, w.actor, {
          request: w.requests.own,
          worker: '',
          day: '2026-11-30',
          hours: '1',
          minutes: '',
          description: 'Replaced the toner.',
          counts: true,
          shown: false,
        }),
    ],
    [
      'log time (other)',
      (w) =>
        logTime(ctx, w.actor, {
          request: w.requests.other,
          worker: '',
          day: '2026-11-30',
          hours: '1',
          minutes: '',
          description: 'Replaced the toner.',
          counts: true,
          shown: false,
        }),
    ],
    [
      'log time (internal)',
      (w) =>
        logTime(ctx, w.actor, {
          request: w.requests.internal,
          worker: '',
          day: '2026-11-30',
          hours: '1',
          minutes: '',
          description: 'Replaced the toner.',
          counts: true,
          shown: false,
        }),
    ],
    // For a colleague who works on requests.
    [
      'log time for a colleague (own)',
      (w) =>
        logTime(ctx, w.actor, {
          request: w.requests.own,
          worker: w.timeWorker,
          day: '2026-11-30',
          hours: '1',
          minutes: '',
          description: 'Replaced the toner.',
          counts: true,
          shown: false,
        }),
    ],
    // Correcting and removing logged time, the actor's own and a colleague's.
    [
      'change time (own)',
      (w) =>
        changeTime(ctx, w.actor, {
          request: w.requests.own,
          time: w.times.own,
          version: 1,
          ...CHANGED_TIME,
        }),
    ],
    [
      'change time (other)',
      (w) =>
        changeTime(ctx, w.actor, {
          request: w.requests.other,
          time: w.times.other,
          version: 1,
          ...CHANGED_TIME,
        }),
    ],
    [
      'change time (internal)',
      (w) =>
        changeTime(ctx, w.actor, {
          request: w.requests.internal,
          time: w.times.internal,
          version: 1,
          ...CHANGED_TIME,
        }),
    ],
    [
      'change a colleague’s time (own)',
      (w) =>
        changeTime(ctx, w.actor, {
          request: w.requests.own,
          time: w.times.colleagues,
          version: 1,
          ...CHANGED_TIME,
        }),
    ],
    [
      'remove time (own)',
      (w) =>
        removeTime(ctx, w.actor, { request: w.requests.own, time: w.times.removable, version: 1 }),
    ],
    [
      'remove a colleague’s time (own)',
      (w) =>
        removeTime(ctx, w.actor, {
          request: w.requests.own,
          time: w.times.colleaguesRemovable,
          version: 1,
        }),
    ],
    ['view time settings', (w) => getHoursSettings(ctx, w.actor)],
    ['view company hours (own)', (w) => getCompanyHours(ctx, w.actor, { company: w.own.id })],
    ['view company hours (other)', (w) => getCompanyHours(ctx, w.actor, { company: w.other.id })],
    ['list company time (own)', (w) => listCompanyTime(ctx, w.actor, { company: w.own.id })],
    ['list company time (other)', (w) => listCompanyTime(ctx, w.actor, { company: w.other.id })],
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `list company copies (${which})`,
        (w: World) => listCompanyCopies(ctx, w.actor, { company: w[which].id }),
      ],
      [
        `make a company copy (${which})`,
        (w: World) => startCompanyCopy(ctx, w.actor, { company: w[which].id }),
      ],
      [
        `make a staff copy (${which})`,
        (w: World) => startCompanyCopy(ctx, w.actor, { company: w[which].id, kind: 'staff' }),
      ],
      [
        `download a staff copy (${which})`,
        async (w: World) => {
          const copy = firstRow(
            await db
              .insert(companyCopy)
              .values({
                companyId: w[which].id,
                kind: 'staff',
                state: 'ready',
                finishedAt: new Date(),
                endsAt: new Date(Date.now() + 60_000),
              })
              .returning({ id: companyCopy.id }),
            'the copy',
          );
          return openCompanyCopy(ctx, w.actor, {
            company: w[which].id,
            copy: copy.id,
            part: '1',
          });
        },
      ],
      [
        `download a company copy (${which})`,
        async (w: World) => {
          const copy = firstRow(
            await db
              .insert(companyCopy)
              .values({
                companyId: w[which].id,
                state: 'ready',
                finishedAt: new Date(),
                endsAt: new Date(Date.now() + 60_000),
              })
              .returning({ id: companyCopy.id }),
            'the copy',
          );
          return openCompanyCopy(ctx, w.actor, {
            company: w[which].id,
            copy: copy.id,
            part: '1',
          });
        },
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ['view hours report', (w) => getHoursReport(ctx, w.actor)],
    ['export time', (w) => exportTime(ctx, w.actor)],
    ['export bundles', (w) => exportBundles(ctx, w.actor)],
    ['add bundle (own)', (w) => addBundle(ctx, w.actor, { ...NEW_BUNDLE, company: w.own.id })],
    ['add bundle (other)', (w) => addBundle(ctx, w.actor, { ...NEW_BUNDLE, company: w.other.id })],
    [
      'change bundle (own)',
      (w) =>
        changeBundle(ctx, w.actor, {
          ...NEW_BUNDLE,
          hours: '20',
          company: w.own.id,
          bundle: w.bundles.kept,
          version: 1,
        }),
    ],
    [
      'remove bundle (own)',
      (w) =>
        removeBundle(ctx, w.actor, { company: w.own.id, bundle: w.bundles.removable, version: 1 }),
    ],
    [
      'set time settings',
      (w) =>
        setHoursSettings(ctx, w.actor, {
          enabled: true,
          rounding: '15',
          lowHours: '2',
          lowMinutes: '',
          emails: HOURS_NOTICES_ON,
        }),
    ],
    ['view API setting', (w) => getApiEnabled(ctx, w.actor)],
    ['set API setting', (w) => setApiEnabled(ctx, w.actor, true)],
    ['list own API tokens', (w) => listOwnApiTokens(ctx, w.actor)],
    [
      'make an API token',
      // With MFA set up and just confirmed, as making a token needs (roles that require MFA are
      // refused without it, whatever their permissions).
      (w) =>
        createApiToken(
          ctx,
          {
            ...w.actor,
            signedInAt: new Date(),
            mfaEnabled: true,
            canConfirmSessions: true,
            sessionMfaVerified: true,
            mfaConfirmedUntil: new Date(Date.now() + 10 * 60 * 1000),
          },
          { name: 'Reporting script', scopes: ['read'], lifetimeDays: 30 },
        ),
    ],
    ['revoke own API token', (w) => revokeApiToken(ctx, w.actor, w.apiTokens.own)],
    ["list a user's API tokens", (w) => listUserApiTokens(ctx, w.actor, w.outsider)],
    ["revoke a user's API token", (w) => revokeApiToken(ctx, w.actor, w.apiTokens.others)],
    ['list apps', (w) => listApps(ctx, w.actor)],
    ['view app', (w) => getApp(ctx, w.actor, w.oauth.app)],
    ['add app', (w) => addApp(ctx, w.actor, { ...NEW_APP, kind: 'confidential' })],
    [
      'change app',
      (w) => editApp(ctx, w.actor, w.oauth.app, { ...NEW_APP, name: 'Adiutor Tests Sync 2' }),
    ],
    ['renew app secret', (w) => renewAppSecret(ctx, w.actor, w.oauth.app)],
    ['remove app', (w) => removeApp(ctx, w.actor, w.oauth.removable)],
    ...((['own', 'other'] as const).flatMap((which) => [
      [`list company apps (${which})`, (w: World) => listApps(ctx, w.actor, w[which].id)],
      [
        `view company app (${which})`,
        (w: World) => getApp(ctx, w.actor, w.companyApps[which].app, w[which].id),
      ],
      [
        `list who is connected to a company app (${which})`,
        (w: World) =>
          listAppConnections(ctx, w.actor, {
            company: w[which].id,
            app: w.companyApps[which].app,
          }),
      ],
      [
        `add company app (${which})`,
        (w: World) => addApp(ctx, w.actor, { ...NEW_APP, kind: 'confidential' }, w[which].id),
      ],
      [
        `change company app (${which})`,
        (w: World) => editApp(ctx, w.actor, w.companyApps[which].app, NEW_APP, w[which].id),
      ],
      [
        `renew company app secret (${which})`,
        (w: World) => renewAppSecret(ctx, w.actor, w.companyApps[which].app, w[which].id),
      ],
      [
        `disconnect someone from a company app (${which})`,
        (w: World) =>
          disconnectFromApp(ctx, w.actor, {
            company: w[which].id,
            app: w.companyApps[which].app,
            connection: w.companyApps[which].connection,
          }),
      ],
      [
        `remove company app (${which})`,
        (w: World) => removeApp(ctx, w.actor, w.companyApps[which].app, w[which].id),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ['list own apps', (w) => listOwnConnections(ctx, w.actor)],
    [
      'allow an app',
      // Confirmed with a second step a moment ago, as for making a token.
      (w) =>
        approveApp(
          ctx,
          {
            ...w.actor,
            signedInAt: new Date(),
            mfaEnabled: true,
            canConfirmSessions: true,
            sessionMfaVerified: true,
            mfaConfirmedUntil: new Date(Date.now() + 10 * 60 * 1000),
          },
          {
            responseType: 'code',
            clientId: w.oauth.app,
            redirectUri: 'https://adiutor.test/oauth/callback',
            scope: 'read',
            state: 'matrix',
            codeChallenge: 'a'.repeat(43),
            codeChallengeMethod: 'S256',
          },
          '90',
        ),
    ],
    ['disconnect own app', (w) => disconnect(ctx, w.actor, w.oauth.ownConnection)],
    ["list a user's apps", (w) => listUserConnections(ctx, w.actor, w.outsider)],
    ["disconnect a user's app", (w) => disconnect(ctx, w.actor, w.oauth.othersConnection)],
    ['list projects', (w) => listProjects(ctx, w.actor)],
    [
      'create project',
      (w) => createProject(ctx, w.actor, { name: 'Website', key: 'WEB', description: '' }),
    ],
    ['read project (own)', (w) => getProject(ctx, w.actor, w.projects.own)],
    ['read project (other)', (w) => getProject(ctx, w.actor, w.projects.other)],
    ['list tasks (own)', (w) => listTasks(ctx, w.actor, w.projects.own, { timeZone: 'UTC' })],
    ['list tasks (other)', (w) => listTasks(ctx, w.actor, w.projects.other, { timeZone: 'UTC' })],
    [
      'list task board (own)',
      (w) => listTaskBoard(ctx, w.actor, w.projects.own, { timeZone: 'UTC' }),
    ],
    [
      'list task board (other)',
      (w) => listTaskBoard(ctx, w.actor, w.projects.other, { timeZone: 'UTC' }),
    ],
    [
      'list task assignee choices (own)',
      (w) => listTaskAssigneeChoices(ctx, w.actor, w.projects.own),
    ],
    [
      'list task assignee choices (other)',
      (w) => listTaskAssigneeChoices(ctx, w.actor, w.projects.other),
    ],
    [
      'read project overview (own)',
      (w) => readProjectOverview(ctx, w.actor, w.projects.own, { timeZone: 'UTC' }),
    ],
    [
      'read project overview (other)',
      (w) => readProjectOverview(ctx, w.actor, w.projects.other, { timeZone: 'UTC' }),
    ],
    ['list own tasks', (w) => listMyTasks(ctx, w.actor, { timeZone: 'UTC' })],
    ['list the projects of own tasks', (w) => listMyTaskProjects(ctx, w.actor)],
    ['count own open tasks', (w) => countMyOpenTasks(ctx, w.actor)],
    ['read task (own)', (w) => getTask(ctx, w.actor, `${w.projects.own}-1`)],
    ['read task (other)', (w) => getTask(ctx, w.actor, `${w.projects.other}-1`)],
    [
      'rename project (own)',
      (w) => renameProject(ctx, w.actor, { project: w.projects.own, name: 'Renamed' }),
    ],
    [
      'rename project (other)',
      (w) => renameProject(ctx, w.actor, { project: w.projects.other, name: 'Renamed' }),
    ],
    [
      'describe project (own)',
      (w) => describeProject(ctx, w.actor, { project: w.projects.own, description: 'About' }),
    ],
    ['list project milestones (own)', (w) => listProjectMilestones(ctx, w.actor, w.projects.own)],
    [
      'list project milestones (other)',
      (w) => listProjectMilestones(ctx, w.actor, w.projects.other),
    ],
    [
      'add project milestone (own)',
      (w) => addProjectMilestone(ctx, w.actor, { project: w.projects.own, ...NEW_MILESTONE }),
    ],
    [
      'add project milestone (other)',
      (w) => addProjectMilestone(ctx, w.actor, { project: w.projects.other, ...NEW_MILESTONE }),
    ],
    [
      'change project milestone (own)',
      (w) =>
        changeProjectMilestone(ctx, w.actor, {
          project: w.projects.own,
          milestone: w.projects.milestones.own,
          ...NEW_MILESTONE,
        }),
    ],
    [
      'close project milestone (own)',
      (w) =>
        closeProjectMilestone(ctx, w.actor, {
          project: w.projects.own,
          milestone: w.projects.milestones.own,
        }),
    ],
    [
      'reopen project milestone (own)',
      (w) =>
        reopenProjectMilestone(ctx, w.actor, {
          project: w.projects.own,
          milestone: w.projects.milestones.own,
        }),
    ],
    [
      'close project milestone (other)',
      (w) =>
        closeProjectMilestone(ctx, w.actor, {
          project: w.projects.other,
          milestone: w.projects.milestones.other,
        }),
    ],
    ['list project labels (own)', (w) => listProjectLabels(ctx, w.actor, w.projects.own)],
    ['list project labels (other)', (w) => listProjectLabels(ctx, w.actor, w.projects.other)],
    [
      'add project label (own)',
      (w) => addProjectLabel(ctx, w.actor, { project: w.projects.own, name: 'Copy', tone: 'blue' }),
    ],
    [
      'add project label (other)',
      (w) =>
        addProjectLabel(ctx, w.actor, { project: w.projects.other, name: 'Copy', tone: 'blue' }),
    ],
    [
      'change project label (own)',
      (w) =>
        changeProjectLabel(ctx, w.actor, {
          project: w.projects.own,
          label: 'design',
          name: 'Visuals',
          tone: 'purple',
        }),
    ],
    [
      'archive project label (own)',
      (w) => archiveProjectLabel(ctx, w.actor, { project: w.projects.own, label: 'design' }),
    ],
    [
      'restore project label (own)',
      (w) => restoreProjectLabel(ctx, w.actor, { project: w.projects.own, label: 'design' }),
    ],
    [
      'archive project label (other)',
      (w) => archiveProjectLabel(ctx, w.actor, { project: w.projects.other, label: 'design' }),
    ],
    [
      'choose project lead (own)',
      (w) => setProjectLead(ctx, w.actor, { project: w.projects.own, lead: '' }),
    ],
    ['list project choices (own)', (w) => listProjectChoices(ctx, w.actor, w.projects.own)],
    ['list project lead choices (own)', (w) => listLeadChoices(ctx, w.actor, w.projects.own)],
    [
      'add project member (own)',
      (w) => addProjectMember(ctx, w.actor, { project: w.projects.own, user: w.timeWorker }),
    ],
    [
      'add project member (other)',
      (w) => addProjectMember(ctx, w.actor, { project: w.projects.other, user: w.timeWorker }),
    ],
    [
      'remove project member (own)',
      (w) => removeProjectMember(ctx, w.actor, { project: w.projects.own, user: w.timeWorker }),
    ],
    // Company B gets access to project A, then Work, then loses it again.
    [
      'give a company project access (own)',
      (w) =>
        giveCompanyAccess(ctx, w.actor, {
          project: w.projects.own,
          company: w.other.id,
          level: 'follow',
        }),
    ],
    [
      "change a company's project level (own)",
      (w) =>
        changeCompanyLevel(ctx, w.actor, {
          project: w.projects.own,
          company: w.other.id,
          level: 'work',
        }),
    ],
    [
      "remove a company's project access (own)",
      (w) => removeCompanyAccess(ctx, w.actor, { project: w.projects.own, company: w.other.id }),
    ],
    // Tasks (decision 0088), before the project is archived.
    [
      'create task (own)',
      (w) => createTask(ctx, w.actor, { ...NEW_TASK, project: w.projects.own }),
    ],
    [
      'create task (other)',
      (w) => createTask(ctx, w.actor, { ...NEW_TASK, project: w.projects.other }),
    ],
    [
      'list who can be mentioned in a new task (own)',
      (w) => listTaskMentionable(ctx, w.actor, { project: w.projects.own }),
    ],
    [
      'list who can be mentioned in a new task (other)',
      (w) => listTaskMentionable(ctx, w.actor, { project: w.projects.other }),
    ],
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `change task status (${which})`,
        (w: World) =>
          changeTaskStatus(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            from: 'todo',
            to: 'in_progress',
          }),
      ],
      [
        `change task details (${which})`,
        (w: World) =>
          updateTaskDetails(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            was: { title: 'Hero', priority: 'normal', due: '' },
            title: 'Hero image',
            priority: 'high',
            due: '2026-12-18',
          }),
      ],
      [
        `comment on task (${which})`,
        (w: World) =>
          commentOnTask(ctx, w.actor, { task: `${w.projects[which]}-1`, text: 'On it.' }),
      ],
      [
        `edit task description (${which})`,
        (w: World) =>
          editTaskDescription(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            text: 'The new one is in the shared folder.',
            edits: 0,
          }),
      ],
      [
        `list who can be mentioned in a task (${which})`,
        (w: World) => listTaskMentionable(ctx, w.actor, { task: `${w.projects[which]}-1` }),
      ],
      // The people on a task: changes that name nobody still check who may make them.
      [
        `list who a task can be assigned to (${which})`,
        (w: World) => listAssignable(ctx, w.actor, `${w.projects[which]}-1`),
      ],
      [
        `assign task (${which})`,
        (w: World) =>
          changeTaskAssignees(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            add: [],
            remove: [],
          }),
      ],
      [
        `subscribe to task (${which})`,
        (w: World) => subscribeToTask(ctx, w.actor, { task: `${w.projects[which]}-1` }),
      ],
      [
        `unsubscribe from task (${which})`,
        (w: World) => unsubscribeFromTask(ctx, w.actor, { task: `${w.projects[which]}-1` }),
      ],
      [
        `list who can be subscribed to a task (${which})`,
        (w: World) => listTaskSubscribable(ctx, w.actor, `${w.projects[which]}-1`),
      ],
      [
        `change task subscribers (${which})`,
        (w: World) =>
          changeTaskSubscribers(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            add: [],
            remove: [],
          }),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `delete a task (${which})`,
      (w: World) =>
        deleteTask(ctx, w.actor, { task: `${w.projects[which]}-3`, confirmNumber: '3' }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `delete an earlier version of a task’s text (${which})`,
      (w: World) =>
        deleteTaskTextVersion(ctx, w.actor, {
          task: `${w.projects[which]}-2`,
          version: w.projects.versions[which],
        }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    [
      'edit own task comment (own)',
      (w) =>
        editTaskComment(ctx, w.actor, {
          task: `${w.projects.own}-1`,
          comment: w.projects.ownComment,
          text: 'Looks great.',
          edits: 0,
        }),
    ],
    // Subtasks: the new-task form names task 1 as the parent, task 2 is put under it, a new one
    // created under it, then task 2 taken off.
    ...((['own', 'other'] as const).map((which) => [
      `name a new subtask's parent (${which})`,
      (w: World) => newSubtaskParent(w.actor, w.projects[which], `${w.projects[which]}-1`),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `add subtask (${which})`,
      (w: World) => addSubtask(ctx, w.actor, { task: `${w.projects[which]}-1`, subtask: '2' }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `create subtask (${which})`,
      (w: World) =>
        createTask(ctx, w.actor, {
          ...NEW_TASK,
          project: w.projects[which],
          parent: `${w.projects[which]}-1`,
        }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `remove subtask (${which})`,
      (w: World) =>
        removeSubtask(ctx, w.actor, {
          task: `${w.projects[which]}-1`,
          subtask: `${w.projects[which]}-2`,
        }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    // Links: task 1 blocks task 2, then the link is removed.
    ...((['own', 'other'] as const).map((which) => [
      `link tasks (${which})`,
      (w: World) =>
        linkTask(ctx, w.actor, { task: `${w.projects[which]}-1`, other: '2', kind: 'blocks' }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ...((['own', 'other'] as const).map((which) => [
      `unlink tasks (${which})`,
      (w: World) =>
        unlinkTask(ctx, w.actor, {
          task: `${w.projects[which]}-1`,
          other: `${w.projects[which]}-2`,
        }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    // Milestones and labels: task 1 put in its project's milestone, and labelled `design`.
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `put task in a milestone (${which})`,
        (w: World) =>
          setTaskMilestone(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            milestone: w.projects.milestones[which],
            from: '',
          }),
      ],
      [
        `change task labels (${which})`,
        (w: World) =>
          changeTaskLabels(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            add: ['design'],
            remove: [],
          }),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    // Requests and tasks (decision 0090): the company's request and task 1, linked and unlinked
    // from either page, read from either page, and a new task made from the request.
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `link a request to a task (${which})`,
        (w: World) =>
          linkRequestToTask(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            request: w.requests.own,
          }),
      ],
      [
        `link a task to a request (${which})`,
        (w: World) =>
          linkTaskToRequest(ctx, w.actor, {
            request: w.requests[which],
            task: `${w.projects.own}-1`,
          }),
      ],
      [
        `unlink a request and a task (${which})`,
        (w: World) =>
          unlinkRequestAndTask(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            request: w.requests.own,
          }),
      ],
      [
        `read a task's requests (${which})`,
        (w: World) => requestsOfTask(ctx, w.actor, `${w.projects[which]}-1`),
      ],
      [
        `read a request's tasks (${which})`,
        (w: World) => tasksOfRequestPage(ctx, w.actor, w.requests[which]),
      ],
      [
        `create task from request (${which})`,
        (w: World) =>
          createTaskFromRequest(
            ctx,
            w.actor,
            { ...NEW_TASK, project: w.projects[which] },
            w.requests.own,
          ),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    // Checklists: each change to the first task's item, removing it last.
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `add checklist item (${which})`,
        (w: World) =>
          addChecklistItem(ctx, w.actor, { task: `${w.projects[which]}-1`, text: 'Check it' }),
      ],
      [
        `tick checklist item (${which})`,
        (w: World) =>
          tickChecklistItem(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            item: w.projects.items[which],
            checked: 'yes',
          }),
      ],
      [
        `edit checklist item (${which})`,
        (w: World) =>
          editChecklistItem(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            item: w.projects.items[which],
            was: 'Pick the photos',
            text: 'Pick three photos',
          }),
      ],
      [
        `move checklist item (${which})`,
        (w: World) =>
          moveChecklistItem(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            item: w.projects.items[which],
            direction: 'down',
          }),
      ],
      [
        `remove checklist item (${which})`,
        (w: World) =>
          removeChecklistItem(ctx, w.actor, {
            task: `${w.projects[which]}-1`,
            item: w.projects.items[which],
          }),
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    // Time on tasks (decision 0093): logging, then each change to the acting user's entry and the
    // outsider's on the first task, removing them last. A change keeps the values, so the entry
    // stays at its first version for the removal.
    ...((['own', 'other'] as const).flatMap((which) => {
      const worked = { day: '2026-12-10', hours: '1', minutes: '30', description: 'Picked photos' };
      /**
       * Corrects an entry of time on the first task, keeping its values.
       *
       * @param w - The world.
       * @param time - The entry.
       * @returns What the change did.
       */
      const changeOf = (w: World, time: string) =>
        changeTaskTime(ctx, w.actor, {
          task: `${w.projects[which]}-1`,
          time,
          version: 1,
          ...worked,
        });
      /**
       * Removes an entry of time from the first task, at its first version.
       *
       * @param w - The world.
       * @param time - The entry.
       * @returns What the removal did.
       */
      const removalOf = (w: World, time: string) =>
        removeTaskTime(ctx, w.actor, { task: `${w.projects[which]}-1`, time, version: 1 });
      return [
        [
          `log task time (${which})`,
          (w: World) =>
            logTaskTime(ctx, w.actor, { task: `${w.projects[which]}-1`, worker: '', ...worked }),
        ],
        [
          `log task time for someone else (${which})`,
          (w: World) =>
            logTaskTime(ctx, w.actor, {
              task: `${w.projects[which]}-1`,
              worker: w.projects.workerKey,
              ...worked,
            }),
        ],
        [`change task time (${which})`, (w: World) => changeOf(w, w.projects.times[which].mine)],
        [
          `change someone else's task time (${which})`,
          (w: World) => changeOf(w, w.projects.times[which].others),
        ],
        [`remove task time (${which})`, (w: World) => removalOf(w, w.projects.times[which].mine)],
        [
          `remove someone else's task time (${which})`,
          (w: World) => removalOf(w, w.projects.times[which].others),
        ],
      ];
    }) satisfies [string, (w: World) => Promise<unknown>][]),
    [
      'remove a file from a task (own)',
      (w) =>
        removeTaskAttachment(ctx, w.actor, {
          task: `${w.projects.own}-1`,
          attachment: w.projects.files.removable,
        }),
    ],
    [
      'remove a file from own task comment (own)',
      (w) =>
        removeTaskAttachment(ctx, w.actor, {
          task: `${w.projects.own}-1`,
          attachment: w.projects.files.onOwnComment,
        }),
    ],
    [
      'remove a file from a task (other)',
      (w) =>
        removeTaskAttachment(ctx, w.actor, {
          task: `${w.projects.other}-1`,
          attachment: w.projects.files.other,
        }),
    ],
    ['archive project (own)', (w) => archiveProject(ctx, w.actor, { project: w.projects.own })],
    // Planned once it's archived, and cancelled again before it's restored.
    [
      'plan to delete project (own)',
      (w) =>
        planProjectDeletion(ctx, w.actor, {
          project: w.projects.own,
          confirmKey: w.projects.own,
        }),
    ],
    [
      'plan to delete project (other)',
      async (w) => {
        await db
          .update(project)
          .set({ archivedAt: new Date() })
          .where(eq(project.key, w.projects.other));
        return planProjectDeletion(ctx, w.actor, {
          project: w.projects.other,
          confirmKey: w.projects.other,
        });
      },
    ],
    ...((['own', 'other'] as const).map((which) => [
      `cancel deleting project (${which})`,
      (w: World) => cancelProjectDeletion(ctx, w.actor, { project: w.projects[which] }),
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    ['restore project (own)', (w) => restoreProject(ctx, w.actor, { project: w.projects.own })],
    ['view projects setting', (w) => getProjectsEnabled(ctx, w.actor)],
    ['change projects setting', (w) => setProjectsEnabled(ctx, w.actor, true)],
    // A company's deletion (decision 0104) is planned once it's deactivated, and cancelled again,
    // after which it's active again, for the rest of the world.
    ...((['own', 'other'] as const).flatMap((which) => [
      [
        `count accounts only at company (${which})`,
        (w: World) => countAccountsOnlyAt(ctx, w.actor, w[which].id),
      ],
      [
        `plan to delete company (${which})`,
        async (w: World) => {
          // Its name as it is now: an earlier operation renames it.
          const [deactivated] = await db
            .update(companyTable)
            .set({ deactivatedAt: new Date() })
            .where(eq(companyTable.id, w[which].id))
            .returning({ name: companyTable.name });
          return planCompanyDeletion(ctx, w.actor, {
            company: w[which].id,
            confirmName: deactivated?.name ?? '',
            deleteAccounts: false,
          });
        },
      ],
      [
        `cancel deleting company (${which})`,
        async (w: World) => {
          try {
            return await cancelCompanyDeletion(ctx, w.actor, { company: w[which].id });
          } finally {
            await db.delete(plannedDeletion).where(eq(plannedDeletion.companyId, w[which].id));
            await db
              .update(companyTable)
              .set({ deactivatedAt: null })
              .where(eq(companyTable.id, w[which].id));
          }
        },
      ],
    ]) satisfies [string, (w: World) => Promise<unknown>][]),
    [
      'deactivate own account',
      async (w) => {
        await addPassword(db, w.actor.id, OWN_PASSWORD);
        await deactivateOwnAccount(ctx, w.actor, OWN_PASSWORD);
      },
    ],
  ];
}

/** The operations by name. */
const OPERATIONS = new Map(listOperations());

/**
 * The operations that only read: while a staff member is signed in as the
 * acting user, they still work, with the user's own rights. Every other
 * operation changes something and is refused then (`signed_in_as`), except
 * the user's own work ({@link OWN_WORK}), so a new operation that changes
 * something is refused unless it's listed here.
 */
const READS: ReadonlySet<string> = new Set([
  'see whether a setup step is set',
  'view the server check',
  'view time settings',
  'view API setting',
  'list own API tokens',
  "list a user's API tokens",
  'list apps',
  'view app',
  'list company apps (own)',
  'list company apps (other)',
  'view company app (own)',
  'view company app (other)',
  'list who is connected to a company app (own)',
  'list who is connected to a company app (other)',
  'list own apps',
  "list a user's apps",
  'view company hours (own)',
  'view company hours (other)',
  'list company copies (own)',
  'list company copies (other)',
  'count accounts only at company (own)',
  'count accounts only at company (other)',
  'list company time (own)',
  'list company time (other)',
  'view hours report',
  'export time',
  'export bundles',
  'list SLAs',
  'view business hours',
  'view company SLA (own)',
  'view company SLA (other)',
  "list companies' SLAs",
  'view SLA report (own)',
  'view SLA report (other)',
  'view SLA report (every company)',
  'view requests report',
  'list closed days',
  'list members (own)',
  'list members (other)',
  'list invitations (own)',
  'list invitations (other)',
  'list invite links (own)',
  'list invite links (other)',
  'list companies',
  'see whether Companies shows',
  'see whether Reports shows',
  'see whether Requests shows',
  'list staff invitations',
  'list staff',
  'view staff settings',
  'view attachment settings',
  "download a description's file (own)",
  "download a description's file (other)",
  "download an internal note's file (own)",
  "download a task's file (own)",
  "download a task's file (other)",
  'view brand colours',
  'view the logo and icon settings',
  'view the light or dark mode',
  'view email settings',
  'view incoming mail settings',
  'view sign-in providers',
  'list request types',
  'list tags',
  'list request fields',
  'list users',
  'view user',
  "list a user's companies",
  "list a user's devices",
  'check signing in as a user',
  'list addable companies',
  'view audit log',
  'list the audit log',
  'look up an error reference',
  'list recent errors',
  'view jobs',
  'list job runs',
  'list failed queued jobs',
  'list requests',
  'list requests (own)',
  'list requests (other)',
  'list requests (internal)',
  'show requests as a board',
  'show requests as a board (own)',
  'show requests as a board (other)',
  'show requests as a board (internal)',
  'list companies to raise a request for',
  'list who a request can be raised for (own)',
  'list who a request can be raised for (other)',
  'look up a request (own)',
  'look up a request (other)',
  'view request (own)',
  'view request (other)',
  'look up a request (internal)',
  'view request (internal)',
  'list who can be mentioned in a request (internal)',
  'list who can be mentioned in a new request (internal)',
  'list who can be subscribed to a request (internal)',
  'list staff to assign',
  'list who can be mentioned in a request (own)',
  'list who can be mentioned in a request (other)',
  'list who can be mentioned in a new request (own)',
  'list who can be mentioned in a new request (other)',
  'count own assigned requests',
  'count overdue requests',
  'count open requests',
  'list who can be subscribed to a request (own)',
  'list who can be subscribed to a request (other)',
  'list projects',
  'read project (own)',
  'read project (other)',
  'list project milestones (own)',
  'list project milestones (other)',
  'list project labels (own)',
  'list project labels (other)',
  'list tasks (own)',
  'list tasks (other)',
  'list task board (own)',
  'list task board (other)',
  'list task assignee choices (own)',
  'list task assignee choices (other)',
  'read project overview (own)',
  'read project overview (other)',
  'list own tasks',
  'list the projects of own tasks',
  'count own open tasks',
  'read task (own)',
  'read task (other)',
  "read a task's requests (own)",
  "read a task's requests (other)",
  "read a request's tasks (own)",
  "read a request's tasks (other)",
  "name a new subtask's parent (own)",
  "name a new subtask's parent (other)",
  'list project choices (own)',
  'list project lead choices (own)',
  'list who a task can be assigned to (own)',
  'list who a task can be assigned to (other)',
  'list who can be subscribed to a task (own)',
  'list who can be subscribed to a task (other)',
  'list who can be mentioned in a new task (own)',
  'list who can be mentioned in a new task (other)',
  'list who can be mentioned in a task (own)',
  'list who can be mentioned in a task (other)',
  'view projects setting',
]);

/**
 * What a user may still change while a staff member is signed in as them:
 * their own work, which then gets what it gets for the user. Their request
 * work records the staff member (decision 0028); managing request types is
 * staff settings, and refused.
 */
const OWN_WORK: ReadonlySet<string> = new Set([
  'dismiss own MFA recommendation',
  'remove an attachment',
  'upload a file to attach',
  'give an uploaded video its frame',
  'raise request (own)',
  'raise request (other)',
  'raise request for someone (own)',
  'raise request for someone (other)',
  'reply to request (own)',
  'reply to request (other)',
  'reply and wait for the company (own)',
  'mark request done (own)',
  'cancel request (own)',
  'reopen request (own)',
  'send a reply as the solution (own)',
  'answer a solution (own)',
  'rate a request (own)',
  'rate a request (other)',
  'set request status (own)',
  'set request status (other)',
  'edit request details (own)',
  'edit request details (other)',
  'assign request (own)',
  'assign request (other)',
  'change request tags (own)',
  'change request tags (other)',
  'change request fields (own)',
  'change request fields (other)',
  'link requests (own)',
  'link requests (other)',
  'unlink requests (own)',
  'unlink requests (other)',
  'merge a duplicate (own)',
  'merge a duplicate (other)',
  'edit request description (own)',
  'edit request description (other)',
  'edit a reply that is not your own (own)',
  'add internal note (own)',
  'add internal note (other)',
  // Subscriptions too; one changed this way goes to the audit log (decision 0025).
  'subscribe to request (own)',
  'subscribe to request (other)',
  'unsubscribe from request (own)',
  'unsubscribe from request (other)',
  'change request subscribers (own)',
  'change request subscribers (other)',
  // And on internal requests, which only a staff role's own rights reach (decision 0048).
  'raise request (internal)',
  'raise request for someone (internal)',
  'reply to request (internal)',
  'send a reply as the solution (internal)',
  'answer a solution (internal)',
  'rate a request (internal)',
  'set request status (internal)',
  'edit request details (internal)',
  'assign request (internal)',
  'change request tags (internal)',
  'change request fields (internal)',
  'link requests (internal)',
  'merge a duplicate (internal)',
  'edit request description (internal)',
  'add internal note (internal)',
  'subscribe to request (internal)',
  'unsubscribe from request (internal)',
  'change request subscribers (internal)',
  // Logging time is request work too (decision 0066).
  'log time (own)',
  'log time (other)',
  'log time (internal)',
  'log time for a colleague (own)',
  'change time (own)',
  'change time (other)',
  'change time (internal)',
  'change a colleague’s time (own)',
  'remove time (own)',
  'remove a colleague’s time (own)',
]);

/** What happens when a role tries an operation. */
type Outcome = 'allowed' | 'forbidden' | 'not_found';

/** A refusal that an operation's row doesn't expect, by its code: it fails the matrix. */
type Unexpected = `refused: ${ServiceErrorCode}`;

/**
 * The refusals that still count as allowed, per operation: what its service
 * answers, in the world the matrix builds, once the permission checks have
 * let the actor through. An operation without a row here must succeed when
 * it's allowed, so invalid input, a missing confirmation or a limit fails the
 * matrix instead of passing for "allowed".
 */
const ALSO_ALLOWED: Readonly<Record<string, readonly ServiceErrorCode[]>> = {
  // The company may close a request, but can't cancel one that's done already, as the operation
  // before left it: the status rules answer that the status changed, after the permission passed.
  'cancel request (own)': ['conflict'],
  // The company may answer a solution, but here the request doesn't wait for one: the answer
  // finds it changed, after the permission passed.
  'answer a solution (own)': ['conflict'],
};

/** The letters used in `EXPECTED`. */
const OUTCOME_LETTERS: Record<string, Outcome> = {
  A: 'allowed',
  F: 'forbidden',
  N: 'not_found',
};

/**
 * What each operation does for each role: one letter per role, in the order
 * of `ROLES` (watcher, client, company admin, support, finance, manager,
 * platform admin).
 *
 * - `A` allowed: the permission checks let it through.
 * - `F` forbidden: the role can see the target (members see their own
 *   company, staff see every company and the staff) but may not do this.
 * - `N` not found: the role can't see the target, so a company's members get
 *   this for another company and learn nothing about it.
 *
 * The staff and user operations check the permission before they look up the
 * target, so company users get `F` for them even though they can't see the
 * target: the answer doesn't depend on whether it exists.
 */
const EXPECTED: Record<string, string> = {
  'list members (own)': 'FFAAAAA',
  'list members (other)': 'NNNAAAA',
  'list invitations (own)': 'FFAAAAA',
  'list invitations (other)': 'NNNAAAA',
  // Invite links are shown to whoever sees the members (`members:view`).
  'list invite links (own)': 'FFAAAAA',
  'list invite links (other)': 'NNNAAAA',
  'invite (own)': 'FFAFFAA',
  'invite (other)': 'NNNFFAA',
  // Refused once, before the first address, as for one address: no failure line per address.
  'bulk invite (own)': 'FFAFFAA',
  'bulk invite (other)': 'NNNFFAA',
  'resend invitation (own)': 'FFAFFAA',
  'resend invitation (other)': 'NNNFFAA',
  'revoke invitation (own)': 'FFAFFAA',
  'revoke invitation (other)': 'NNNFFAA',
  'create invite link (own)': 'FFAFFAA',
  'create invite link (other)': 'NNNFFAA',
  'revoke invite link (own)': 'FFAFFAA',
  'revoke invite link (other)': 'NNNFFAA',
  // Finance and Support can't use invite links; everyone else can (a link is for whoever has it).
  'join with invite link (other)': 'AAAFFAA',
  // Nor accept the invitation a link sent them: the same way in, through their inbox.
  'accept invitation a link sent (other)': 'AAAFFAA',
  'change role (own)': 'FFAFFAA',
  'change role (other)': 'NNNFFAA',
  'remove member (own)': 'FFAFFAA',
  'remove member (other)': 'NNNFFAA',
  // Nobody raises their own role, not even staff who manage members ('admin' is no raise for an Admin).
  'raise own role (own)': 'FFAFFFF',
  // Only staff add someone directly, and that's checked before the company is looked up, so a
  // company's users get the same refusal for another company as for their own.
  'add existing user (own)': 'FFFFFAA',
  'add existing user (other)': 'FFFFFAA',
  // A company's name and whether it's active are the staff's (`company:update` and
  // `company:deactivate`: staff Admins and Managers), never its own Admin's.
  'rename company (own)': 'FFFFFAA',
  'rename company (other)': 'NNNFFAA',
  'deactivate company (own)': 'FFFFFAA',
  'reactivate company (own)': 'FFFFFAA',
  'deactivate company (other)': 'NNNFFAA',
  'reactivate company (other)': 'NNNFFAA',
  'list companies': 'FFFAAAA',
  // Each only answers for the actor themself, and refuses no one.
  'see whether Companies shows': 'AAAAAAA',
  'see whether Reports shows': 'AAAAAAA',
  'see whether Requests shows': 'AAAAAAA',
  'add company': 'FFFFFAA',
  'invite staff': 'FFFFFFA',
  'create staff invite link': 'FFFFFFA',
  'list staff invitations': 'FFFFFFA',
  'list staff': 'FFFFFFA',
  'view staff settings': 'FFFFFFA',
  'view brand colours': 'FFFFFFA',
  'view the logo and icon settings': 'FFFFFFA',
  'view the light or dark mode': 'FFFFFFA',
  // Everyone chooses their own language, time zone and picture, and nobody else's.
  'choose own language': 'AAAAAAA',
  'save own first time zone': 'AAAAAAA',
  'choose own time zone': 'AAAAAAA',
  'choose own time format': 'AAAAAAA',
  'choose own picture': 'AAAAAAA',
  // Everyone chooses whether they get emails about requests, for themselves only.
  'turn off own emails about requests': 'AAAAAAA',
  'turn off own emails about tasks': 'AAAAAAA',
  // Only the staff who work on requests choose emails about new requests, for themselves only.
  'turn on own emails about new requests': 'FFFAFAA',
  // The staff who keep reserved hours, and the Admins of a company with a bundle (company A has
  // two), choose emails about reserved hours, for themselves only.
  'turn off own emails about reserved hours': 'FFAFAAA',
  // Everyone chooses how they read a request's activity, for themselves only.
  'choose how own request activity reads': 'AAAAAAA',
  // Everyone dismisses their own MFA recommendation, and nobody else's.
  'dismiss own MFA recommendation': 'AAAAAAA',
  // Everyone's own account, whatever their role.
  'turn off sign-ins by staff': 'AAAAAAA',
  // Sessions and provider accounts are looked up among the user's own: someone else's don't exist.
  "sign out another user's device": 'NNNNNNN',
  "confirm another user's provider account": 'NNNNNNN',
  'save the setup basics': 'FFFFFFA',
  'dismiss the setup notice': 'FFFFFFA',
  'leave a setup step': 'FFFFFFA',
  'see whether a setup step is set': 'FFFFFFA',
  'view the server check': 'FFFFFFA',
  'send a test email': 'FFFFFFA',
  'finish the setup': 'FFFFFFA',
  'rename staff': 'FFFFFFA',
  'set languages': 'FFFFFFA',
  'set default time zone': 'FFFFFFA',
  'set default time format': 'FFFFFFA',
  'set brand colours': 'FFFFFFA',
  'upload the logo': 'FFFFFFA',
  'remove the logo': 'FFFFFFA',
  'keep every page in dark mode': 'FFFFFFA',
  'set request prefix': 'FFFFFFA',
  'choose the type of requests raised by email': 'FFFFFFA',
  // Where files are kept, and how large they may be: staff Admins only, like the other settings.
  'view attachment settings': 'FFFFFFA',
  'choose where attachments are kept': 'FFFFFFA',
  'choose the largest attachment': 'FFFFFFA',
  'set up where attachments are kept': 'FFFFFFA',
  'turn attaching files off': 'FFFFFFA',
  // A file to attach, for whoever writes requests somewhere: not a Watcher, and not Finance.
  // Whoever writes requests somewhere, or comments on a project's tasks: Finance on project A.
  'upload a file to attach': 'FAAAAAA',
  // A video's frame, for its preview: only ever for the uploader's own upload, whoever they are.
  'give an uploaded video its frame': 'AAAAAAA',
  // A file on a request, removed by the staff who work on requests only.
  'remove an attachment': 'FFFAFAA',
  // A file is read by whoever reads its text: a description's by everyone who sees the request,
  // a note's by the staff.
  "download a description's file (own)": 'AAAAAAA',
  "download a description's file (other)": 'NNNAAAA',
  "download an internal note's file (own)": 'NNNAAAA',
  // Whoever reads a task's project reads its files (decision 0089).
  "download a task's file (own)": 'AAAAAAA',
  "download a task's file (other)": 'NNNNNAA',
  // Where every email goes, and who sends it: staff Admins only, like the other settings.
  'view email settings': 'FFFFFFA',
  'choose the mail server': 'FFFFFFA',
  'view incoming mail settings': 'FFFFFFA',
  'choose the mailbox for replies': 'FFFFFFA',
  'turn off replies by email': 'FFFFFFA',
  'view sign-in providers': 'FFFFFFA',
  'set up a sign-in provider': 'FFFFFFA',
  'turn off a sign-in provider': 'FFFFFFA',
  // Everyone who reads requests sees the types; only staff Admins change them.
  'list request types': 'AAAAAAA',
  'add request type': 'FFFFFFA',
  'edit request type': 'FFFFFFA',
  'move request type': 'FFFFFFA',
  'archive request type': 'FFFFFFA',
  'restore request type': 'FFFFFFA',
  // Tags are the staff's (decision 0073): every staff role reads them, and managing them is staff
  // settings, like the request types.
  'list tags': 'FFFAAAA',
  'add tag': 'FFFFFFA',
  'edit tag': 'FFFFFFA',
  'archive tag': 'FFFFFFA',
  'restore tag': 'FFFFFFA',
  // Everyone who reads requests lists the fields; a company never gets the staff's (decision 0078).
  'list request fields': 'AAAAAAA',
  'add request field': 'FFFFFFA',
  'edit request field': 'FFFFFFA',
  'move request field': 'FFFFFFA',
  'archive request field': 'FFFFFFA',
  'restore request field': 'FFFFFFA',
  // Saved replies (decision 0074) are for the staff who work on requests, and refused to
  // everyone else before any request is looked up; only staff Admins keep the shared ones.
  'list saved replies for a request': 'FFFAFAA',
  'list own saved replies': 'FFFAFAA',
  'add own saved reply': 'FFFAFAA',
  'edit own saved reply': 'FFFAFAA',
  'remove own saved reply': 'FFFAFAA',
  'list shared replies': 'FFFFFFA',
  'add shared reply': 'FFFFFFA',
  'edit shared reply': 'FFFFFFA',
  'remove shared reply': 'FFFFFFA',
  // SLAs, the business hours and the closed days are staff settings, like the request types.
  'list SLAs': 'FFFFFFA',
  'add SLA': 'FFFFFFA',
  'edit SLA': 'FFFFFFA',
  'archive SLA': 'FFFFFFA',
  'restore SLA': 'FFFFFFA',
  'view business hours': 'FFFFFFA',
  'set business hours': 'FFFFFFA',
  'list closed days': 'FFFFFFA',
  'add closed day': 'FFFFFFA',
  'remove closed day': 'FFFFFFA',
  // A company's SLA is read by everyone who reads its requests (company A has one), and given by
  // the staff who edit companies.
  'view company SLA (own)': 'AAAAAAA',
  'view company SLA (other)': 'NNNAAAA',
  // Every company's SLA, for the staff's companies table: whoever lists every company.
  "list companies' SLAs": 'FFFAAAA',
  // Whoever reads the company's SLA tab; every company's for every staff role (`reports:view`).
  'view SLA report (own)': 'AAAAAAA',
  'view SLA report (other)': 'NNNAAAA',
  'view SLA report (every company)': 'FFFAAAA',
  // Counts internal requests too: for every staff role (`reports:view`), never a company.
  'view requests report': 'FFFAAAA',
  'set company SLA (own)': 'FFFFFAA',
  'set company SLA (other)': 'NNNFFAA',
  // Webhooks send request texts out of Adiutor: only staff Admins, who manage the types, set them up.
  'list webhooks': 'FFFFFFA',
  'list webhook events': 'FFFFFFA',
  'view webhook': 'FFFFFFA',
  'add webhook': 'FFFFFFA',
  'change webhook': 'FFFFFFA',
  'renew webhook secret': 'FFFFFFA',
  'list webhook deliveries': 'FFFFFFA',
  'send a webhook test': 'FFFFFFA',
  'send a webhook delivery again': 'FFFFFFA',
  'turn webhook off': 'FFFFFFA',
  'turn webhook on': 'FFFFFFA',
  'remove webhook': 'FFFFFFA',
  'change staff role': 'FFFFFFA',
  'remove from staff': 'FFFFFFA',
  'list users': 'FFFAAAA',
  'view user': 'FFFAAAA',
  // The user page's Companies tab, for the staff who see users.
  "list a user's companies": 'FFFAAAA',
  // The user page's devices (IP addresses and browsers): staff Admins only.
  "list a user's devices": 'FFFFFFA',
  'check signing in as a user': 'FFFAAAA',
  // The user page's "Add to company" list: staff who see companies.
  'list addable companies': 'FFFAAAA',
  'register user': 'FFFFFAA',
  'reset MFA': 'FFFFFFA',
  'sign out everywhere': 'FFFFFFA',
  'deactivate user': 'FFFFFFA',
  'reactivate user': 'FFFFFFA',
  'delete user': 'FFFFFFA',
  'view audit log': 'FFFFFAA',
  'list the audit log': 'FFFFFAA',
  'look up an error reference': 'FFFFFFA',
  'list recent errors': 'FFFFFFA',
  'view jobs': 'FFFFFAA',
  'list job runs': 'FFFFFAA',
  'list failed queued jobs': 'FFFFFAA',
  'pause a job': 'FFFFFFA',
  'resume a job': 'FFFFFFA',
  'run a job now': 'FFFFFFA',
  'retry a failed queued job': 'FFFFFFA',
  'discard a failed queued job': 'FFFFFFA',
  // A user in no company, so Support may too (never a company Admin, see `mayImpersonate`).
  'sign in as a user': 'FFFAFAA',
  // Everyone lists the requests they may see: their companies', or every company's for the staff.
  'list requests': 'AAAAAAA',
  'list requests (own)': 'AAAAAAA',
  'list requests (other)': 'NNNAAAA',
  // The same requests as the list, in a lane per status.
  'show requests as a board': 'AAAAAAA',
  'show requests as a board (own)': 'AAAAAAA',
  'show requests as a board (other)': 'NNNAAAA',
  'list companies to raise a request for': 'AAAAAAA',
  'look up a request (own)': 'AAAAAAA',
  'look up a request (other)': 'NNNAAAA',
  'view request (own)': 'AAAAAAA',
  'view request (other)': 'NNNAAAA',
  // Watchers follow requests and Finance reads them: neither raises one.
  'raise request (own)': 'FAAAFAA',
  'raise request (other)': 'NNNAFAA',
  // Only the staff who work on requests raise one for someone at the company, and list who.
  'list who a request can be raised for (own)': 'FFFAFAA',
  'list who a request can be raised for (other)': 'NNNAFAA',
  'raise request for someone (own)': 'FFFAFAA',
  'raise request for someone (other)': 'NNNAFAA',
  'reply to request (own)': 'FAAAFAA',
  'reply to request (other)': 'NNNAFAA',
  // Only the staff who work on requests set a request to waiting.
  'reply and wait for the company (own)': 'FFFAFAA',
  // Either side closes a request and reopens it.
  'mark request done (own)': 'FAAAFAA',
  'cancel request (own)': 'FAAAFAA',
  'reopen request (own)': 'FAAAFAA',
  // The staff who work on requests send a solution; the company's Admins and Clients answer it.
  'send a reply as the solution (own)': 'FFFAFAA',
  'answer a solution (own)': 'FAAFFFF',
  // The company's Admins and Clients rate a done request; the staff never do (decision 0079).
  'rate a request (own)': 'FAAFFFF',
  'rate a request (other)': 'NNNFFFF',
  // Every other status, and a request's details, are the staff's.
  'set request status (own)': 'FFFAFAA',
  'set request status (other)': 'NNNAFAA',
  'edit request details (own)': 'FFFAFAA',
  'edit request details (other)': 'NNNAFAA',
  // The staff who work on requests assign them; Finance reads who's assigned, like the company.
  'assign request (own)': 'FFFAFAA',
  'assign request (other)': 'NNNAFAA',
  'change request tags (own)': 'FFFAFAA',
  'change request tags (other)': 'NNNAFAA',
  'change request fields (own)': 'FAAAFAA',
  'change request fields (other)': 'NNNAFAA',
  // Links are the staff's (decision 0077), like tags.
  'link requests (own)': 'FFFAFAA',
  'link requests (other)': 'NNNAFAA',
  'merge a duplicate (own)': 'FFFAFAA',
  'merge a duplicate (other)': 'NNNAFAA',
  'unlink requests (own)': 'FFFAFAA',
  'unlink requests (other)': 'NNNAFAA',
  // Deleting for good is for staff Admins (decision 0099), at the companies and internally.
  'delete an earlier version of a request’s text (own)': 'FFFFFFA',
  'delete an earlier version of a request’s text (other)': 'NNNFFFA',
  'delete an earlier version of a request’s text (internal)': 'NNNFFFA',
  'delete a request (own)': 'FFFFFFA',
  'delete a request (other)': 'NNNFFFA',
  'delete a request (internal)': 'NNNFFFA',
  // The staff's controls and filters name who can be assigned; only the staff get the list.
  'list staff to assign': 'FFFAAAA',
  // A request's description is edited by whoever takes part, and by the staff who work on requests.
  'edit request description (own)': 'FAAAFAA',
  'edit request description (other)': 'NNNAFAA',
  // Past the permission, a reply is only ever its author's to edit.
  'edit a reply that is not your own (own)': 'FNNNFNN',
  // Internal notes are written by the staff who work on requests; Finance reads them.
  'add internal note (own)': 'FFFAFAA',
  'add internal note (other)': 'NNNAFAA',
  // The list at "@" is for whoever may write there: not a Watcher, and not Finance.
  'list who can be mentioned in a request (own)': 'FAAAFAA',
  'list who can be mentioned in a request (other)': 'NNNAFAA',
  'list who can be mentioned in a new request (own)': 'FAAAFAA',
  'list who can be mentioned in a new request (other)': 'NNNAFAA',
  // Everyone counts what's assigned to them (the dashboard): nothing, for whoever can't be.
  'count own assigned requests': 'AAAAAAA',
  // Everyone may ask; anyone but the staff gets 0.
  'count overdue requests': 'AAAAAAA',
  'count open requests': 'AAAAAAA',
  // Everyone who reads a request follows it if they like, also who can't reply to it.
  'subscribe to request (own)': 'AAAAAAA',
  'subscribe to request (other)': 'NNNAAAA',
  'unsubscribe from request (own)': 'AAAAAAA',
  'unsubscribe from request (other)': 'NNNAAAA',
  // Other people's subscriptions are for the staff who work on requests, and for a company's
  // Admins among their colleagues; so is the list of who can be subscribed.
  'change request subscribers (own)': 'FFAAFAA',
  'change request subscribers (other)': 'NNNAFAA',
  'list who can be subscribed to a request (own)': 'FFAAFAA',
  'list who can be subscribed to a request (other)': 'NNNAFAA',
  // Internal requests (decision 0048) are the staff's, by their staff role alone: nobody at a
  // company finds one, as with a company they aren't in; Finance reads them and works on none.
  'list requests (internal)': 'NNNAAAA',
  'show requests as a board (internal)': 'NNNAAAA',
  'look up a request (internal)': 'NNNAAAA',
  'view request (internal)': 'NNNAAAA',
  'raise request (internal)': 'NNNAFAA',
  // An internal request is the staff's own, never raised for someone at a company.
  'raise request for someone (internal)': 'NNNFFFF',
  'reply to request (internal)': 'NNNAFAA',
  // Nobody could approve a solution on an internal request, so nobody sends or answers one.
  'send a reply as the solution (internal)': 'NNNFFFF',
  'answer a solution (internal)': 'NNNFFFF',
  'rate a request (internal)': 'NNNFFFF',
  'set request status (internal)': 'NNNAFAA',
  'edit request details (internal)': 'NNNAFAA',
  'assign request (internal)': 'NNNAFAA',
  'change request tags (internal)': 'NNNAFAA',
  'change request fields (internal)': 'NNNAFAA',
  'link requests (internal)': 'NNNAFAA',
  'merge a duplicate (internal)': 'NNNAFAA',
  'edit request description (internal)': 'NNNAFAA',
  'add internal note (internal)': 'NNNAFAA',
  'list who can be mentioned in a request (internal)': 'NNNAFAA',
  'list who can be mentioned in a new request (internal)': 'NNNAFAA',
  'subscribe to request (internal)': 'NNNAAAA',
  'unsubscribe from request (internal)': 'NNNAAAA',
  'change request subscribers (internal)': 'NNNAFAA',
  'list who can be subscribed to a request (internal)': 'NNNAFAA',
  // The staff who work on requests log time (decision 0066); Finance reads it and logs none.
  'log time (own)': 'FFFAFAA',
  'log time (other)': 'NNNAFAA',
  'log time (internal)': 'NNNAFAA',
  // Only staff Admins and Managers log it for a colleague.
  'log time for a colleague (own)': 'FFFFFAA',
  // They correct and remove their own; staff Admins and Managers anyone's.
  'change time (own)': 'FFFAFAA',
  'change time (other)': 'NNNAFAA',
  'change time (internal)': 'NNNAFAA',
  'change a colleague’s time (own)': 'FFFFFAA',
  'remove time (own)': 'FFFAFAA',
  'remove a colleague’s time (own)': 'FFFFFAA',
  // Logging time and how it's rounded are staff settings, like the request types.
  'view time settings': 'FFFFFFA',
  'set time settings': 'FFFFFFA',
  // Whether access tokens work is a staff setting too (decision 0081).
  'view API setting': 'FFFFFFA',
  'set API setting': 'FFFFFFA',
  // Everyone makes, lists and revokes their own tokens while the API is on; staff Admins see and
  // revoke anyone's, and to everyone else another person's token doesn't exist.
  'list own API tokens': 'AAAAAAA',
  'make an API token': 'AAAAAAA',
  'revoke own API token': 'AAAAAAA',
  "list a user's API tokens": 'FFFFFFA',
  "revoke a user's API token": 'NNNNNNA',
  // Registering apps is a staff setting, like webhooks (decision 0086); everyone allows an app
  // for themselves and sees and ends their own connections, and staff Admins anyone's.
  'list apps': 'FFFFFFA',
  'view app': 'FFFFFFA',
  'add app': 'FFFFFFA',
  'change app': 'FFFFFFA',
  'renew app secret': 'FFFFFFA',
  'remove app': 'FFFFFFA',
  // A company's own apps (decision 0106) are its Admins' and staff Admins', like a copy of its data.
  'list company apps (own)': 'FFAFFFA',
  'list company apps (other)': 'NNNFFFA',
  'view company app (own)': 'FFAFFFA',
  'view company app (other)': 'NNNFFFA',
  'list who is connected to a company app (own)': 'FFAFFFA',
  'list who is connected to a company app (other)': 'NNNFFFA',
  'add company app (own)': 'FFAFFFA',
  'add company app (other)': 'NNNFFFA',
  'change company app (own)': 'FFAFFFA',
  'change company app (other)': 'NNNFFFA',
  'renew company app secret (own)': 'FFAFFFA',
  'renew company app secret (other)': 'NNNFFFA',
  'disconnect someone from a company app (own)': 'FFAFFFA',
  'disconnect someone from a company app (other)': 'NNNFFFA',
  'remove company app (own)': 'FFAFFFA',
  'remove company app (other)': 'NNNFFFA',
  'list own apps': 'AAAAAAA',
  'allow an app': 'AAAAAAA',
  'disconnect own app': 'AAAAAAA',
  "list a user's apps": 'FFFFFFA',
  "disconnect a user's app": 'NNNNNNA',
  // Every staff role reads a company's reserved hours (decision 0068), and its own Admins once it
  // has a bundle, as company A does (decision 0069).
  'view company hours (own)': 'FFAAAAA',
  'view company hours (other)': 'NNNAAAA',
  'list company copies (own)': 'FFAFFFA',
  'list company copies (other)': 'NNNFFFA',
  'make a company copy (own)': 'FFAFFFA',
  'make a company copy (other)': 'NNNFFFA',
  'download a company copy (own)': 'FFAFFFA',
  'download a company copy (other)': 'NNNFFFA',
  // The staff's copy (decision 0103) is for staff Admins only; a company's Admin can't find one.
  'make a staff copy (own)': 'FFFFFFA',
  'make a staff copy (other)': 'NNNFFFA',
  'download a staff copy (own)': 'FFNFFFA',
  'download a staff copy (other)': 'NNNFFFA',
  'list company time (own)': 'FFAAAAA',
  'list company time (other)': 'NNNAAAA',
  // Every staff role reads the hours report on Reports, which no company's Admin gets; its files
  // are for those who keep the bundles.
  'view hours report': 'FFFAAAA',
  'export time': 'FFFFAAA',
  'export bundles': 'FFFFAAA',
  // Staff Admins, Managers and Finance keep the bundles, also of a company nobody's in.
  'add bundle (own)': 'FFFFAAA',
  'add bundle (other)': 'NNNFAAA',
  'change bundle (own)': 'FFFFAAA',
  'remove bundle (own)': 'FFFFAAA',
  // Everyone may deactivate their own account (each world has other Admins).
  // Projects (decision 0088): company A works on project A, where the staff roles are members
  // (Support works, Finance follows); only company B has access to project B. Staff Admins and
  // Managers see and manage every project.
  'list projects': 'AAAAAAA',
  'create project': 'FFFFFAA',
  'read project (own)': 'AAAAAAA',
  'read project (other)': 'NNNNNAA',
  // Whoever reads a project reads its tasks.
  'list tasks (own)': 'AAAAAAA',
  'list tasks (other)': 'NNNNNAA',
  'list task board (own)': 'AAAAAAA',
  'list task board (other)': 'NNNNNAA',
  'list task assignee choices (own)': 'AAAAAAA',
  'list task assignee choices (other)': 'NNNNNAA',
  'read project overview (own)': 'AAAAAAA',
  'read project overview (other)': 'NNNNNAA',
  // Everyone gets My tasks while projects are on: the tasks assigned to them, which may be none.
  'list own tasks': 'AAAAAAA',
  'list the projects of own tasks': 'AAAAAAA',
  'count own open tasks': 'AAAAAAA',
  'read task (own)': 'AAAAAAA',
  'read task (other)': 'NNNNNAA',
  'rename project (own)': 'FFFFFAA',
  'rename project (other)': 'NNNNNAA',
  // Only the lead (nobody here) and the staff who manage projects describe one.
  'describe project (own)': 'FFFFFAA',
  // And keep its milestones and labels, which everyone who reads it reads.
  'list project milestones (own)': 'AAAAAAA',
  'list project milestones (other)': 'NNNNNAA',
  'add project milestone (own)': 'FFFFFAA',
  'add project milestone (other)': 'NNNNNAA',
  'change project milestone (own)': 'FFFFFAA',
  'close project milestone (own)': 'FFFFFAA',
  'reopen project milestone (own)': 'FFFFFAA',
  'close project milestone (other)': 'NNNNNAA',
  'list project labels (own)': 'AAAAAAA',
  'list project labels (other)': 'NNNNNAA',
  'add project label (own)': 'FFFFFAA',
  'add project label (other)': 'NNNNNAA',
  'change project label (own)': 'FFFFFAA',
  'archive project label (own)': 'FFFFFAA',
  'restore project label (own)': 'FFFFFAA',
  'archive project label (other)': 'NNNNNAA',
  'choose project lead (own)': 'FFFFFAA',
  'list project choices (own)': 'FFFFFAA',
  'list project lead choices (own)': 'FFFFFAA',
  'add project member (own)': 'FFFFFAA',
  'add project member (other)': 'NNNNNAA',
  'remove project member (own)': 'FFFFFAA',
  'give a company project access (own)': 'FFFFFAA',
  "change a company's project level (own)": 'FFFFFAA',
  "remove a company's project access (own)": 'FFFFFAA',
  // Tasks: whoever works on the project creates them (a Watcher reads, Finance follows); staff
  // Admins and Managers who aren't members of project B only read it.
  'create task (own)': 'FAAAFAA',
  'create task (other)': 'NNNNNFF',
  // The list at "@" goes to whoever may write there: a new task's description, or a comment.
  'list who can be mentioned in a new task (own)': 'FAAAFAA',
  'list who can be mentioned in a new task (other)': 'NNNNNFF',
  'list who can be mentioned in a task (own)': 'FAAAAAA',
  'list who can be mentioned in a task (other)': 'NNNNNFF',
  'change task status (own)': 'FAAAFAA',
  'change task status (other)': 'NNNNNFF',
  'change task details (own)': 'FAAAFAA',
  'change task details (other)': 'NNNNNFF',
  // Whoever follows the project comments too (Finance as one of its staff members).
  'comment on task (own)': 'FAAAAAA',
  'comment on task (other)': 'NNNNNFF',
  'edit task description (own)': 'FAAAFAA',
  'edit task description (other)': 'NNNNNFF',
  // Deleting for good is for staff Admins (decision 0099), members of the project or not.
  'delete a task (own)': 'FFFFFFA',
  'delete a task (other)': 'NNNNNFA',
  'delete an earlier version of a task’s text (own)': 'FFFFFFA',
  'delete an earlier version of a task’s text (other)': 'NNNNNFA',
  // Their own comment, while they may still comment.
  'edit own task comment (own)': 'FAAAAAA',
  // Whoever works on the project removes any file on its tasks, and a comment's author their own
  // comment's files (Finance on its own comment).
  'remove a file from a task (own)': 'FAAAFAA',
  'remove a file from own task comment (own)': 'FAAAAAA',
  'remove a file from a task (other)': 'NNNNNFF',
  // Whoever works on a task's project assigns it and changes others' subscriptions; everyone in
  // it subscribes themselves, never the staff Admins and Managers who only see it.
  'list who a task can be assigned to (own)': 'FAAAFAA',
  'list who a task can be assigned to (other)': 'NNNNNFF',
  'assign task (own)': 'FAAAFAA',
  'assign task (other)': 'NNNNNFF',
  'subscribe to task (own)': 'AAAAAAA',
  'subscribe to task (other)': 'NNNNNFF',
  'unsubscribe from task (own)': 'AAAAAAA',
  'unsubscribe from task (other)': 'NNNNNFF',
  'list who can be subscribed to a task (own)': 'FAAAFAA',
  'list who can be subscribed to a task (other)': 'NNNNNFF',
  'change task subscribers (own)': 'FAAAFAA',
  'change task subscribers (other)': 'NNNNNFF',
  // Whoever works on the project breaks its tasks down; the form names the parent only to them.
  "name a new subtask's parent (own)": 'NAAANAA',
  "name a new subtask's parent (other)": 'NNNNNNN',
  'add subtask (own)': 'FAAAFAA',
  'add subtask (other)': 'NNNNNFF',
  'create subtask (own)': 'FAAAFAA',
  'create subtask (other)': 'NNNNNFF',
  'remove subtask (own)': 'FAAAFAA',
  'remove subtask (other)': 'NNNNNFF',
  // And links them to each other.
  'link tasks (own)': 'FAAAFAA',
  'link tasks (other)': 'NNNNNFF',
  'unlink tasks (own)': 'FAAAFAA',
  'unlink tasks (other)': 'NNNNNFF',
  // And puts them in its milestones and labels them, which everyone in it reads.
  'put task in a milestone (own)': 'FAAAFAA',
  'put task in a milestone (other)': 'NNNNNFF',
  'change task labels (own)': 'FAAAFAA',
  'change task labels (other)': 'NNNNNFF',
  // And links its tasks to requests, as the staff who work on both (decision 0090): the task's
  // side first, from a task's page, and the request's from a request's page.
  'link a request to a task (own)': 'FFFAFAA',
  'link a request to a task (other)': 'NNNNNFF',
  'link a task to a request (own)': 'FFFAFAA',
  'link a task to a request (other)': 'NNNAFAA',
  'unlink a request and a task (own)': 'FFFAFAA',
  'unlink a request and a task (other)': 'NNNNNFF',
  'create task from request (own)': 'FFFAFAA',
  'create task from request (other)': 'NNNNNFF',
  // Each page shows the other side only to its readers, and is read like the page itself.
  "read a task's requests (own)": 'AAAAAAA',
  "read a task's requests (other)": 'NNNNNAA',
  "read a request's tasks (own)": 'AAAAAAA',
  "read a request's tasks (other)": 'NNNAAAA',
  // And keeps their checklists, which everyone in it reads.
  'add checklist item (own)': 'FAAAFAA',
  'add checklist item (other)': 'NNNNNFF',
  'tick checklist item (own)': 'FAAAFAA',
  'tick checklist item (other)': 'NNNNNFF',
  'edit checklist item (own)': 'FAAAFAA',
  'edit checklist item (other)': 'NNNNNFF',
  'move checklist item (own)': 'FAAAFAA',
  'move checklist item (other)': 'NNNNNFF',
  'remove checklist item (own)': 'FAAAFAA',
  'remove checklist item (other)': 'NNNNNFF',
  // Whoever works on a project logs time on its tasks and corrects their own; the lead and the
  // staff Admins and Managers in it also log for others and correct anyone's (decision 0093).
  'log task time (own)': 'FAAAFAA',
  'log task time (other)': 'NNNNNFF',
  'log task time for someone else (own)': 'FFFFFAA',
  'log task time for someone else (other)': 'NNNNNFF',
  'change task time (own)': 'FAAAFAA',
  'change task time (other)': 'NNNNNFF',
  "change someone else's task time (own)": 'FFFFFAA',
  "change someone else's task time (other)": 'NNNNNFF',
  'remove task time (own)': 'FAAAFAA',
  'remove task time (other)': 'NNNNNFF',
  "remove someone else's task time (own)": 'FFFFFAA',
  "remove someone else's task time (other)": 'NNNNNFF',
  'archive project (own)': 'FFFFFAA',
  'plan to delete project (own)': 'FFFFFFA',
  'plan to delete project (other)': 'NNNNNFA',
  'cancel deleting project (own)': 'FFFFFFA',
  'cancel deleting project (other)': 'NNNNNFA',
  // Deleting a company for good is for staff Admins alone (decision 0104). A deactivated company
  // is gone for the people at it; the staff still find it.
  'count accounts only at company (own)': 'FFFFFFA',
  'count accounts only at company (other)': 'NNNFFFA',
  'plan to delete company (own)': 'NNNFFFA',
  'plan to delete company (other)': 'NNNFFFA',
  'cancel deleting company (own)': 'NNNFFFA',
  'cancel deleting company (other)': 'NNNFFFA',
  'restore project (own)': 'FFFFFAA',
  'view projects setting': 'FFFFFFA',
  'change projects setting': 'FFFFFFA',
  'deactivate own account': 'AAAAAAA',
};

/**
 * Looks up what an operation should do for a role.
 *
 * @param operation - The operation's name.
 * @param role - The role.
 * @returns The expected outcome.
 */
function expectedOutcome(operation: string, role: MatrixRole): Outcome {
  const letters = defined(EXPECTED[operation], `the expected outcomes of ${operation}`);
  const letter = defined(
    letters[ROLES.indexOf(role)],
    `the expected outcome of ${operation} for ${role}`,
  );
  return defined(OUTCOME_LETTERS[letter], `the outcome for ${letter}`);
}

/**
 * Creates an unused Watcher invite link to a company.
 *
 * @param admin - Who creates it, an Admin of the company.
 * @param companyId - The company.
 * @returns The link's ID and the token from its URL.
 */
async function createLink(admin: Actor, companyId: string): Promise<{ id: string; token: string }> {
  const { url } = await createInviteLink(ctx, admin, { companyId, role: 'watcher', validDays: 1 });
  const token = defined(url.split('/join/')[1], 'the invite link token');
  const link = firstRow(
    await db
      .select({ id: inviteLink.id })
      .from(inviteLink)
      .where(eq(inviteLink.tokenHash, hashToken(token))),
    'the invite link',
  );
  return { id: link.id, token };
}

/**
 * Sends a Client invitation to a company, which stays open.
 *
 * @param admin - Who sends it, an Admin of the company.
 * @param companyId - The company.
 * @param email - The address invited.
 * @returns The invitation's ID.
 */
async function openInvitation(admin: Actor, companyId: string, email: string): Promise<string> {
  await inviteByEmail(ctx, admin, { companyId, email, role: 'client' });
  const found = firstRow(
    await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(
        and(
          eq(invitation.companyId, companyId),
          eq(invitation.email, email),
          isNull(invitation.revokedAt),
        ),
      ),
    'the invitation',
  );
  return found.id;
}

/**
 * Stores the webhooks a world is given: one to view, test and change, with a
 * failed delivery of a request to send again; one that's off; one to remove.
 *
 * @returns Their IDs, and the delivery's.
 */
async function storeMatrixWebhooks(): Promise<World['webhooks']> {
  const kept = await storeWebhook(db, { name: 'Kept' });
  const company = await createCompany(db, { name: 'Adiutor Tests Hooks' });
  const { id: requestId } = await storeRequest(db, company.id);
  const [failed] = await db
    .insert(webhookDelivery)
    .values({ webhookId: kept, requestId, status: 'failed', attempts: 6 })
    .returning({ id: webhookDelivery.id });
  return {
    kept,
    failed: defined(failed, 'the failed delivery').id,
    off: await storeWebhook(db, { name: 'Off', off: { at: new Date(), reason: 'manual' } }),
    removable: await storeWebhook(db, { name: 'Removable' }),
  };
}

/**
 * Stores the SLA a world is given (company A has it), and a closed day.
 *
 * @param companyId - Company A's ID.
 * @returns Their IDs.
 */
async function storeMatrixSlas(companyId: string): Promise<World['slas']> {
  const [kept] = await db.insert(sla).values({ name: 'Standard' }).returning({ id: sla.id });
  await db.insert(companySla).values({ companyId, slaId: defined(kept, 'the SLA').id });
  const [closedDay] = await db
    .insert(slaClosedDay)
    .values({ day: '2026-12-25', name: 'Christmas Day' })
    .returning({ id: slaClosedDay.id });
  return {
    kept: defined(kept, 'the SLA').id,
    closedDay: defined(closedDay, 'the closed day').id,
  };
}

/**
 * Stores an access token in use, as making one would.
 *
 * @param userId - Whose.
 * @returns Its ID.
 */
async function storeApiToken(userId: string): Promise<string> {
  const token = `ad_matrix-${userId}`;
  return firstRow(
    await db
      .insert(apiToken)
      .values({
        userId,
        name: 'Matrix',
        tokenHash: hashApiToken(token),
        tokenStart: token.slice(0, 8),
        scopes: ['read'],
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning({ id: apiToken.id }),
    'the access token',
  ).id;
}

/**
 * Stores the requests to delete for good (decision 0099), each with an
 * earlier version of its description to delete first.
 *
 * @param ownId - Company A.
 * @param otherId - Company B.
 * @returns The requests' IDs and numbers, and the versions' IDs, by where they are.
 */
async function storeDeletable(
  ownId: string,
  otherId: string,
): Promise<Pick<World, 'deletableRequests' | 'deletableNumbers' | 'versions'>> {
  /**
   * Stores one of them.
   *
   * @param companyId - Its company; `null` for an internal request.
   * @returns Its ID and number, and its version's ID.
   */
  const store = async (companyId: string | null) => {
    const { id, number } = await storeRequest(db, companyId);
    const version = firstRow(
      await db
        .insert(requestTextVersion)
        .values({
          requestId: id,
          body: 'My password is on the printer.',
          bodyFormat: 'markdown',
          editedBySide: 'staff',
        })
        .returning({ id: requestTextVersion.id }),
      'the version',
    );
    return { id, number: String(number), version: version.id };
  };
  const own = await store(ownId);
  const other = await store(otherId);
  const internal = await store(null);
  return {
    deletableRequests: { own: own.id, other: other.id, internal: internal.id },
    deletableNumbers: { own: own.number, other: other.number, internal: internal.number },
    versions: { own: own.version, other: other.version, internal: internal.version },
  };
}

/**
 * Stores the matrix's two projects (decision 0088): `MATRIXA`, which company A
 * has Work access to and the acting user is a staff member of when they're on
 * the staff, and `MATRIXB`, which only company B has access to. Each gets an
 * open milestone and a label keyed `design`.
 *
 * @param actor - The acting user.
 * @param outsider - The other person, whose time is logged on both projects' first tasks.
 * @param ownAdmin - Company A's Admin, who works on project A, for time logged for them.
 * @param ownId - Company A.
 * @param otherId - Company B.
 * @returns The projects' keys, and the IDs of what the operations change in them.
 */
async function storeMatrixProjects(
  actor: Actor,
  outsider: string,
  ownAdmin: Actor,
  ownId: string,
  otherId: string,
): Promise<World['projects']> {
  const [own, other] = await db
    .insert(project)
    .values([
      { key: 'MATRIXA', name: 'Adiutor Tests A Website', lastNumber: 3 },
      { key: 'MATRIXB', name: 'Adiutor Tests B Website', lastNumber: 3 },
    ])
    .returning({ id: project.id, key: project.key });
  const ownProject = defined(own, 'project A');
  const otherProject = defined(other, 'project B');
  await db.insert(projectCompany).values([
    { projectId: ownProject.id, companyId: ownId, level: 'work' },
    { projectId: otherProject.id, companyId: otherId, level: 'work' },
  ]);
  if (actor.platformRole !== null) {
    await db.insert(projectMember).values({ projectId: ownProject.id, userId: actor.id });
  }
  const milestones = await db
    .insert(projectMilestone)
    .values([ownProject, otherProject].map(({ id }) => ({ projectId: id, name: 'Launch' })))
    .returning({ id: projectMilestone.id });
  await db.insert(projectLabel).values(
    [ownProject, otherProject].map(({ id }) => ({
      projectId: id,
      key: 'design',
      name: 'Design',
    })),
  );
  const tasks = await db
    .insert(task)
    .values(
      // The third ones are only there to be deleted.
      [1, 2, 3].flatMap((number) =>
        [ownProject, otherProject].map(({ id }) => ({ projectId: id, number, title: 'Hero' })),
      ),
    )
    .returning({ id: task.id });
  const items = await db
    .insert(taskChecklistItem)
    .values(
      [tasks[0], tasks[1]].map((first) => ({
        taskId: defined(first, 'a first task').id,
        position: 1,
        text: 'Pick the photos',
      })),
    )
    .returning({ id: taskChecklistItem.id });
  const comment = firstRow(
    await db
      .insert(taskEntry)
      .values({
        taskId: defined(tasks[0], 'project A’s task').id,
        kind: 'comment',
        authorId: actor.id,
        body: 'Looks good.',
      })
      .returning({ id: taskEntry.id }),
    'the acting user’s comment',
  );
  const [ownTask, otherTask] = [
    defined(tasks[0], 'project A’s task'),
    defined(tasks[1], 'project B’s task'),
  ];
  const files = {
    own: await storeAttachment(db, storage, { taskId: ownTask.id }),
    other: await storeAttachment(db, storage, { taskId: otherTask.id }),
    removable: await storeAttachment(db, storage, { taskId: ownTask.id }),
    onOwnComment: await storeAttachment(db, storage, {
      taskId: ownTask.id,
      taskEntryId: comment.id,
    }),
  };
  /**
   * Stores an hour and a half that someone worked on a task.
   *
   * @param taskId - The task.
   * @param userId - Who worked it.
   * @returns The entry's ID.
   */
  const timeOf = async (taskId: string, userId: string) =>
    firstRow(
      await db
        .insert(taskTime)
        .values({
          taskId,
          userId,
          workedOn: '2026-12-10',
          minutes: 90,
          description: 'Picked photos',
        })
        .returning({ id: taskTime.id }),
      'an entry of time',
    ).id;
  const times = {
    own: { mine: await timeOf(ownTask.id, actor.id), others: await timeOf(ownTask.id, outsider) },
    other: {
      mine: await timeOf(otherTask.id, actor.id),
      others: await timeOf(otherTask.id, outsider),
    },
  };
  // On each project's second task: the first ones are edited, from no versions.
  const [ownVersion, otherVersion] = await db
    .insert(taskTextVersion)
    .values(
      [tasks[2], tasks[3]].map((second) => ({
        taskId: defined(second, 'a second task').id,
        body: 'The first idea.',
        bodyFormat: 'markdown' as const,
      })),
    )
    .returning({ id: taskTextVersion.id });
  // The key the page offers for company A's Admin, as their own list of who works on it says.
  const workerKey = defined(
    (await listAssignable(ctx, ownAdmin, `${ownProject.key}-1`)).find(({ isViewer }) => isViewer),
    'company A’s Admin in project A',
  ).key;
  return {
    own: ownProject.key,
    other: otherProject.key,
    ownComment: comment.id,
    versions: {
      own: defined(ownVersion, 'the version in project A').id,
      other: defined(otherVersion, 'the version in project B').id,
    },
    times,
    workerKey,
    items: {
      own: defined(items[0], 'project A’s item').id,
      other: defined(items[1], 'project B’s item').id,
    },
    files,
    milestones: {
      own: defined(milestones[0], 'project A’s milestone').id,
      other: defined(milestones[1], 'project B’s milestone').id,
    },
  };
}

/**
 * Stores two registered apps and a connection to the first for two people.
 *
 * @param userId - The acting user.
 * @param outsider - The other person.
 * @returns The apps' and connections' IDs.
 */
async function storeOAuth(userId: string, outsider: string): Promise<World['oauth']> {
  const apps = await db
    .insert(oauthApp)
    .values(
      ['matrix-kept', 'matrix-removable'].map((hash) => ({
        ...NEW_APP,
        scopes: ['read' as const, 'write' as const],
        kind: 'confidential' as const,
        secretHash: `${hash}-${userId}`,
        secretStart: 'ads_matr',
      })),
    )
    .returning({ id: oauthApp.id });
  const app = defined(apps[0], 'the stored app').id;
  const connections = await db
    .insert(oauthGrant)
    .values(
      [userId, outsider].map((person) => ({
        appId: app,
        userId: person,
        scopes: ['read' as const],
      })),
    )
    .returning({ id: oauthGrant.id });
  return {
    app,
    removable: defined(apps[1], 'the removable app').id,
    ownConnection: defined(connections[0], 'the acting user’s connection').id,
    othersConnection: defined(connections[1], 'the outsider’s connection').id,
  };
}

/**
 * Stores an app of a company's own and a connection to it.
 *
 * @param companyId - The company.
 * @param person - Whose connection.
 * @returns The app's and the connection's IDs.
 */
async function storeCompanyApp(
  companyId: string,
  person: string,
): Promise<World['companyApps']['own']> {
  const app = firstRow(
    await db
      .insert(oauthApp)
      .values({
        ...NEW_APP,
        scopes: ['read'],
        kind: 'confidential',
        audience: 'company',
        companyId,
        secretHash: `matrix-company-${companyId}`,
        secretStart: 'ads_matr',
      })
      .returning({ id: oauthApp.id }),
    'the company’s app',
  ).id;
  const connection = firstRow(
    await db
      .insert(oauthGrant)
      .values({ appId: app, userId: person, scopes: ['read'] })
      .returning({ id: oauthGrant.id }),
    'the connection to it',
  ).id;
  return { app, connection };
}

/**
 * Creates the world for one role.
 *
 * @param role - The role to act as.
 * @returns The world.
 */
async function createWorld(role: MatrixRole): Promise<World> {
  await createStaffSettings(db);
  // Attaching is on, with the test file's own folder as the storage.
  await saveSettings(db, { 'attachments.enabled': true });
  // Logging time is on (decision 0066).
  await saveSettings(db, { 'hours.enabled': true });
  // Ratings are on (decision 0079).
  await saveSettings(db, { 'ratings.enabled': true });
  // Access tokens are on (decision 0081).
  await saveSettings(db, { 'api.enabled': true });
  // Projects are on (decision 0088).
  await saveSettings(db, { 'projects.enabled': true });
  const own = await createCompany(db, { name: 'Adiutor Tests A' });
  const other = await createCompany(db, { name: 'Adiutor Tests B' });
  // Each company keeps an admin, so changes never hit the last-admin rule.
  const ownAdmin = await memberActor(db, own.id, 'admin');
  const otherAdmin = await memberActor(db, other.id, 'admin');
  const memberships = {
    own: await addMembership(db, own.id, await createUser(db, 'a.client@adiutor.test'), 'client'),
    other: await addMembership(
      db,
      other.id,
      await createUser(db, 'b.client@adiutor.test'),
      'client',
    ),
  };
  const staffMember = (await staffActor(db, 'support', 'staff.member@adiutor.test')).id;
  const staffToRemove = (await staffActor(db, 'support', 'staff.removable@adiutor.test')).id;
  const timeWorker = (await staffActor(db, 'support', 'staff.time@adiutor.test')).id;
  // Another staff Admin, so the platform Admin is never the last one.
  await staffActor(db, 'platform_admin');
  const deactivated = await createUser(db, 'deactivated@adiutor.test');
  await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, deactivated));
  const roleOf: Record<MatrixRole, { company: CompanyRole } | { staff: PlatformRole }> = {
    watcher: { company: 'watcher' },
    client: { company: 'client' },
    'company admin': { company: 'admin' },
    support: { staff: 'support' },
    finance: { staff: 'finance' },
    manager: { staff: 'manager' },
    'platform admin': { staff: 'platform_admin' },
  };
  const spec = roleOf[role];
  const actor =
    'company' in spec
      ? await memberActor(db, own.id, spec.company)
      : await staffActor(db, spec.staff);
  // Claiming a link with the actor's address turns it into an invitation to them that a link sent.
  await claimInviteLink(ctx, (await createLink(otherAdmin, other.id)).token, actor.email);
  const invitationFromLink = tokenFrom(defined(sent.at(-1), 'the invitation email'));
  const outsider = await createUser(db, 'outsider@adiutor.test');
  const ownRequest = await raiseRequest(ctx, ownAdmin, { ...NEW_REQUEST, companyId: own.id });
  const otherRequest = await raiseRequest(ctx, otherAdmin, { ...NEW_REQUEST, companyId: other.id });
  // An internal note on the own request, with a file of its own.
  const note = firstRow(
    await db
      .insert(requestEntry)
      .values({ requestId: ownRequest.id, kind: 'note', authorSide: 'staff', body: 'Toner?' })
      .returning({ id: requestEntry.id }),
    'the note',
  );
  const internalRequest = await storeRequest(db, null, { createdBy: staffMember });
  /**
   * Stores an hour of logged time, as logging it would.
   *
   * @param requestId - The request.
   * @param userId - Who worked it.
   * @returns Its ID.
   */
  const storeTime = async (requestId: string, userId: string) =>
    firstRow(
      await db
        .insert(requestTime)
        .values({
          requestId,
          userId,
          workedOn: '2026-11-30',
          minutes: 60,
          rounding: 1,
          roundedMinutes: 60,
          counts: true,
          description: 'Replaced the toner.',
        })
        .returning({ id: requestTime.id }),
      'the logged time',
    ).id;
  const keyFinder = await actorFor(db, staffToRemove);
  /**
   * Finds a company's Admin by the key the staff's form names them by.
   *
   * @param companyId - The company.
   * @param person - Its Admin.
   * @returns Their key there.
   */
  const raiseForKey = async (companyId: string, person: Actor) =>
    defined(
      (await listRaisableFor(ctx, keyFinder, companyId)).find(({ name }) => name === person.name),
      'the key of the person to raise a request for',
    ).key;
  return {
    actor,
    own,
    other,
    memberships,
    outsider,
    othersSession: await createSession(db, outsider),
    othersAccount: await connectProvider(db, outsider, { confirmed: false }),
    deletable: await createUser(db, 'deletable@adiutor.test'),
    staffMember,
    linkToOther: (await createLink(otherAdmin, other.id)).token,
    invitationsToResend: {
      own: await openInvitation(ownAdmin, own.id, 'a.resend@adiutor.test'),
      other: await openInvitation(otherAdmin, other.id, 'b.resend@adiutor.test'),
    },
    invitationsToRevoke: {
      own: await openInvitation(ownAdmin, own.id, 'a.revoke@adiutor.test'),
      other: await openInvitation(otherAdmin, other.id, 'b.revoke@adiutor.test'),
    },
    linksToRevoke: {
      own: (await createLink(ownAdmin, own.id)).id,
      other: (await createLink(otherAdmin, other.id)).id,
    },
    membershipsToRemove: {
      own: await addMembership(
        db,
        own.id,
        await createUser(db, 'a.removable@adiutor.test'),
        'client',
      ),
      other: await addMembership(
        db,
        other.id,
        await createUser(db, 'b.removable@adiutor.test'),
        'client',
      ),
    },
    deactivated,
    staffToRemove,
    invitationFromLink,
    failedJobs: {
      retry: await storeQueuedJob(db, 'security-notice'),
      discard: await storeQueuedJob(db, 'security-notice'),
    },
    requests: {
      own: String(ownRequest.number),
      other: String(otherRequest.number),
      // Stored as a staff member raised it, so the world doesn't depend on raising one.
      internal: String(internalRequest.number),
    },
    duplicates: {
      own: (await storeRequest(db, own.id)).id,
      other: (await storeRequest(db, other.id)).id,
      internal: (await storeRequest(db, null, { createdBy: staffMember })).id,
    },
    ...(await storeDeletable(own.id, other.id)),
    done: {
      own: (await storeRequest(db, own.id, { status: 'done' })).id,
      other: (await storeRequest(db, other.id, { status: 'done' })).id,
      internal: (await storeRequest(db, null, { status: 'done', createdBy: staffMember })).id,
    },
    attachments: {
      own: await storeAttachment(db, storage, { requestId: ownRequest.id }),
      other: await storeAttachment(db, storage, { requestId: otherRequest.id }),
      ownNote: await storeAttachment(db, storage, { requestId: ownRequest.id, entryId: note.id }),
      removable: await storeAttachment(db, storage, { requestId: ownRequest.id }),
    },
    webhooks: await storeMatrixWebhooks(),
    slas: await storeMatrixSlas(own.id),
    tag: (await storeTag(db)).key,
    field: (await storeField(db)).key,
    timeWorker,
    times: {
      own: await storeTime(ownRequest.id, actor.id),
      other: await storeTime(otherRequest.id, actor.id),
      internal: await storeTime(internalRequest.id, actor.id),
      removable: await storeTime(ownRequest.id, actor.id),
      colleagues: await storeTime(ownRequest.id, timeWorker),
      colleaguesRemovable: await storeTime(ownRequest.id, timeWorker),
    },
    bundles: {
      kept: await storeBundle(db, own.id),
      removable: await storeBundle(db, own.id),
    },
    apiTokens: {
      own: await storeApiToken(actor.id),
      others: await storeApiToken(outsider),
    },
    oauth: await storeOAuth(actor.id, outsider),
    companyApps: {
      own: await storeCompanyApp(own.id, outsider),
      other: await storeCompanyApp(other.id, outsider),
    },
    projects: await storeMatrixProjects(actor, outsider, ownAdmin, own.id, other.id),
    raiseFor: {
      own: await raiseForKey(own.id, ownAdmin),
      other: await raiseForKey(other.id, otherAdmin),
    },
  };
}

/**
 * Runs an operation and reports whether the permission checks let it through,
 * and if not, how they refused. Any other refusal counts as allowed only when
 * the operation's row in {@link ALSO_ALLOWED} names its code; otherwise it's
 * reported as it is, which fails the matrix.
 *
 * @param name - The operation's name.
 * @param run - The operation.
 * @returns `allowed`, `forbidden` or `not_found`, or `refused: <code>` for a refusal the
 *   operation's row doesn't expect.
 */
async function outcome(name: string, run: () => Promise<unknown>): Promise<Outcome | Unexpected> {
  try {
    await run();
    return 'allowed';
  } catch (error) {
    if (!(error instanceof ServiceError)) {
      throw error;
    }
    if (error.code === 'forbidden' || error.code === 'not_found') {
      return error.code;
    }
    return ALSO_ALLOWED[name]?.includes(error.code) ? 'allowed' : `refused: ${error.code}`;
  }
}

/**
 * Runs an operation and reports how it ended.
 *
 * @param run - The operation.
 * @returns `done`, or the code of the service error it threw.
 */
async function outcomeCode(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'done';
  } catch (error) {
    if (!(error instanceof ServiceError)) {
      throw error;
    }
    return error.code;
  }
}

describe('authorization matrix', () => {
  it('expects an outcome of every operation for every role', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...OPERATIONS.keys()].sort());
    [...READS, ...OWN_WORK, ...Object.keys(ALSO_ALLOWED)].forEach((name) => {
      expect(OPERATIONS.has(name), name).toBe(true);
    });
    Object.entries(EXPECTED).forEach(([operation, letters]) => {
      expect(letters, operation).toHaveLength(ROLES.length);
      expect(
        [...letters].every((letter) => letter in OUTCOME_LETTERS),
        operation,
      ).toBe(true);
    });
  });

  it.each(ROLES)('%s may do exactly what the permission table says', async (role) => {
    const world = await createWorld(role);
    const names = [...OPERATIONS.keys()];
    const results = await inSequence(names, async (name) => [
      name,
      await outcome(name, () => defined(OPERATIONS.get(name), `the ${name} operation`)(world)),
    ]);
    const expected = names.map((name) => [name, expectedOutcome(name, role)]);
    expect(Object.fromEntries(results)).toEqual(Object.fromEntries(expected));
  });

  it.each(['client', 'company admin', 'platform admin'] as const)(
    'refuses every change but their own work while a staff member is signed in as a %s, and still reads as them',
    async (role) => {
      const world = await createWorld(role);
      // The sign-in itself, which request work checks again in its transaction.
      await db.insert(impersonation).values({
        staffUserId: world.outsider,
        userId: world.actor.id,
        returnTo: '/dashboard',
        expiresAt: new Date(Date.now() + 30 * 60_000),
      });
      const signedInAs: World = {
        ...world,
        actor: {
          ...world.actor,
          signedInAs: {
            staffId: world.outsider,
            staffName: 'Sam Lee',
            endsAt: new Date(Date.now() + 30 * 60_000),
            returnTo: '/dashboard',
            staffPermissions: ['users:view', 'users:manage', 'audit:view'],
          },
        },
      };
      const names = [...OPERATIONS.keys()];
      const results = await inSequence(names, async (name) => {
        /**
         * Runs the operation with the staff member signed in as the acting user.
         *
         * @returns What the operation returns.
         */
        const run = () => defined(OPERATIONS.get(name), `the ${name} operation`)(signedInAs);
        const asUser = READS.has(name) || OWN_WORK.has(name);
        return [name, asUser ? await outcome(name, run) : await outcomeCode(run)];
      });
      const expected = names.map((name) => [
        name,
        READS.has(name) || OWN_WORK.has(name) ? expectedOutcome(name, role) : 'signed_in_as',
      ]);
      expect(Object.fromEntries(results)).toEqual(Object.fromEntries(expected));
    },
  );

  it('refuses deactivating your own account to the last Admin of the staff or a company', async () => {
    await createStaffSettings(db);
    const company = await createCompany(db, { name: 'Adiutor Tests A' });
    const [soleStaffAdmin, soleCompanyAdmin, client] = [
      await staffActor(db, 'platform_admin'),
      await memberActor(db, company.id, 'admin'),
      await memberActor(db, company.id, 'client'),
    ];
    const results = await inSequence([soleStaffAdmin, soleCompanyAdmin, client], async (actor) => {
      await addPassword(db, actor.id, OWN_PASSWORD);
      return outcomeCode(() => deactivateOwnAccount(ctx, actor, OWN_PASSWORD));
    });
    expect(results).toEqual(['conflict', 'conflict', 'done']);
  });
});
