/**
 * @file The guided setup's navigation: a fixed sidebar with its steps on
 * large screens, and a top bar with a "Steps" button that opens them in a
 * side sheet on small ones, like the app's own navigation.
 */
'use client';

import { ListChecks, LogOut } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import signOutAndLeave from '@/components/auth/sign-out';
import Logo from '@/components/brand/logo';
import PoweredBy from '@/components/layout/powered-by';
import PreferencesMenu from '@/components/layout/preferences-menu';
import Alert from '@/components/ui/alert';
import Button from '@/components/ui/button';
import Sheet from '@/components/ui/sheet';
import StepNav, { type StepNavItem } from '@/components/ui/step-nav';
import { focusRing } from '@/components/ui/styles';
import { useTransientState } from '@/components/ui/use-transient-state';
import type { BuildInfo } from '@/lib/build-info';
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/redirect';
import {
  areRequiredStepsDone,
  SETUP_DONE_PATH,
  type SetupStep,
  type SetupStepGroup,
  setupPath,
} from '@/lib/setup';

/** The groups of steps, in the order the list shows them. */
const GROUPS: readonly SetupStepGroup[] = ['required', 'optional', 'finish'];

/** Props for {@link SetupNavigation}. */
interface SetupNavigationProps {
  /** Every step with its state, in order (`setupSteps`). */
  steps: readonly SetupStep[];
  /** Whether the Admin is signed in, so they can sign out and, once it's their turn, leave. */
  signedIn: boolean;
  /** Which version runs, for the Admin (`buildInfoFor`); `null` before that. */
  build: BuildInfo | null;
}

/**
 * The logo, which leads to the dashboard once every required step is done.
 *
 * @param props - Component props.
 * @param props.height - The logo's height in pixels.
 * @param props.linked - Whether it's a link.
 * @param props.onNavigate - Called when the link is chosen (closes the sheet).
 */
function SetupLogo({
  height,
  linked,
  onNavigate = undefined,
}: {
  height: number;
  linked: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('common.actions');
  if (!linked) {
    return <Logo height={height} priority />;
  }
  return (
    <Link
      href={DEFAULT_SIGNED_IN_PATH}
      aria-label={t('goToDashboard')}
      onClick={onNavigate}
      className={`inline-flex rounded-md ${focusRing}`}
    >
      <Logo height={height} priority />
    </Link>
  );
}

/**
 * The logo, the steps, and at the foot the theme and language button, Sign
 * out and which version runs, used in both the sidebar and the sheet. The
 * sheet also has Finish later, which is beside the step's heading on large
 * screens (`SetupStepHeader`), once every required step is done and until the last
 * page, which has its own way to the dashboard.
 */
function SetupPanel({
  steps,
  signedIn,
  build,
  onNavigate = undefined,
}: SetupNavigationProps & { onNavigate?: () => void }) {
  const t = useTranslations('setup.navigation');
  const tSteps = useTranslations('setup.steps');
  const tCommon = useTranslations('common');
  const pathname = usePathname();
  const mayLeave = areRequiredStepsDone(steps);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useTransientState(false);
  /**
   * How a step stands, in a word; nothing for one that's simply next.
   *
   * @param step - The step.
   * @returns The word.
   */
  const stateOf = (step: SetupStep) => {
    if (step.state !== 'left') {
      return t(step.state);
    }
    return step.href === null ? t('locked') : '';
  };
  const items = steps.map((step, index): StepNavItem & { group: SetupStepGroup } => {
    const current = pathname === setupPath(step.key);
    return {
      key: step.key,
      group: step.group,
      number: index + 1,
      label: tSteps(`${step.key}.name`),
      href: step.href,
      status: step.state,
      current,
      // The step shown is said to be current, which is enough while it's left to do.
      state: current && step.state === 'left' ? '' : stateOf(step),
    };
  });

  /**
   * Ends the session and loads the sign-in page afresh in every tab
   * (`signOutAndLeave`); when the session didn't end, the message shows.
   */
  const signOut = async () => {
    setSignOutFailed(false);
    setSigningOut(true);
    if (!(await signOutAndLeave())) {
      setSigningOut(false);
      setSignOutFailed(true);
    }
  };

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-4">
      <div className="w-fit px-1.5 py-1">
        <SetupLogo height={26} linked={mayLeave} onNavigate={onNavigate} />
      </div>
      <div className="flex-1">
        <StepNav
          label={t('label')}
          groups={GROUPS.map((group) => ({
            key: group,
            label: t(group),
            steps: items.filter((item) => item.group === group),
          }))}
          onNavigate={onNavigate}
        />
      </div>
      <div className="flex flex-col gap-3">
        <Alert tone="error" alsoToast onDismiss={() => setSignOutFailed(false)}>
          {signOutFailed ? tCommon('signOutFailed') : null}
        </Alert>
        {onNavigate && mayLeave && pathname !== SETUP_DONE_PATH && (
          <Button asChild variant="secondary" className="w-full">
            <Link href={DEFAULT_SIGNED_IN_PATH} onClick={onNavigate}>
              {t('finishLater')}
            </Link>
          </Button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <PreferencesMenu inline />
          {signedIn && (
            <Button variant="ghost" size="sm" loading={signingOut} onClick={signOut}>
              {!signingOut && <LogOut aria-hidden="true" />}
              {t('signOut')}
            </Button>
          )}
        </div>
        <PoweredBy className="px-1.5" build={build} />
      </div>
    </div>
  );
}

/**
 * The navigation. On large screens it's a fixed sidebar. On small screens, a
 * top bar with a "Steps" button opens it in a side `Sheet`: focus stays
 * inside while it's open, Escape closes it (focus goes back to the button),
 * and choosing a step closes it.
 */
export default function SetupNavigation(props: SetupNavigationProps) {
  const t = useTranslations('setup.navigation');
  const [open, setOpen] = useTransientState(false);
  const { steps } = props;

  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-border bg-surface lg:block">
        <SetupPanel {...props} />
      </aside>

      {/* The app's top bar: the same height, which is part of the page's `scroll-padding-top`. */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-surface/90 px-4 backdrop-blur-sm lg:hidden">
        <SetupLogo height={24} linked={areRequiredStepsDone(steps)} />
        <Sheet
          open={open}
          onOpenChange={setOpen}
          trigger={
            <Button variant="secondary" size="sm">
              <ListChecks aria-hidden="true" />
              {t('open')}
            </Button>
          }
          title={t('label')}
          description={t('description')}
          closeLabel={t('close')}
        >
          <SetupPanel {...props} onNavigate={() => setOpen(false)} />
        </Sheet>
      </header>
    </>
  );
}
