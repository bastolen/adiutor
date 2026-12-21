/**
 * @file A link from a page to the guide (docs.adiutor.dev), for what a
 * setting needs outside Adiutor, such as an app registered at GitHub.
 */
import { ExternalLink as ExternalLinkIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

import cn from '@/lib/cn';

import { writtenLinkClasses } from './external-link';

/** Where the guide is. */
const GUIDE_URL = 'https://docs.adiutor.dev';

/**
 * "Read the guide", which opens a page of the guide in a new tab, as screen
 * readers hear.
 *
 * @param props - Component props.
 * @param props.path - The page, e.g. `/self-hosting/sign-in-providers/`.
 */
export default function GuideLink({ path }: { path: `/${string}/` }) {
  const t = useTranslations('common');
  return (
    <a
      href={`${GUIDE_URL}${path}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(writtenLinkClasses, 'inline-flex min-h-6 items-center gap-1')}
    >
      {t('readGuide')}
      <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
      <span className="sr-only"> {t('externalLink.newTab')}</span>
    </a>
  );
}
