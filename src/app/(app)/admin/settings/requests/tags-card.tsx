/**
 * @file The card for tags on the Requests tab of Settings (decision 0073):
 * each tag as it shows on requests, and the buttons to add one, edit,
 * archive and restore. Its text comes from `admin.settings.requests.tags`
 * (the dialog's through `ClientMessages`).
 */
import { Tags } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import type { TagView } from '@/server/requests';

import TagBadge from '../../../_requests/tag-badge';
import { archiveTagAction, restoreTagAction } from './actions';
import TagDialog from './tag-dialog';

/**
 * The card. Tags are a short list, sorted by name with the archived ones
 * last (as the service gives them), so it's a list rather than a table that
 * sorts and pages. Archiving asks first; its button then becomes Restore,
 * and focus goes to the card's heading (`RowAction`).
 *
 * @param props - Component props.
 * @param props.tags - Every tag, archived ones too.
 */
export default function TagsCard({ tags }: { tags: readonly TagView[] }) {
  const t = useTranslations('admin.settings.requests.tags');
  return (
    <Card id="tags" title={t('title')} description={t('description')} actions={<TagDialog />}>
      {tags.length === 0 ? (
        <EmptyState icon={Tags} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {tags.map((tag) => {
            const fields = { tag: tag.key };
            return (
              <li
                key={tag.key}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <TagBadge name={tag.name} tone={tag.tone} wrap />
                  {tag.archived && <Badge>{t('archived')}</Badge>}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <TagDialog tag={tag} />
                  {tag.archived ? (
                    <RowAction
                      action={restoreTagAction}
                      fields={fields}
                      label={t('restore')}
                      ariaLabel={t('restoreLabel', { name: tag.name })}
                    />
                  ) : (
                    <RowAction
                      action={archiveTagAction}
                      fields={fields}
                      label={t('archive')}
                      ariaLabel={t('archiveLabel', { name: tag.name })}
                      variant="danger-subtle"
                      confirm={{
                        title: t('archiveTitle', { name: tag.name }),
                        description: t('archiveDescription'),
                        confirmLabel: t('archiveConfirm'),
                      }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
