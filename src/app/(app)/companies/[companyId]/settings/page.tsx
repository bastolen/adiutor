/**
 * @file Company settings, served at `/companies/[companyId]/settings`:
 * its name and URL name, each a row with its dialog (decision 0083), deactivate or reactivate
 * (staff only) and, once it's deactivated, delete for good (staff Admins, decision 0104). While a
 * deletion is planned, neither is offered: the notice under the header says why and cancels it.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextField from '@/components/ui/text-field';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import ClientMessages from '@/lib/i18n/client-messages';
import { NAME_MAX_LENGTH, SLUG_MAX_LENGTH } from '@/lib/input-rules';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { companyPermissionMetadata } from '@/server/page-metadata';
import { countAccountsOnlyAt, readCompanyDeletion } from '@/server/people/company-deletion';

import { setActiveAction, updateCompanyAction } from './actions';
import DeleteCard from './delete-card';

/**
 * Page metadata: "Settings · <company> · Adiutor" (the company layout adds the
 * rest) for those who may see the page (`company:update`), and the 404 page's title
 * for everyone else, who get the 404 page.
 */
// i18n-check t('companies.settings.title')
export const generateMetadata = companyPermissionMetadata(
  'company:update',
  'companies.settings.title',
);

/**
 * Shows the settings the user may change. Its text comes from the
 * `companies` namespace. Each dialog saves only its own value, so it never puts
 * back what a colleague changed meanwhile, and sends the address the page has,
 * which the page leaves when the company has moved.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the company's ID or URL name.
 * @param props.searchParams - Query parameters: `saved=1` after a new URL name moved the page here.
 */
async function Settings({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('companies.settings'),
  ]);
  const { company, permissions, actor } = await requireCompanyAccess(companyId, 'company:update');
  const deactivated = company.deactivatedAt !== null;
  // Set by the redirect after a new URL name; not part of any link on this page.
  const saved = searchParam(query.saved) === '1';
  const planned = deactivated ? await readCompanyDeletion(appContext, actor, company.id) : null;
  const mayDelete = deactivated && !planned && permissions.has('company:delete');
  const onlyHere = mayDelete ? await countAccountsOnlyAt(appContext, actor, company.id) : 0;

  return (
    <>
      {saved && <ToastOnArrival message={t('saved')} param="saved" />}
      <Card title={t('details.title')} description={t('details.description')} flush>
        <SettingList>
          <SettingRow name={t('form.name')} value={company.name}>
            <SettingDialog
              name={t('form.name')}
              description={t('form.nameDescription')}
              action={updateCompanyAction}
              saveLabel={t('form.saveName')}
            >
              <input type="hidden" name="companyId" value={company.id} />
              <input type="hidden" name="address" value={company.slug} />
              <TextField
                label={t('form.name')}
                name="name"
                maxLength={NAME_MAX_LENGTH}
                defaultValue={company.name}
                autoComplete="organization"
                required
              />
            </SettingDialog>
          </SettingRow>
          <SettingRow
            name={t('form.slug')}
            value={company.slug}
            note={t('form.slugNote', { slug: company.slug })}
          >
            <SettingDialog
              name={t('form.slug')}
              description={t('form.slugDescription')}
              action={updateCompanyAction}
              saveLabel={t('form.saveSlug')}
            >
              <input type="hidden" name="companyId" value={company.id} />
              <input type="hidden" name="address" value={company.slug} />
              <TextField
                label={t('form.slug')}
                name="slug"
                maxLength={SLUG_MAX_LENGTH}
                defaultValue={company.slug}
                description={t('form.slugHint')}
                autoComplete="off"
                spellCheck={false}
                required
              />
            </SettingDialog>
          </SettingRow>
        </SettingList>
      </Card>
      {permissions.has('company:deactivate') && !planned && (
        <Card
          title={t('danger.title')}
          tone={deactivated ? 'default' : 'danger'}
          description={
            deactivated ? t('danger.deactivatedDescription') : t('danger.activeDescription')
          }
        >
          <div>
            <RowAction
              action={setActiveAction}
              fields={{ companyId: company.id, active: String(deactivated) }}
              label={deactivated ? t('danger.reactivate.label') : t('danger.deactivate.label')}
              variant={deactivated ? 'secondary' : 'danger'}
              confirm={
                deactivated
                  ? {
                      title: t('danger.reactivate.title', { company: company.name }),
                      description: t('danger.reactivate.description'),
                      confirmLabel: t('danger.reactivate.confirm'),
                    }
                  : {
                      title: t('danger.deactivate.title', { company: company.name }),
                      description: t('danger.activeDescription'),
                      confirmLabel: t('danger.deactivate.confirm'),
                    }
              }
            />
          </div>
        </Card>
      )}
      {mayDelete && (
        <ClientMessages namespaces={['companies.settings.deletion']}>
          <RecentConfirmationProvider
            required={actor.canConfirmSessions}
            // Each control adds its card's anchor.
            returnTo={`/companies/${encodeURIComponent(company.slug)}/settings`}
            {...confirmationWindow(actor.mfaConfirmedUntil)}
          >
            <DeleteCard
              company={{ id: company.id, slug: company.slug, name: company.name }}
              onlyHere={onlyHere}
            />
          </RecentConfirmationProvider>
        </ClientMessages>
      )}
    </>
  );
}

/**
 * The company settings page.
 */
export default function SettingsPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/settings'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <Settings params={params} searchParams={searchParams} />
    </Suspense>
  );
}
