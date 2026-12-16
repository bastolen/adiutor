/**
 * @file Layout shared by the sign-in and password pages. After a sign-out
 * it also clears the browser's cache in the background (decision 0087).
 */
import ClearCacheAfterSignOut from '@/components/auth/clear-cache-after-sign-out';
import AuthLayout from '@/components/layout/auth-layout';

/**
 * Shows the page in the public layout (form column and brand panel), and
 * clears the cache when the tab just signed out.
 */
export default function AuthPagesLayout({ children }: LayoutProps<'/auth'>) {
  return (
    <AuthLayout>
      <ClearCacheAfterSignOut />
      {children}
    </AuthLayout>
  );
}
