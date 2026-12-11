/**
 * @file The Related requests card of a request's page, under its details
 * (decision 0077): the requests the staff linked to this one, each by its
 * number (a link to its page), its title, its company (or "Internal") and its
 * status. Only the staff see it (`getRequest`'s `links`). The staff who work
 * on requests get Link a request, and Remove on each link. Its text comes
 * from `requests.links`.
 */
import { getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import TextLink from '@/components/ui/text-link';
import { formatRequestNumber, requestPath } from '@/lib/requests';
import type { LinkedRequestView, RequestDetail } from '@/server/requests';

import { StatusBadge } from '../../_requests/request-badges';
import { changeLinkAction } from './actions';
import LinkRequestDialog from './link-request-dialog';

/** The number the dialogs' hints give as an example of what to type: another request's. */
export const EXAMPLE_NUMBER = 12;

/**
 * The Related requests card, for the staff.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.links - The requests linked to it.
 * @param props.manages - Whether the reader may link and unlink it: they work on requests, and
 *   its company isn't deactivated.
 */
export default async function RelatedRequests({
  detail,
  links,
  manages,
}: {
  detail: RequestDetail;
  links: readonly LinkedRequestView[];
  manages: boolean;
}) {
  if (links.length === 0 && !manages) {
    return null;
  }
  const t = await getTranslations('requests.links');
  return (
    <Card
      id="related"
      title={t('title')}
      actions={
        manages ? (
          <LinkRequestDialog
            request={detail.number}
            example={formatRequestNumber(detail.prefix, EXAMPLE_NUMBER)}
          />
        ) : null
      }
    >
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="flex flex-col" aria-label={t('listLabel')}>
          {links.map((link) => {
            const reference = formatRequestNumber(detail.prefix, link.number);
            return (
              <li
                key={link.number}
                className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-border py-2 first:border-t-0 first:pt-0"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-sm wrap-anywhere text-foreground">
                    <TextLink href={requestPath(link.number)}>{reference}</TextLink> {link.title}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs wrap-anywhere text-muted-foreground">
                    <span>{link.company ?? t('internal')}</span>
                    <StatusBadge status={link.status} audience="staff" />
                  </p>
                </div>
                {manages && (
                  <RowAction
                    action={changeLinkAction}
                    allowedWhileSignedInAs
                    fields={{
                      request: String(detail.number),
                      other: String(link.number),
                      link: 'no',
                    }}
                    label={t('remove')}
                    ariaLabel={t('removeLabel', { reference })}
                    doneMessage={t('removed', { reference })}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
