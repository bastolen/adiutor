/**
 * @file Heading of the Reports pages, rendered by their layout
 * (`layout.tsx`), so it stays while the tabs change.
 */
import { useTranslations } from 'next-intl';

import PageHeader from '@/components/ui/page-header';
import SegmentTabNav from '@/components/ui/segment-tab-nav';

/**
 * Props for {@link ReportsHeader}.
 */
interface ReportsHeaderProps {
  /** Whether the viewer gets the hours report (while logging time is on), which adds its tab. */
  showsHours: boolean;
}

/**
 * The "Reports" heading, with a tab for the SLA report and one for the
 * Requests report, and one for the hours report while the viewer gets it.
 * Its text comes from `admin.reports`.
 *
 * @param props - Component props.
 * @param props.showsHours - Whether the viewer gets the hours report.
 */
export default function ReportsHeader({ showsHours }: ReportsHeaderProps) {
  const t = useTranslations('admin.reports');
  return (
    <PageHeader
      title={t('title')}
      description={showsHours ? t('descriptionWithHours') : t('description')}
    >
      <SegmentTabNav
        label={t('tabsLabel')}
        items={[
          { href: '/admin/reports', label: t('slasTab'), segment: null },
          { href: '/admin/reports/requests', label: t('requestsTab'), segment: 'requests' },
          ...(showsHours
            ? [{ href: '/admin/reports/hours', label: t('hoursTab'), segment: 'hours' }]
            : []),
        ]}
      />
    </PageHeader>
  );
}
