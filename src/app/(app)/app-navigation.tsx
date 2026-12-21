/**
 * @file The signed-in app's navigation: a fixed sidebar on large screens, and
 * a top bar with a slide-over menu on small screens.
 */
'use client';

import { Menu } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import Logo from '@/components/brand/logo';
import PoweredBy from '@/components/layout/powered-by';
import Button from '@/components/ui/button';
import Sheet from '@/components/ui/sheet';
import { focusRing } from '@/components/ui/styles';
import { useTransientState } from '@/components/ui/use-transient-state';
import type { BuildInfo } from '@/lib/build-info';

import AccountMenu from './account-menu';
import NavLinks from './nav-links';
import type { StaffSectionKey } from './staff-sections';

/**
 * Props for {@link AppNavigation}.
 */
interface AppNavigationProps {
  /** The signed-in user's name. */
  name: string;
  /** Their email address. */
  email: string;
  /**
   * The staff sections they get (`loadSections`), linked last. Company users
   * have none.
   */
  sections: StaffSectionKey[];
  /** Whether they get the Requests section, after the dashboard (`showsRequests`). */
  requests: boolean;
  /** Whether they get the Projects section, after Requests (`showsProjects`). */
  projects: boolean;
  /** Whether they get My tasks, after Projects (`showsMyTasks`). */
  myTasks: boolean;
  /** Whether a staff member is signed in as this user (the account menu says so). */
  signedInAs: boolean;
  /** Their picture's address, or `null` for their initials. */
  picture: string | null;
  /** Which version runs, for a staff Admin (`buildInfoFor`); `null` for everyone else. */
  build: BuildInfo | null;
}

/**
 * Logo, main navigation, "Powered by Adiutor" (once the staff have a name of
 * their own, `PoweredBy`, with which build runs for a staff Admin) and account
 * menu, used in both the sidebar and the mobile menu.
 */
function NavigationPanel({
  name,
  email,
  sections,
  requests,
  projects,
  myTasks,
  signedInAs,
  picture,
  build,
  onNavigate = undefined,
}: AppNavigationProps & { onNavigate?: () => void }) {
  const t = useTranslations('navigation');
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link
        href="/dashboard"
        aria-label={t('dashboardLink')}
        onClick={onNavigate}
        className={`inline-flex w-fit rounded-md px-1.5 py-1 ${focusRing}`}
      >
        <Logo height={26} />
      </Link>
      <nav aria-label={t('main')} className="flex-1">
        <NavLinks
          sections={sections}
          requests={requests}
          projects={projects}
          myTasks={myTasks}
          onNavigate={onNavigate}
        />
      </nav>
      <PoweredBy className="px-1.5" build={build} />
      <AccountMenu
        name={name}
        email={email}
        signedInAs={signedInAs}
        picture={picture}
        onNavigate={onNavigate}
      />
    </div>
  );
}

/**
 * The navigation. On large screens it's a fixed sidebar. On small screens, a
 * top bar with a menu button opens it in a side `Sheet`: focus stays inside
 * while it's open, Escape closes it (focus goes back to the menu button), and
 * choosing a link closes it, also "Account settings" in its account menu.
 */
export default function AppNavigation({
  name,
  email,
  sections,
  requests,
  projects,
  myTasks,
  signedInAs,
  picture,
  build,
}: AppNavigationProps) {
  const t = useTranslations('navigation');
  const [open, setOpen] = useTransientState(false);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-border bg-surface lg:block">
        <NavigationPanel
          name={name}
          email={email}
          sections={sections}
          requests={requests}
          projects={projects}
          myTasks={myTasks}
          signedInAs={signedInAs}
          picture={picture}
          build={build}
        />
      </aside>

      {/* Its height (`h-14`) is part of the page's `scroll-padding-top` (`--sticky-top` in globals.css). */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-surface/90 px-4 backdrop-blur-sm lg:hidden">
        <Link
          href="/dashboard"
          aria-label={t('dashboardLink')}
          className={`rounded-md ${focusRing}`}
        >
          <Logo height={24} />
        </Link>
        <Sheet
          open={open}
          onOpenChange={setOpen}
          trigger={
            <Button variant="ghost" size="sm" aria-label={t('openMenu')}>
              <Menu aria-hidden="true" />
            </Button>
          }
          title={t('menu')}
          description={t('menuDescription')}
          closeLabel={t('closeMenu')}
        >
          <NavigationPanel
            name={name}
            email={email}
            sections={sections}
            requests={requests}
            projects={projects}
            myTasks={myTasks}
            signedInAs={signedInAs}
            picture={picture}
            build={build}
            onNavigate={() => setOpen(false)}
          />
        </Sheet>
      </header>
    </>
  );
}
