/**
 * @file Dashboard, served at `/dashboard`. Whoever gets a section in the
 * navigation gets its tile too (`loadSections`, decision 0101): Requests (for
 * the staff, with how many open requests wait to be picked up), Projects and
 * the staff sections. Tiles that count what needs doing show only while there
 * is any: the requests assigned to the staff who work on them, the overdue
 * ones, and My tasks with the open tasks assigned to the reader
 * (`countMyOpenTasks`). Staff also get what needs their attention (Admins a
 * warning when users lost their provider MFA, and "Finish setting up" while
 * steps of the guided setup are left; Admins and Managers one when background
 * jobs aren't running); company users get their companies, each linking to its
 * page, or a sentence saying they're in no active one. A note says what
 * happened when users were sent here after leaving the staff or a company, or
 * stepping down (`AccessNotice`).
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
import loadSections from '../load-sections';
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
  // who isn't required to have MFA (those can't get here without it), until they dismiss it, and
  // never to a staff member signed in as them, who can't set it up for them:
  // saved with the account, so it's known here and never pops in late. For staff Admins: users
  // who lost their MFA because a provider isn't configured here. For staff who see the jobs: no
  // job runs while the ticks are stopped, and none can say so. For everyone else: the companies
  // whose requests they see, every active company they're in, by name. For the staff who work on
  // requests: how many active requests are assigned to them. For the staff, once Adiutor has any
  // SLA: how many requests have an overdue deadline. For the staff: how many open requests wait to
  // be picked up. For everyone: the sections they get, as in the navigation, and for whoever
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
    sections,
    myTasks,
    setupNotice,
  ] = await Promise.all([
    actor.mfaEnabled || actor.signedInAs ? true : isMfaRecommendationDismissed(appContext, actor),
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
    loadSections(actor),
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
          // Someone in no active company gets no tile either, so this says why.
          description={
            companies.length > 0
              ? t('companyDescription', {
                  canRaise: companies.some(({ canRaise }) => canRaise) ? 'yes' : 'no',
                })
              : t('noCompanyDescription')
          }
        />
        <AccessNotice />
        {recommendation}
        <Shortcuts
          sections={[]}
          requests={sections.requests}
          projects={sections.projects}
          myTasks={myTasks}
          layout="rows"
        />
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
        sections={sections.staff}
        requests={sections.requests}
        openRequests={openRequests}
        assigned={assigned}
        overdue={overdue}
        projects={sections.projects}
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
