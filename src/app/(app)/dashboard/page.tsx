/**
 * @file Dashboard, served at `/dashboard`. Everyone gets a tile for Requests
 * (for the staff, with how many open requests wait to be picked up), and the
 * staff who work on requests one for what's assigned to them. Whoever gets
 * Projects in the navigation gets its tile too (`showsProjects`), and whoever
 * works on a project one for My tasks, with their open tasks
 * (`countMyOpenTasks`). Staff also
 * get one for each staff section they may see (and Admins a warning when
 * users lost their provider MFA, and "Finish setting up" while steps of the
 * guided setup are left; Admins and Managers one when background jobs
 * aren't running); company users get their companies, each linking to its
 * page. A note says what happened when users were sent here after leaving
 * the staff or a company, or stepping down (`AccessNotice`).
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import PageHeader from '@/components/ui/page-header';
import { PageSkeleton } from '@/components/ui/skeleton';
import displayName from '@/lib/display-name';
import ClientMessages from '@/lib/i18n/client-messages';
import { mayBeAssigned } from '@/lib/requests';
import { nextSetupPath, setupStepsLeft } from '@/lib/setup';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getActor, getGlobalPermissions, getStaffPermissionsInCompanies } from '@/server/authz';
import { getTickWarning } from '@/server/jobs';
import { isMfaRecommendationDismissed } from '@/server/people/mfa-recommendation';
import { getProviderMfaWarning } from '@/server/people/users';
import { showsProjects } from '@/server/projects';
import {
  countAssignedRequests,
  countOpenRequests,
  countOverdueRequests,
  listRequestCompanies,
} from '@/server/requests';
import { isSetupNoticeDismissed, readSetupGuide, setupProgressOf } from '@/server/setup';
import { slasInUse } from '@/server/slas';
import { countMyOpenTasks } from '@/server/tasks';

import TickWarning from '../_jobs/tick-warning';
import AccessNotice from '../access-notice';
import { staffSectionKeys } from '../staff-sections';
import MfaRecommendation from './mfa-recommendation';
import ProviderMfaWarning from './provider-mfa-warning';
import SetupNotice from './setup-notice';
import Shortcuts from './shortcuts';
import YourCompanies from './your-companies';

/**
 * Page metadata, with the title in the request's language.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('title') };
}

/**
 * What "Finish setting up" shows a staff Admin: the steps of the guided setup
 * that are left and where to go on. Nothing for anyone else, while signed in
 * as someone, once nothing is left or the setup is finished, and once this
 * Admin dismissed it.
 *
 * @param actor - The signed-in user.
 * @returns The steps and the page, or `null`.
 */
async function setupNoticeFor(actor: Actor) {
  if (actor.signedInAs || !getGlobalPermissions(actor).has('staff:manage')) {
    return null;
  }
  const progress = setupProgressOf(actor, await readSetupGuide(appContext.db));
  const left = setupStepsLeft(progress);
  if (left.length === 0 || (await isSetupNoticeDismissed(appContext, actor))) {
    return null;
  }
  return { left, href: nextSetupPath(progress) };
}

/**
 * Greets the user and shows the shortcuts and, for company users, their
 * companies. Its text comes from the `dashboard` namespace; the
 * recommendation (a client component) gets it through `ClientMessages`.
 */
async function Dashboard() {
  const t = await getTranslations('dashboard');
  const actor = await getActor();
  const permissions = getGlobalPermissions(actor);
  const isStaff = permissions.has('users:view');
  const staffPermissions = getStaffPermissionsInCompanies(actor);
  const canBeAssigned = mayBeAssigned(staffPermissions);
  // The staff who see what's only for them filter by an overdue deadline, which the tile opens.
  const seesInternal = staffPermissions.has('requests:view-internal');
  const firstName = displayName(actor).split(' ')[0] ?? '';

  // The lookups don't depend on each other, so they start together. Recommended for everyone
  // who isn't required to have MFA (those can't get here without it), until they dismiss it:
  // saved with the account, so it's known here and never pops in late. For staff Admins: users
  // who lost their MFA because a provider isn't configured here. For staff who see the jobs: no
  // job runs while the ticks are stopped, and none can say so. For everyone else: the companies
  // whose requests they see, every active company they're in, by name. For the staff who work on
  // requests: how many active requests are assigned to them. For the staff, once Adiutor has any
  // SLA: how many requests have an overdue deadline. For the staff: how many open requests wait to
  // be picked up. For everyone: whether they get Projects, as in the navigation, and for whoever
  // works on a project, how many open tasks are assigned to them. For staff Admins: which steps of
  // the guided setup are left.
  const [
    dismissed,
    providerMfaWarning,
    tickWarning,
    companies,
    assigned,
    overdue,
    openRequests,
    projects,
    myTasks,
    setupNotice,
  ] = await Promise.all([
    actor.mfaEnabled ? true : isMfaRecommendationDismissed(appContext, actor),
    isStaff ? getProviderMfaWarning(appContext, actor) : null,
    isStaff ? getTickWarning(appContext, actor) : null,
    isStaff ? [] : listRequestCompanies(appContext, actor),
    canBeAssigned ? countAssignedRequests(appContext, actor) : null,
    seesInternal
      ? slasInUse(appContext.db).then((slas) =>
          slas ? countOverdueRequests(appContext, actor) : null,
        )
      : null,
    isStaff ? countOpenRequests(appContext, actor) : null,
    showsProjects(appContext, actor),
    countMyOpenTasks(appContext, actor),
    setupNoticeFor(actor),
  ]);
  const recommendation = !dismissed && (
    <ClientMessages namespaces={['dashboard.mfaRecommendation']}>
      <MfaRecommendation />
    </ClientMessages>
  );

  if (!isStaff) {
    const ownCompanies = companies.flatMap(({ id, slug, name }) => {
      const role = actor.memberships[id];
      return role ? [{ slug, name, role }] : [];
    });
    return (
      <>
        <PageHeader
          title={t('welcome', { name: firstName })}
          // Nothing to say about requests to someone who is in no company.
          description={
            companies.length > 0 &&
            t('companyDescription', {
              canRaise: companies.some(({ canRaise }) => canRaise) ? 'yes' : 'no',
            })
          }
        />
        <AccessNotice />
        {recommendation}
        <Shortcuts sections={[]} projects={projects} myTasks={myTasks} layout="rows" />
        {ownCompanies.length > 0 && <YourCompanies companies={ownCompanies} />}
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('welcome', { name: firstName })} description={t('staffDescription')} />
      <AccessNotice />
      {setupNotice && (
        <ClientMessages namespaces={['dashboard.setupNotice', 'setup.steps']}>
          <SetupNotice {...setupNotice} />
        </ClientMessages>
      )}
      {recommendation}
      {providerMfaWarning && <ProviderMfaWarning warning={providerMfaWarning} />}
      {tickWarning && <TickWarning lastTickAt={tickWarning.lastTickAt} linkToJobs />}
      <Shortcuts
        sections={staffSectionKeys(permissions)}
        openRequests={openRequests}
        assigned={assigned}
        overdue={overdue}
        projects={projects}
        myTasks={myTasks}
      />
    </>
  );
}

/**
 * The dashboard page.
 */
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
