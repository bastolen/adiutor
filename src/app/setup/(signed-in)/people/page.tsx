/**
 * @file The guided setup's eighth step, served at `/setup/people`: the staff,
 * with Settings' own ways to invite more, and the form that adds the first
 * company. Both go by email, so without a mail server it only says so. It can
 * be skipped.
 */
import { MailWarning } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Avatar from '@/components/ui/avatar';
import Badge from '@/components/ui/badge';
import Banner from '@/components/ui/banner';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextLink from '@/components/ui/text-link';
import { PLATFORM_ROLES, roleOptions } from '@/lib/authz/roles';
import displayName from '@/lib/display-name';
import ClientMessages from '@/lib/i18n/client-messages';
import { setupPath } from '@/lib/setup';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { listCompanies } from '@/server/people/companies';
import { listPendingInvitations } from '@/server/people/invitations';
import { listStaff } from '@/server/people/staff';
import { defaultLanguage } from '@/server/recipient-locale';
import { isSetupStepSet } from '@/server/setup';
import { getSmtpSettings, isMailServerMissing } from '@/server/smtp';

import InviteDialog from '../../../(app)/_people/invite-dialog';
import InviteLinkDialog from '../../../(app)/_people/invite-link-dialog';
import YouBadge from '../../../(app)/_people/you-badge';
import RegisterCompanyForm from '../../../(app)/admin/companies/new/register-company-form';
import SetupStepHeader from '../../setup-step-header';
import namesSummary from '../names-summary';
import PassStepForm from '../pass-step-form';

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.people.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.people.pageTitle',
);

/**
 * The staff: who's on it, how many invitations are waiting for an answer, and
 * the buttons to invite more.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin.
 * @param props.canInvite - Whether invitations go out: without a mail server there are no buttons.
 */
async function StaffCard({ actor, canInvite }: { actor: Actor; canInvite: boolean }) {
  const [t, tSettings, tRoles, staff, invitations] = await Promise.all([
    getTranslations('setup.people'),
    getTranslations('admin.settings'),
    getTranslations('roles'),
    listStaff(appContext, actor),
    listPendingInvitations(appContext, actor, null),
  ]);
  const roles = roleOptions(PLATFORM_ROLES, tRoles);
  return (
    <Card
      id="setup-staff"
      title={tSettings('tabs.staff')}
      description={tSettings('staff.people.description', { count: staff.total })}
      actions={
        canInvite && (
          <>
            <InviteLinkDialog companyId={null} roles={roles} />
            <InviteDialog companyId={null} roles={roles} variant="secondary" />
          </>
        )
      }
      flush
    >
      <ul className="divide-y divide-border border-t border-border">
        {staff.items.map((member) => {
          const name = displayName(member);
          return (
            <li key={member.userId} className="flex items-center gap-3 px-6 py-4">
              <Avatar name={name} size="sm" brand src={member.picture} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-medium wrap-anywhere">{name}</span>
                  {member.userId === actor.id && <YouBadge />}
                  {member.deactivatedAt && (
                    <Badge tone="danger">{tSettings('staff.people.deactivated')}</Badge>
                  )}
                </span>
                {name !== member.email && (
                  <span className="text-xs wrap-anywhere text-muted-foreground">
                    {member.email}
                  </span>
                )}
              </div>
              <Badge>{tRoles(`${member.role}.label`)}</Badge>
            </li>
          );
        })}
      </ul>
      {(invitations.total > 0 || staff.total > staff.items.length) && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-border px-6 py-4 text-sm text-muted-foreground">
          {invitations.total > 0 && <p>{t('waiting', { count: invitations.total })}</p>}
          {staff.total > staff.items.length && (
            <TextLink standalone href="/admin/settings/staff">
              {t('all')}
            </TextLink>
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * The first company's form, or, once there are companies, their names above
 * it.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin.
 * @param props.canInvite - Whether the company's Admin can be invited: without a mail server
 *   there's no form.
 */
async function CompanyCard({ actor, canInvite }: { actor: Actor; canInvite: boolean }) {
  const [t, tExtras, locale, companies, defaultLocale] = await Promise.all([
    getTranslations('setup.people'),
    getTranslations('setup.extras'),
    getLocale(),
    listCompanies(appContext, actor),
    defaultLanguage(appContext),
  ]);
  const names = namesSummary(
    companies.items.map(({ name }) => name),
    locale,
    (list) => tExtras('more', list),
    companies.total,
  );
  const group = names === null ? 'firstCompany' : 'companies';
  const added = names !== null && t('companies.added', { names });
  return (
    <Card
      id="setup-company"
      title={t(`${group}.title`)}
      description={t(`${group}.description`)}
      flush={!canInvite}
    >
      {canInvite ? (
        <div className="flex max-w-2xl flex-col gap-5">
          {added && <p className="text-sm wrap-anywhere">{added}</p>}
          <RegisterCompanyForm defaultLocale={defaultLocale} inSetup />
        </div>
      ) : (
        <div className="divide-y divide-border border-t border-border text-sm">
          {added && <p className="px-6 py-4 wrap-anywhere">{added}</p>}
          <p className="px-6 py-4 text-muted-foreground">{t('noMailServer.company')}</p>
        </div>
      )}
    </Card>
  );
}

/**
 * Shows the two cards, below a banner while there's no mail server. Every
 * staff role and a company's Admin role need a recent second step to give,
 * which comes back to the card.
 */
async function PeopleStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const [t, isSet, mailServer] = await Promise.all([
    getTranslations('setup.people.noMailServer'),
    isSetupStepSet(appContext, actor, 'people'),
    getSmtpSettings(appContext, actor),
  ]);
  const canInvite = !isMailServerMissing(mailServer);
  return (
    <>
      <SetupStepHeader step="people" />
      {!canInvite && (
        <Banner
          label={t('title')}
          icon={MailWarning}
          tone="warning"
          title={t('title')}
          description={t('description')}
          actions={
            <Button asChild size="sm">
              <Link href={setupPath('email')}>{t('action')}</Link>
            </Button>
          }
        />
      )}
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={setupPath('people')}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <StaffCard actor={actor} canInvite={canInvite} />
        <CompanyCard actor={actor} canInvite={canInvite} />
      </RecentConfirmationProvider>
      <PassStepForm step="people" isSet={isSet} />
    </>
  );
}

/** The eighth step's page. The dialogs' and the form's text comes with it. */
export default function SetupPeoplePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions', 'people', 'admin.addCompany.form']}>
        <PeopleStep />
      </ClientMessages>
    </Suspense>
  );
}
