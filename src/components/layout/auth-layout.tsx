/**
 * @file Layout of the public pages (sign-in, password reset, invitations,
 * invite links, setup): the form on the left and, on large screens, a brand
 * panel on the right that shows what Adiutor is for.
 */
import type { ReactNode } from 'react';

import Logo from '@/components/brand/logo';
import { focusRing } from '@/components/ui/styles';

import BrandPanel from './brand-panel';
import HomeLink from './home-link';
import PoweredBy from './powered-by';
import PreferencesMenu from './preferences-menu';
import SkipLink from './skip-link';

/**
 * Props for {@link AuthLayout}.
 */
interface AuthLayoutProps {
  /** The page content (usually a form). */
  children: ReactNode;
}

/**
 * Two columns on large screens: the content in a narrow column, and
 * a decorative brand panel with an example request and the product pitch,
 * written for companies (`BrandPanel`). On small screens, only the content
 * column. These pages have no account menu, so the theme and language button
 * is here, last in tab order: floating in the corner from tablet width, and at
 * the end of the content column below that, next to "Powered by Adiutor" once
 * the staff have a name of their own (`PoweredBy`).
 *
 * The content starts at a fixed distance from the top, which only follows the
 * screen's height, and isn't centred vertically: its heading stays where it
 * is when the content's height changes (another way of signing in, an error,
 * the form taking its placeholder's place).
 *
 * The layout is in each page's static shell, so its text comes from client
 * components that read the root provider (`HomeLink`, `BrandPanel`, `PoweredBy`), never
 * from the request (docs/i18n.md).
 */
export default function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="grid min-h-dvh bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <SkipLink />
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <header>
          <HomeLink className={`inline-flex rounded-md ${focusRing}`}>
            <Logo height={32} priority />
          </HomeLink>
        </header>
        <main
          id="main"
          className="flex flex-1 items-start justify-center py-12 outline-none sm:pt-[clamp(3rem,20vh-6rem,7rem)] sm:pb-8"
        >
          <div className="w-full max-w-sm">{children}</div>
        </main>
        <footer className="flex items-center gap-4">
          <PoweredBy />
          {/* Below tablet width at the end of the form column; from there, in the corner. */}
          <PreferencesMenu className="ml-auto" />
        </footer>
      </div>

      <BrandPanel />
    </div>
  );
}
