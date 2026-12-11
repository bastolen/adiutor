/**
 * @file The card with saved replies (decision 0074): a staff member's own, on
 * their account's Preferences tab, or the shared ones, on the Requests tab of
 * Settings. Every reply, sorted and paginated, with its title and an excerpt
 * of its text, Edit and Remove, and the button to add one. Its text comes
 * from `requests.savedReplies` (the dialog's through `ClientMessages`).
 */
import { MessageSquareText } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { paginationFooter } from '@/components/ui/pagination';
import RowAction from '@/components/ui/row-action';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { savedReplyExcerpt } from '@/lib/requests';
import type { TableLinks } from '@/lib/tables/page-url';
import type { Paged } from '@/lib/tables/table-state';
import type { SavedReplySort } from '@/lib/tables/tables';
import type { SavedReplyView } from '@/server/requests';

import { removeSavedReplyAction } from './saved-reply-actions';
import SavedReplyDialog from './saved-reply-dialog';

/**
 * The anchor of the card of a staff member's own replies, the main table of
 * their account's Preferences tab, which names no section of its own.
 */
const OWN_REPLIES_SECTION = 'saved-replies';

/** Props for {@link SavedRepliesCard}. */
interface SavedRepliesCardProps {
  /** Whether it's the shared replies rather than the staff member's own. */
  shared: boolean;
  /** The page of replies to show. */
  replies: Paged<SavedReplyView>;
  /** The table's links (sorts and pages). */
  table: TableLinks<SavedReplySort>;
}

/**
 * The saved replies, or that there are none. Removing one asks first, and
 * focus then goes to the card's heading (`RowAction`).
 */
export default function SavedRepliesCard({ shared, replies, table }: SavedRepliesCardProps) {
  const t = useTranslations('requests.savedReplies');
  const kind = shared ? 'shared' : 'own';
  const shareField = shared ? 'yes' : '';
  return (
    <Card
      id={table.section ?? OWN_REPLIES_SECTION}
      title={t('cardTitle', { kind })}
      description={t('cardDescription', { kind })}
      actions={
        <>
          {replies.total > 0 && <SortMenu label={t('rows')} options={table.sortOptions()} />}
          <SavedReplyDialog shared={shared} />
        </>
      }
      flush={replies.total > 0}
      footer={paginationFooter(table, replies, t('rows'))}
    >
      {replies.total === 0 ? (
        <EmptyState
          icon={MessageSquareText}
          title={t('emptyTitle', { kind })}
          description={t('emptyDescription', { kind })}
        />
      ) : (
        <Table caption={table.caption(t('caption', { kind }), replies)}>
          <thead>
            <tr>
              <Th aria-sort={table.ariaSort('title')}>{t('titleColumn')}</Th>
              <Th>
                <span className="sr-only">{t('actions')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {replies.items.map((reply) => (
              <Tr key={reply.id}>
                <Td>
                  <span className="block font-medium wrap-anywhere text-foreground">
                    {reply.title}
                  </span>
                  <span className="block text-sm wrap-anywhere text-muted-foreground">
                    {savedReplyExcerpt(reply.body)}
                  </span>
                </Td>
                <Td className="text-right whitespace-nowrap">
                  <div className="flex justify-end gap-2">
                    <SavedReplyDialog
                      shared={shared}
                      reply={{ id: reply.id, title: reply.title, body: reply.body }}
                    />
                    <RowAction
                      action={removeSavedReplyAction}
                      fields={{ reply: reply.id, shared: shareField }}
                      label={t('remove')}
                      ariaLabel={t('removeLabel', { title: reply.title })}
                      variant="danger-subtle"
                      confirm={{
                        title: t('removeTitle', { title: reply.title }),
                        description: t('removeDescription', { kind }),
                        confirmLabel: t('removeConfirm'),
                      }}
                    />
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
