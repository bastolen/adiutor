/**
 * @file The card for SLAs on the Requests tab of Settings: each SLA, the
 * ones that can be given first, with how many request types it has times
 * for and how many companies have it, and Edit and Archive or Restore; and the button to add one. Its text
 * comes from `admin.settings.requests.slas` (the dialog's through
 * `ClientMessages`).
 */
import { Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import type { SlaView } from '@/server/slas';

import { archiveSlaAction, restoreSlaAction } from './actions';
import SlaDialog, { type SlaDialogTarget, type SlaDialogType } from './sla-dialog';

/** Props for {@link SlasCard}. */
interface SlasCardProps {
  /** Every SLA with its times, the ones that can be given first, each group by name. */
  slas: readonly SlaView[];
  /** Every request type, in order, archived ones too, for the dialogs. */
  types: readonly SlaDialogType[];
}

/**
 * The card. SLAs are a short list, so it's a list rather than a table that
 * sorts and pages. Each SLA's dialog sets its name and its times per type
 * (`SlaDialog`). Archiving asks first; its button then becomes Restore, and
 * focus goes to the card's heading (`RowAction`).
 */
export default function SlasCard({ slas, types }: SlasCardProps) {
  const t = useTranslations('admin.settings.requests.slas');
  return (
    <Card
      id="slas"
      title={t('title')}
      description={t('description')}
      actions={<SlaDialog types={types} />}
    >
      {slas.length === 0 ? (
        <EmptyState icon={Timer} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {slas.map((sla) => {
            const fields = { sla: sla.id };
            const targets: Record<string, SlaDialogTarget> = Object.fromEntries(
              sla.targets.map(({ type, ...target }) => [type, target]),
            );
            return (
              <li
                key={sla.id}
                className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere text-foreground">
                    {sla.name}
                    {sla.archived && <Badge>{t('archived')}</Badge>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t('summary', { count: sla.targets.length })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t('usedBy', { count: sla.companies })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SlaDialog
                    sla={{ id: sla.id, name: sla.name, archived: sla.archived, targets }}
                    types={types}
                  />
                  {sla.archived ? (
                    <RowAction
                      action={restoreSlaAction}
                      fields={fields}
                      label={t('restore')}
                      ariaLabel={t('restoreLabel', { name: sla.name })}
                    />
                  ) : (
                    <RowAction
                      action={archiveSlaAction}
                      fields={fields}
                      label={t('archive')}
                      ariaLabel={t('archiveLabel', { name: sla.name })}
                      variant="danger-subtle"
                      confirm={{
                        title: t('archiveTitle', { name: sla.name }),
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
