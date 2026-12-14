/**
 * @file The card for custom fields on the Requests tab of Settings
 * (decision 0078): each field in its order, with its kind, who fills it in
 * and its hint, and the buttons to add one, edit, reorder, archive and
 * restore. Its text comes from `admin.settings.requests.fields` (the
 * dialog's through `ClientMessages`).
 */
import { ListChecks } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import { readableWidth } from '@/components/ui/styles';
import cn from '@/lib/cn';
import type { RequestFieldView } from '@/server/requests';

import { archiveFieldAction, moveFieldAction, restoreFieldAction } from './actions';
import FieldDialog from './field-dialog';

/**
 * The card. Fields are a short list in an order the staff choose, so they're
 * a list with Up and Down buttons rather than a table that sorts and pages,
 * like request types. Up on the first field and Down on the last are off but
 * stay focusable. Archiving asks first; its button then becomes Restore, and
 * focus goes to the card's heading (`RowAction`).
 *
 * @param props - Component props.
 * @param props.fields - Every field, in order, archived ones too, with their options.
 */
export default function FieldsCard({ fields }: { fields: readonly RequestFieldView[] }) {
  const t = useTranslations('admin.settings.requests.fields');
  return (
    <Card id="fields" title={t('title')} description={t('description')} actions={<FieldDialog />}>
      {fields.length === 0 ? (
        <EmptyState icon={ListChecks} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {fields.map((field, index) => {
            const hidden = { field: field.key };
            return (
              <li
                key={field.key}
                className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere text-foreground">
                    {field.name}
                    <Badge>{t('kinds', { kind: field.kind })}</Badge>
                    {field.filledBy === 'staff' && <Badge>{t('staffOnly')}</Badge>}
                    {field.required && <Badge>{t('required')}</Badge>}
                    {field.archived && <Badge>{t('archived')}</Badge>}
                  </p>
                  {field.description && (
                    <p className={cn('text-sm wrap-anywhere text-muted-foreground', readableWidth)}>
                      {field.description}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <FieldDialog field={field} />
                  <RowAction
                    action={moveFieldAction}
                    fields={{ ...hidden, direction: 'up' }}
                    label={t('moveUp')}
                    ariaLabel={t('moveUpLabel', { name: field.name })}
                    variant="ghost"
                    disabled={index === 0}
                    focusableWhenDisabled
                  />
                  <RowAction
                    action={moveFieldAction}
                    fields={{ ...hidden, direction: 'down' }}
                    label={t('moveDown')}
                    ariaLabel={t('moveDownLabel', { name: field.name })}
                    variant="ghost"
                    disabled={index === fields.length - 1}
                    focusableWhenDisabled
                  />
                  {field.archived ? (
                    <RowAction
                      action={restoreFieldAction}
                      fields={hidden}
                      label={t('restore')}
                      ariaLabel={t('restoreLabel', { name: field.name })}
                    />
                  ) : (
                    <RowAction
                      action={archiveFieldAction}
                      fields={hidden}
                      label={t('archive')}
                      ariaLabel={t('archiveLabel', { name: field.name })}
                      variant="danger-subtle"
                      confirm={{
                        title: t('archiveTitle', { name: field.name }),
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
