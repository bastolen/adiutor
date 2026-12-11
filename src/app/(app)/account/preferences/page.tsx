/**
 * @file The Preferences tab of the account, served at `/account/preferences`:
 * the user's language (one of the languages that are on, or Default; only
 * when there's more than one to choose from), their time zone, whether they
 * get emails about requests, for the staff who work on requests, emails
 * about new ones, and, while logging time is on, for the staff who keep
 * reserved hours and the Admins of a company with a bundle, emails about
 * reserved hours, and, for the staff who work on requests, their own saved
 * replies (decision 0074). Changing the language or the time zone reloads the page at
 * its card (`#language`, `#time-zone`), saying it's saved; the footers of
 * those emails link to their cards (`#request-emails`, `#new-request-emails`,
 * `#hours-emails`).
 * A staff member signed in as the user sees it read-only, with a note.
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Card from '@/components/ui/card';
import { PageSkeleton } from '@/components/ui/skeleton';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import { personalDataShown } from '@/lib/authz/impersonation';
import ClientMessages from '@/lib/i18n/client-messages';
import { timeZoneOptions } from '@/lib/i18n/time-zones';
import { mayUseSavedReplies } from '@/lib/requests';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { OWN_SAVED_REPLIES_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { getActor, getStaffPermissionsInCompanies } from '@/server/authz';
import { ownHoursEmails } from '@/server/people/hours-emails';
import { ownLanguage } from '@/server/people/own-locale';
import { ownTimeZone } from '@/server/people/own-time-zone';
import { ownNewRequestEmails, ownRequestEmails } from '@/server/people/request-emails';
import { listOwnSavedReplies } from '@/server/requests';

import SavedRepliesCard from '../../_requests/saved-replies-card';
import { type AccountParams, LANGUAGE_SECTION, TIME_ZONE_SECTION } from '../account-messages';
import SignedInAsNote from '../signed-in-as-note';
import HoursEmailsCard from './hours-emails-card';
import LanguageForm from './language-form';
import NewRequestEmailsCard from './new-request-emails-card';
import RequestEmailsCard from './request-emails-card';
import TimeZoneForm from './time-zone-form';

/**
 * Page metadata: "Preferences · Account", in the request's language.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('preferences.title') };
}

/**
 * Loads the user's preferences and shows them.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters; set after saving the language or time zone, and
 *   the state of the saved replies' table.
 */
async function Preferences({
  searchParams,
}: {
  searchParams: Promise<AccountParams & SearchParams>;
}) {
  const actor = await getActor({ allowMissingMfa: true });
  const [params, language, zone, requestEmails, newRequestEmails, hoursEmails, t] =
    await Promise.all([
      searchParams,
      ownLanguage(appContext, actor),
      ownTimeZone(appContext, actor),
      ownRequestEmails(appContext, actor),
      ownNewRequestEmails(appContext, actor),
      ownHoursEmails(appContext, actor),
      getTranslations('account'),
    ]);
  const timeZone = zone.timeZone ?? zone.defaultTimeZone;
  // Only the staff member's own: a staff member signed in as them never sees their replies.
  const keepsReplies =
    !actor.signedInAs && mayUseSavedReplies(getStaffPermissionsInCompanies(actor));
  const repliesRequested = parseTableState(OWN_SAVED_REPLIES_TABLE, params);
  const [replies, tTables] = keepsReplies
    ? await Promise.all([
        listOwnSavedReplies(appContext, actor, repliesRequested),
        getTranslations('tables'),
      ])
    : [null, null];

  return (
    <>
      {actor.signedInAs && <SignedInAsNote actor={actor} shown={personalDataShown(actor)} />}
      {/* With only one language offered there's nothing to choose. */}
      {language.offered.length > 1 && (
        <Card
          // The page reloads here after the language changed.
          id={LANGUAGE_SECTION}
          title={t('profile.languageTitle')}
          description={t('profile.languageDescription')}
        >
          {params.language === 'saved' && (
            <ToastOnArrival message={t('profile.languageSaved')} param="language" />
          )}
          <ClientMessages namespaces={['account']}>
            <LanguageForm
              choice={language.choice}
              defaultLocale={language.defaultLocale}
              notOffered={language.notOffered}
            />
          </ClientMessages>
        </Card>
      )}
      <Card
        // The page reloads here after the time zone changed.
        id={TIME_ZONE_SECTION}
        title={t('profile.timeZoneTitle')}
        description={t('profile.timeZoneDescription')}
      >
        {params.timeZone === 'saved' && (
          <ToastOnArrival message={t('profile.timeZoneSaved')} param="timeZone" />
        )}
        <ClientMessages namespaces={['account']}>
          <TimeZoneForm timeZone={timeZone} options={timeZoneOptions(new Date(), timeZone)} />
        </ClientMessages>
      </Card>
      <RequestEmailsCard on={requestEmails} />
      {/* Only the staff who work on requests choose it (`null` for everyone else). */}
      {newRequestEmails !== null && <NewRequestEmailsCard on={newRequestEmails} />}
      {/* The staff who keep reserved hours, and the Admins of a company with a bundle. */}
      {hoursEmails && <HoursEmailsCard audience={hoursEmails.audience} on={hoursEmails.on} />}
      {replies && tTables && (
        <ClientMessages namespaces={['requests.savedReplies']}>
          <SavedRepliesCard
            shared={false}
            replies={replies}
            table={createPageUrl('/account/preferences', {}, tTables).table(
              OWN_SAVED_REPLIES_TABLE,
              { ...repliesRequested, page: replies.page },
            )}
          />
        </ClientMessages>
      )}
    </>
  );
}

/**
 * The Preferences tab of the account.
 */
export default function PreferencesPage({ searchParams }: PageProps<'/account/preferences'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <Preferences searchParams={searchParams} />
    </Suspense>
  );
}
