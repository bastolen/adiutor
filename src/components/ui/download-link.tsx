/**
 * @file A link that downloads a file Adiutor makes, such as a CSV file of a
 * report, styled as a standalone text link with a download icon.
 */
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';

import cn from '@/lib/cn';

import { textLinkClasses } from './text-link';

/**
 * Props for {@link DownloadLink}.
 */
interface DownloadLinkProps {
  /** The address of the file: a route that serves it as a download. */
  href: string;
  /** What the link says, naming the file. */
  children: ReactNode;
  /**
   * Whether the route may send the reader to a page instead (to confirm it's
   * them first), which the browser then opens; otherwise it would save that
   * page as the file. The route must name its file as a download itself.
   */
  mayLeave?: boolean;
}

/**
 * A plain `<a download>`, never a Next.js `Link`: Next.js would fetch the
 * file's route ahead of a click (prefetching) and treat a click as moving to
 * another page. The browser keeps the page and saves the file under the
 * name the route gives it.
 *
 * @param props - Component props.
 * @param props.href - The address of the file.
 * @param props.children - What the link says.
 * @param props.mayLeave - Whether the route may open a page instead.
 */
export default function DownloadLink({ href, children, mayLeave = false }: DownloadLinkProps) {
  return (
    <a
      href={href}
      download={!mayLeave}
      className={cn(textLinkClasses(true), 'inline-flex items-center gap-1.5 text-sm')}
    >
      <Download aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </a>
  );
}
