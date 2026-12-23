/**
 * @file Layout of the setup's steps after the first, for the signed-in Admin:
 * adds the toasts the signed-in app reports results with, and what the app's
 * own layout says after coming back from GitHub, Google or Microsoft. The first step has
 * none of it, like the other signed-out pages.
 */
import type { ReactNode } from 'react';

import ProviderStepUpNotice from '@/components/auth/provider-step-up-notice';
import { Toaster } from '@/components/ui/toast';

import ProviderLinkedNotice from '../../(app)/provider-linked-notice';

/**
 * The step under any notice about a provider, with the toasts beside it.
 *
 * @param props - Component props.
 * @param props.children - The step.
 */
export default function SignedInSetupLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* After "Confirm with GitHub" didn't count: the step-up page came back here. */}
      <ProviderStepUpNotice />
      <ProviderLinkedNotice />
      {children}
      <Toaster />
    </>
  );
}
