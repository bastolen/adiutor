/**
 * @file "Powered by Adiutor" (decision 0050): the one line that still names
 * Adiutor once the staff have a name of their own, at the bottom of the
 * signed-out pages and of the app's sidebar. In the sidebar it also tells
 * staff Admins which build runs (decision 0067), whatever the staff's name:
 * a release by its version, a development build by its commit. A client
 * component, so its text comes from the root provider and the staff's name
 * from the root layout (`useStaffName`), as it sits in a page's static shell
 * (docs/i18n.md).
 */
'use client';

import { useTranslations } from 'next-intl';

import { useStaffName } from '@/components/brand/staff-name';
import { poweredByShown } from '@/lib/branding';
import type { BuildInfo } from '@/lib/build-info';
import cn from '@/lib/cn';

/** Props for {@link PoweredBy}. */
interface PoweredByProps {
  /** Classes for its place in the layout. */
  className?: string;
  /**
   * Which build runs, for a staff Admin (`buildInfoFor` in
   * `src/server/build-info.ts`); `null` for everyone else, and on the
   * signed-out pages.
   */
  build?: BuildInfo | null;
}

/**
 * A small line of secondary text saying the app is Adiutor; nothing while
 * the staff's name is Adiutor's own, where it would only repeat it. With
 * `build`, it adds the version of a release ("Powered by Adiutor 0.6.0") or
 * the commit of a development build ("Powered by Adiutor d1af0a4"), and
 * shows while the name is Adiutor's own too ("Adiutor 0.6.0"). That line
 * is marked `data-build-info`, so the README's and website's pictures leave
 * it out.
 *
 * @param props - Component props.
 * @param props.className - Classes for its place in the layout.
 * @param props.build - Which build runs, for a staff Admin; `null` otherwise.
 */
export default function PoweredBy({ className = '', build = null }: PoweredByProps) {
  const t = useTranslations('common');
  const ownName = poweredByShown(useStaffName());
  const classes = cn('text-xs text-muted-foreground', className);
  if (build !== null) {
    const values = { build: 'commit' in build ? build.commit : build.version };
    return (
      <p data-build-info="" className={cn(classes, 'wrap-anywhere')}>
        {ownName ? t('poweredByBuild', values) : t('adiutorBuild', values)}
      </p>
    );
  }
  if (!ownName) {
    return null;
  }
  return <p className={classes}>{t('poweredBy')}</p>;
}
