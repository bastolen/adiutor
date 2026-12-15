/**
 * @file Heading of the Reports pages, rendered by their layout
 * (`layout.tsx`), so it stays while the tabs change: Requests always, SLAs
 * once there is an SLA, Hours while the viewer gets the hours report.
 */
import { useTranslations } from 'next-intl';

import PageHeader from '@/components/ui/page-header';
import SegmentTabNav from '@/components/ui/segment-tab-nav';

/**
 * Props for {@link ReportsHeader}.
 */
interface ReportsHeaderProps {
  /** Whether Adiutor has any SLA (`slasInUse`), which adds the SLAs tab. */
  showsSlas: boolean;
  /** Whether the viewer gets the hours report (while logging time is on), which adds its tab. */
  showsHours: boolean;
}

// i18n-check doesn't follow `descriptionKey`, so these name the keys it gives:
// i18n-check t('admin.reports.description')
// i18n-check t('admin.reports.descriptionWithSlas')
// i18n-check t('admin.reports.descriptionWithHours')
// i18n-check t('admin.reports.descriptionWithSlasAndHours')

/**
 * The heading's description: one whole sentence for each combination of the
 * tabs there are, so each language words it as a whole.
 *
 * @param showsSlas - Whether there is an SLAs tab.
 * @param showsHours - Whether there is an Hours tab.
 * @returns The message's key.
 */
function descriptionKey(showsSlas: boolean, showsHours: boolean) {
  if (showsSlas) {
    return showsHours ? 'descriptionWithSlasAndHours' : 'descriptionWithSlas';
  }
  return showsHours ? 'descriptionWithHours' : 'description';
}

/**
 * The "Reports" heading, with a tab for the Requests report first, one for
 * the SLA report once there is an SLA, and one for the hours report while the
 * viewer gets it.
 * Its text comes from `admin.reports`.
 *
 * @param props - Component props.
 * @param props.showsSlas - Whether there is an SLA, for the SLAs tab.
 * @param props.showsHours - Whether the viewer gets the hours report.
 */
export default function ReportsHeader({ showsSlas, showsHours }: ReportsHeaderProps) {
  const t = useTranslations('admin.reports');
  return (
    <PageHeader title={t('title')} description={t(descriptionKey(showsSlas, showsHours))}>
      <SegmentTabNav
        label={t('tabsLabel')}
        items={[
          { href: '/admin/reports', label: t('requestsTab'), segment: null },
          ...(showsSlas
            ? [{ href: '/admin/reports/slas', label: t('slasTab'), segment: 'slas' }]
            : []),
          ...(showsHours
            ? [{ href: '/admin/reports/hours', label: t('hoursTab'), segment: 'hours' }]
            : []),
        ]}
      />
    </PageHeader>
  );
}
