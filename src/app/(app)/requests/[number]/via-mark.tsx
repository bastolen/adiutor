/**
 * @file The mark after the time of a request, a reply or a note that wasn't
 * written on Adiutor's pages (`ENTRY_VIA`): "by email" for one that came by
 * email (decision 0072), a reply to an email about the request or a mail
 * that raised it, and "via the API" for one a token made (decision 0082).
 * Every reader sees it. Rendered on the server, with its text from the
 * `requests` catalogue (`detail.viaEmail`, `detail.viaApi`).
 */
import { Code, Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { EntryVia } from '@/lib/requests';

/** The icon of each way. */
const ICONS = { email: Mail, api: Code } as const satisfies Record<EntryVia, typeof Mail>;

/**
 * "· by email" or "· via the API", with its icon, for a line of a request's
 * people and times; nothing for something written on the page.
 *
 * @param props - Props.
 * @param props.via - How it came, or `null` when it was written on the page.
 * @returns The mark, or nothing.
 */
export default function ViaMark({ via }: { via: EntryVia | null }) {
  const t = useTranslations('requests.detail');
  if (via === null) {
    return null;
  }
  const Icon = ICONS[via];
  return (
    <>
      <span aria-hidden="true">·</span>
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        {via === 'email' ? t('viaEmail') : t('viaApi')}
      </span>
    </>
  );
}
