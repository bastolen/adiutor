/**
 * @file The Preferences tab of the account, served at `/account/preferences`,
 * as cards of rows (decision 0083): the user's language (one of the languages
 * that are on, or Default; only when there's more than one to choose from)
 * their time zone and their time format, then an Emails card with whether they get emails about
 * requests, for the staff who work on requests, emails about new ones, and,
 * while logging time is on, for the staff who keep reserved hours and the
 * Admins of a company with a bundle, emails about reserved hours, and, for
 * the staff who work on requests, their own saved replies (decision 0074).
 * Changing one of those three loads the page afresh at its card
 * (`#language-and-time`), saying it's saved; the footers of those emails link
 * to the Emails card (`#emails`). A staff member signed in as the user sees it
 * read-only, with a note.
 */
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import LanguageFlag from '@/components/language/language-flag';
import { FollowDefaultIcon } from '@/components/language/language-options';
import Card from '@/components/ui/card';
import SettingChoice from '@/components/ui/setting-choice';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import { personalDataShown } from '@/lib/authz/impersonation';
import { exampleTime } from '@/lib/format';
import ClientMessages from '@/lib/i18n/client-messages';
import { FOLLOW_DEFAULT, LOCALE_NAMES } from '@/lib/i18n/locales';
import { clockOf, TIME_FORMATS } from '@/lib/i18n/time-formats';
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
import { ownTimeFormat } from '@/server/people/own-time-format';
import { ownTimeZone } from '@/server/people/own-time-zone';
import { ownNewRequestEmails, ownRequestEmails } from '@/server/people/request-emails';
import { ownTaskEmails } from '@/server/people/task-emails';
import { listOwnSavedReplies } from '@/server/requests';

import SavedRepliesCard from '../../_requests/saved-replies-card';
import { type AccountParams } from '../account-messages';
import { LANGUAGE_AND_TIME_SECTION, TIME_FORMAT_SAVED_PATH } from '../account-sections';
import { saveTimeFormatAction } from '../actions';
import SignedInAsNote from '../signed-in-as-note';
import EmailsCard from './emails-card';
import LanguageDialog from './language-dialog';
import TimeZoneDialog from './time-zone-dialog';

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
 * @param props.searchParams - Query parameters; set after saving the language, time zone or
 *   time format, and
 *   the state of the saved replies' table.
 */
async function Preferences({
  searchParams,
}: {
  searchParams: Promise<AccountParams & SearchParams>;
}) {
  const actor = await getActor({ allowMissingMfa: true });
  const [
    params,
    language,
    zone,
    clock,
    requestEmails,
    newRequestEmails,
    taskEmails,
    hoursEmails,
    t,
    locale,
  ] = await Promise.all([
    searchParams,
    ownLanguage(appContext, actor),
    ownTimeZone(appContext, actor),
    ownTimeFormat(appContext, actor),
    ownRequestEmails(appContext, actor),
    ownNewRequestEmails(appContext, actor),
    ownTaskEmails(appContext, actor),
    ownHoursEmails(appContext, actor),
    getTranslations('account'),
    getLocale(),
  ]);
  const timeZone = zone.timeZone ?? zone.defaultTimeZone;
  const zones = timeZoneOptions(new Date(), timeZone);
  const zoneLabel = zones.find(({ value }) => value === timeZone)?.label ?? timeZone;
  const oneLanguage = language.offered.length <= 1;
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
      <Card
        // The page loads afresh here after the language, the time zone or the time format changed.
        id={LANGUAGE_AND_TIME_SECTION}
        title={oneLanguage ? t('profile.timeTitle') : t('profile.languageAndTimeTitle')}
        description={t('profile.languageAndTimeDescription')}
        flush
      >
        {params.language === 'saved' && (
          <ToastOnArrival message={t('profile.languageSaved')} param="language" />
        )}
        {params.timeZone === 'saved' && (
          <ToastOnArrival message={t('profile.timeZoneSaved')} param="timeZone" />
        )}
        {params.timeFormat === 'saved' && (
          <ToastOnArrival message={t('profile.timeFormatSaved')} param="timeFormat" />
        )}
        <SettingList>
          {/* With only one language offered there's nothing to choose. */}
          {!oneLanguage && (
            <SettingRow
              name={t('profile.languageTitle')}
              value={
                language.choice === FOLLOW_DEFAULT ? (
                  <span className="inline-flex items-center gap-2">
                    <FollowDefaultIcon />
                    <span>
                      {t('profile.languageDefault', {
                        language: LOCALE_NAMES[language.defaultLocale],
                      })}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <LanguageFlag locale={language.choice} />
                    <span lang={language.choice}>{LOCALE_NAMES[language.choice]}</span>
                  </span>
                )
              }
              note={
                language.notOffered
                  ? t('profile.languageNotOffered', { language: LOCALE_NAMES[language.notOffered] })
                  : undefined
              }
            >
              <ClientMessages namespaces={['account']}>
                <LanguageDialog choice={language.choice} defaultLocale={language.defaultLocale} />
              </ClientMessages>
            </SettingRow>
          )}
          <SettingRow name={t('profile.timeZoneTitle')} value={zoneLabel}>
            <ClientMessages namespaces={['account']}>
              <TimeZoneDialog timeZone={timeZone} options={zones} />
            </ClientMessages>
          </SettingRow>
          <SettingChoice
            name={t('profile.timeFormatTitle')}
            field="timeFormat"
            options={TIME_FORMATS.map((format) => ({
              value: format,
              label: t(`profile.timeFormats.${format}`),
              example: exampleTime(locale, format),
            }))}
            current={clock.chosen ?? clockOf(clock.defaultTimeFormat, locale)}
            chosen={clock.chosen !== null}
            notes={{
              followed: t('profile.timeFormatFollows'),
              chosen: t('profile.timeFormatChosen'),
            }}
            reset={{
              value: FOLLOW_DEFAULT,
              label: t('profile.timeFormatReset'),
              fullLabel: t('profile.timeFormatResetNamed'),
            }}
            action={saveTimeFormatAction}
            loadOnSuccess={TIME_FORMAT_SAVED_PATH}
            saved={params.timeFormat === 'saved'}
          />
        </SettingList>
      </Card>
      <EmailsCard
        requestEmails={requestEmails}
        newRequestEmails={newRequestEmails}
        taskEmails={taskEmails}
        hoursEmails={hoursEmails}
      />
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
