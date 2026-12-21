/**
 * @file The page after the guided setup's last step, served at `/setup/done`:
 * that the setup is finished, with the steps that were skipped to pick up
 * later. Before it's finished, it leads to the step that's next.
 */
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import StepHeader from '@/components/ui/step-header';
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/redirect';
import { nextSetupPath, OPTIONAL_STEP_KEYS, setupPath } from '@/lib/setup';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { requestStaffName } from '@/server/branding';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { readSetupGuide, setupProgressOf } from '@/server/setup';

/**
 * Page metadata: "Setup finished" for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.done.title')
export const generateMetadata = globalPermissionMetadata('staff:manage', 'setup.done.title');

/**
 * Says the setup is finished, with each step that was skipped and the ways
 * on. An installation without a guided setup has nothing skipped.
 */
async function SetupDone() {
  const actor = await requireGlobalPermission('staff:manage');
  const guide = await readSetupGuide(appContext.db);
  if (guide && !guide.finishedAt) {
    redirect(nextSetupPath(setupProgressOf(actor, guide)));
  }
  const [t, tSteps, staff] = await Promise.all([
    getTranslations('setup.done'),
    getTranslations('setup.steps'),
    requestStaffName(),
  ]);
  const skipped = OPTIONAL_STEP_KEYS.filter((step) => guide?.steps[step] === 'skipped');
  return (
    <>
      <StepHeader position={t('title')} title={t('heading', { staff })} intro={t('intro')} />
      {skipped.length > 0 && (
        <Card title={t('skipped.title')} description={t('skipped.description')} flush>
          <SettingList>
            {skipped.map((step) => {
              const name = tSteps(`${step}.name`);
              return (
                <SettingRow
                  key={step}
                  name={name}
                  value={<span className="text-muted-foreground">{tSteps(`${step}.summary`)}</span>}
                >
                  <Button asChild variant="secondary" size="sm">
                    <Link href={setupPath(step)} aria-label={t('openStepNamed', { step: name })}>
                      {t('openStep')}
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </SettingRow>
              );
            })}
          </SettingList>
        </Card>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild className="max-sm:w-full">
          <Link href={DEFAULT_SIGNED_IN_PATH}>
            {t('dashboard')}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
        <Button asChild variant="secondary" className="max-sm:w-full">
          <Link href="/admin/settings">{t('settings')}</Link>
        </Button>
      </div>
    </>
  );
}

/** The page: it reads the session, so it streams in. */
export default function SetupDonePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SetupDone />
    </Suspense>
  );
}
