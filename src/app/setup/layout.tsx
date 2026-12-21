/**
 * @file Layout of the guided setup (decision 0097): its steps in a sidebar
 * (or, on a phone, behind a button in a top bar), where the app has its
 * navigation, and the step beside it.
 */
import { Suspense } from 'react';

import SkipLink from '@/components/layout/skip-link';

import Navigation from './navigation';

/**
 * Shows a step beside the list of steps. The list reads the session, so it
 * streams in behind a Suspense boundary; its placeholder reserves the same
 * space so nothing jumps.
 */
export default function SetupLayout({ children }: LayoutProps<'/setup'>) {
  return (
    <div className="min-h-dvh bg-background lg:pl-64">
      <SkipLink />
      <Suspense
        fallback={
          <>
            <div className="fixed inset-y-0 left-0 hidden w-64 border-r border-border bg-surface lg:block" />
            <div className="h-14 border-b border-border bg-surface lg:hidden" />
          </>
        }
      >
        <Navigation />
      </Suspense>
      {/* The app's own column (decision 0084). */}
      <main
        id="main"
        className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 outline-none sm:px-6 lg:px-10 lg:py-10"
      >
        {children}
      </main>
    </div>
  );
}
