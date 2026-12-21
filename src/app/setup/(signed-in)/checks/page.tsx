/**
 * @file The guided setup's last step, served at `/setup/checks`: how the
 * server is (its address, the background jobs, the visitor's IP address, the
 * mail server and the file storage), and the button that finishes the setup.
 * It only looks, and nothing on it stops anyone from finishing.
 */
import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import CheckRow from '@/components/ui/check-row';
import GuideLink from '@/components/ui/guide-link';
import RowAction from '@/components/ui/row-action';
import { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import { formatRelative } from '@/lib/format';
import ClientMessages from '@/lib/i18n/client-messages';
import getReaderTimes from '@/lib/i18n/request-times';
import { type CheckName, checkStatuses, type ServerChecks, setupPath } from '@/lib/setup';
import { storagePlace } from '@/lib/storage';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { readServerChecks } from '@/server/setup';

import SetupStepHeader from '../../setup-step-header';
import { checkAgainAction, sendTestEmailAction } from './actions';
import { AddressRow, ChecksBanner } from './address-check';
import FinishForm from './finish-form';

/** Where the mail server is set up: its card on the fourth step. */
const MAIL_CARD = `${setupPath('email')}#setup-email`;

/** Where the storage is set up: its card on the sixth step. */
const STORAGE_CARD = `${setupPath('requests')}#setup-attachments`;

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.checks.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.checks.pageTitle',
);

/**
 * The button of the mail server's row: a test email, or the way to its card
 * while there's none. One the environment names but that can't be read is
 * only fixed there.
 *
 * @param props - Component props.
 * @param props.state - How the mail server is.
 */
async function MailButton({ state }: { state: ServerChecks['mail']['state'] }) {
  const t = await getTranslations('setup.checks');
  if (state === 'fine') {
    return <RowAction action={sendTestEmailAction} label={t('mail.sendTest')} messageBelow />;
  }
  return (
    state === 'missing' && (
      <Button asChild variant="secondary" size="sm">
        <Link href={MAIL_CARD} aria-label={t('mail.setUp')}>
          {t('setUp')}
        </Link>
      </Button>
    )
  );
}

/**
 * The button of the storage's row, to its card: to set it up, or to look at
 * one that can't be reached.
 *
 * @param props - Component props.
 * @param props.state - How the storage is.
 */
async function StorageButton({ state }: { state: ServerChecks['storage']['state'] }) {
  const t = await getTranslations('setup.checks');
  if (state !== 'missing' && state !== 'notSetUp' && state !== 'unreachable') {
    return null;
  }
  const isThere = state === 'unreachable';
  return (
    <Button asChild variant="secondary" size="sm">
      <Link href={STORAGE_CARD} aria-label={isThere ? t('storage.openStep') : t('storage.setUp')}>
        {isThere ? t('openStep') : t('setUp')}
      </Link>
    </Button>
  );
}

/**
 * Reads how the server is and shows it, under how many things need
 * attention, with the button that finishes the setup.
 */
async function ChecksStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const [t, tJobs, tStorage, tTime, locale, timeZone, times, checks] = await Promise.all([
    getTranslations('setup.checks'),
    getTranslations('admin.jobs.tickWarning'),
    getTranslations('admin.settings.attachments.storage'),
    getTranslations('common.relativeTime'),
    getLocale(),
    getTimeZone(),
    getReaderTimes(),
    readServerChecks(appContext, actor),
  ]);
  const { address, jobs, ip, mail, storage, checkedAt } = checks;
  const statuses = checkStatuses(checks);
  /**
   * How long ago something was, e.g. "2 minutes ago".
   *
   * @param date - When it was.
   * @returns The words.
   */
  const ago = (date: Date) => formatRelative(date, locale, timeZone, { justNow: tTime('justNow') });

  /**
   * What a row shows of its status, in its badge.
   *
   * @param name - The checked part.
   * @returns The row's props.
   */
  const row = (name: Exclude<CheckName, 'address'>) => ({
    name: t(`${name}.name`),
    status: statuses[name],
    statusLabel: t(`status.${statuses[name]}`),
  });

  let jobsNote: string;
  if (jobs.state === 'waiting' || jobs.lastTickAt === null) {
    jobsNote = jobs.state === 'waiting' ? t('jobs.waiting') : tJobs('never');
  } else {
    const time = ago(jobs.lastTickAt);
    jobsNote = jobs.state === 'late' ? tJobs('late', { time }) : t('jobs.fine', { time });
  }

  let storageNote: string;
  if (storage.state === 'missing') {
    storageNote = tStorage('none');
  } else if (storage.state === 'off') {
    storageNote = t('storage.off');
  } else {
    storageNote = t(`storage.${storage.state}`, {
      place: storage.view ? storagePlace(storage.view) : '',
    });
  }

  return (
    <>
      <SetupStepHeader step="checks" />
      <ChecksBanner
        origin={address.origin}
        statuses={statuses}
        jobsWaiting={jobs.state === 'waiting'}
      />
      <Card
        id="setup-checks"
        title={t('title')}
        description={t('checked', { time: times.time(checkedAt) })}
        actions={
          <RowAction
            action={checkAgainAction}
            label={t('again')}
            icon={<RefreshCw aria-hidden="true" />}
          />
        }
        flush
      >
        <SettingList>
          <AddressRow address={address} status={statuses.address} />
          <CheckRow
            {...row('jobs')}
            note={
              <>
                {jobsNote} <GuideLink path="/self-hosting/background-jobs/" />
              </>
            }
          />
          <CheckRow
            {...row('ip')}
            note={
              <>
                {t(`ip.${ip.state}`, { address: ip.address })}{' '}
                <GuideLink path="/self-hosting/reverse-proxy/" />
              </>
            }
          />
          <CheckRow
            {...row('mail')}
            note={
              <>
                {t(`mail.${mail.state}`, { host: mail.host, from: mail.from })}{' '}
                <GuideLink path="/self-hosting/email/" />
              </>
            }
          >
            <MailButton state={mail.state} />
          </CheckRow>
          <CheckRow
            {...row('storage')}
            note={
              <>
                {storageNote}{' '}
                {storage.view?.driver === 's3' && <>{t('storage.bucketNotContacted')} </>}
                <GuideLink path="/self-hosting/file-storage/" />
              </>
            }
          >
            <StorageButton state={storage.state} />
          </CheckRow>
        </SettingList>
      </Card>
      <FinishForm />
    </>
  );
}

/** The last step's page. The browser's parts of the check get their text here. */
export default function SetupChecksPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions', 'setup.checks']}>
        <ChecksStep />
      </ClientMessages>
    </Suspense>
  );
}
