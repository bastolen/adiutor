/**
 * @file The guided setup's navigation: a fixed sidebar with its steps on
 * large screens, and a top bar with a "Steps" button that opens them in a
 * side sheet on small ones, like the app's own navigation.
 */
'use client';

import { ListChecks } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import Logo from '@/components/brand/logo';
import PoweredBy from '@/components/layout/powered-by';
import PreferencesMenu from '@/components/layout/preferences-menu';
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

import AccountMenu from '../(app)/account-menu';

/** The groups of steps, in the order the list shows them. */
const GROUPS: readonly SetupStepGroup[] = ['required', 'optional', 'finish'];

/** The Admin as their account menu shows them, to themselves only. */
interface SignedInAdmin {
  /** Their name. */
  name: string;
  /** Their email address. */
  email: string;
  /** Their picture's address, or `null` for their initials. */
  picture: string | null;
  /** Whether a staff member is signed in as them. */
  signedInAs: boolean;
}

/** Props for {@link SetupNavigation}. */
interface SetupNavigationProps {
  /** Every step with its state, in order (`setupSteps`). */
  steps: readonly SetupStep[];
  /** The signed-in Admin, or `null` on a fresh install, before anyone has an account. */
  admin: SignedInAdmin | null;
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
 * The logo, the steps, and at the foot which version runs and the app's own
 * account menu, as in the app's navigation, used in both the sidebar and the
 * sheet. Before there's an account, the theme and language button is there
 * instead. The sheet also has Finish later, which is beside the step's
 * heading on large screens (`SetupStepHeader`), once every required step is
 * done and until the last page, which has its own way to the dashboard.
 */
function SetupPanel({
  steps,
  admin,
  build,
  onNavigate = undefined,
}: SetupNavigationProps & { onNavigate?: () => void }) {
  const t = useTranslations('setup.navigation');
  const tSteps = useTranslations('setup.steps');
  const pathname = usePathname();
  const mayLeave = areRequiredStepsDone(steps);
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
        {onNavigate && mayLeave && pathname !== SETUP_DONE_PATH && (
          <Button asChild variant="secondary" className="w-full">
            <Link href={DEFAULT_SIGNED_IN_PATH} onClick={onNavigate}>
              {t('finishLater')}
            </Link>
          </Button>
        )}
        {admin === null && <PreferencesMenu className="mx-1" inline />}
        <PoweredBy className="px-1.5" build={build} />
        {admin !== null && (
          <AccountMenu
            name={admin.name}
            email={admin.email}
            picture={admin.picture}
            signedInAs={admin.signedInAs}
            onNavigate={onNavigate}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The navigation. On large screens it's a fixed sidebar. On small screens, a
 * top bar with a "Steps" button opens it in a side `Sheet`: focus stays
 * inside while it's open, Escape closes it (focus goes back to the button),
 * and choosing a step closes it, also "Account settings" in its account menu.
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
