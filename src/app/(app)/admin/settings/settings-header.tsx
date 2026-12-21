/**
 * @file Heading and tabs of the Settings pages, rendered by their layout
 * (`layout.tsx`), so they stay while the tabs change.
 */
import { ListChecks } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import PageHeader from '@/components/ui/page-header';
import SegmentTabNav from '@/components/ui/segment-tab-nav';
import { setupPath } from '@/lib/setup';

/**
 * The "Settings" heading, with a tab for each of its pages (decision 0083):
 * General (how users see the staff, and the branding), Staff (the staff,
 * their invitations and invite links), Requests (how they're numbered, and
 * the types, fields, tags and replies used with them), SLAs (with the
 * business hours and closed days they're counted with) and Integrations
 * (how other systems work with Adiutor: the webhooks, whose pages keep
 * Integrations current, and the API).
 * Every tab is for staff Admins, who are the only ones to see the settings,
 * so none is left out. Beside the heading, on every tab, "Setup guide" opens
 * the guided setup at the step that's left, or at its Basics (decision 0097,
 * `/setup` finds it). Its text comes from `admin.settings`.
 */
export default function SettingsHeader() {
  const t = useTranslations('admin.settings');
  return (
    <PageHeader
      title={t('title')}
      description={t('description')}
      textRoom="wide"
      actions={
        <Button asChild variant="secondary">
          <Link href={setupPath('account')}>
            <ListChecks aria-hidden="true" />
            {t('setupGuide')}
          </Link>
        </Button>
      }
    >
      <SegmentTabNav
        label={t('sections')}
        items={[
          { href: '/admin/settings', label: t('tabs.general'), segment: null },
          { href: '/admin/settings/staff', label: t('tabs.staff'), segment: 'staff' },
          { href: '/admin/settings/requests', label: t('tabs.requests'), segment: 'requests' },
          { href: '/admin/settings/slas', label: t('tabs.slas'), segment: 'slas' },
          {
            href: '/admin/settings/integrations',
            label: t('tabs.integrations'),
            segment: 'integrations',
            // A webhook's page, from the list on this tab.
            alsoOn: ['webhooks'],
          },
        ]}
      />
    </PageHeader>
  );
}
