/**
 * @file The "by email" mark after the time of a request, a reply or a note
 * that came by email (`ENTRY_VIA`, decision 0072): a reply to an email about
 * the request, or a mail that raised it. Every reader sees it. Rendered on
 * the server, with its text from the `requests` catalogue (`detail.viaEmail`).
 */
import { Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';

/**
 * "· by email", with a mail icon, for a line of a request's people and times.
 */
export default function ViaEmailMark() {
  const t = useTranslations('requests.detail');
  return (
    <>
      <span aria-hidden="true">·</span>
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Mail aria-hidden="true" className="size-3.5 shrink-0" />
        {t('viaEmail')}
      </span>
    </>
  );
}
