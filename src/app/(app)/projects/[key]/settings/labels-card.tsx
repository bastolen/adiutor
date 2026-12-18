/**
 * @file The Labels card of a project's Settings (decision 0088): each label
 * as it shows on tasks, and, for whoever may change them now, the buttons to
 * add one, edit, archive and restore. Everyone who opens the Settings sees
 * it; while the project is archived nobody may change them, and it only
 * lists them. Its text comes from `projects.settings.labels` (the dialog's
 * through `ClientMessages`).
 */
import { Tags } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import type { LabelView } from '@/server/projects';

import LabelBadge from '../../../_projects/label-badge';
import { archiveLabelAction, restoreLabelAction } from './label-actions';
import LabelDialog from './label-dialog';

/**
 * The labels, the ones in use first as the service gives them. A short list
 * in a card, not a table. Archiving asks first; its button then becomes
 * Restore, and focus goes to the card's heading (`RowAction`). Without
 * `changes` it's only the list, with no button at all.
 *
 * @param props - Component props.
 * @param props.project - The project's key and name.
 * @param props.project.key - The project's key.
 * @param props.project.name - The project's name.
 * @param props.labels - Its labels, archived ones too.
 * @param props.changes - Whether the reader may change them now: `project:edit`, which nobody has
 *   while the project is archived.
 */
export default function LabelsCard({
  project,
  labels,
  changes,
}: {
  project: { key: string; name: string };
  labels: readonly LabelView[];
  changes: boolean;
}) {
  const t = useTranslations('projects.settings.labels');
  return (
    <Card
      id="labels"
      title={t('title')}
      description={t('description')}
      actions={changes ? <LabelDialog project={project} /> : undefined}
    >
      {labels.length === 0 ? (
        <EmptyState icon={Tags} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {labels.map((label) => {
            const fields = { project: project.key, label: label.key };
            return (
              <li
                key={label.key}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <LabelBadge name={label.name} tone={label.tone} wrap />
                  {label.archived && <Badge>{t('archived')}</Badge>}
                </p>
                {changes && (
                  <div className="flex flex-wrap items-center gap-2">
                    <LabelDialog project={project} label={label} />
                    {label.archived ? (
                      <RowAction
                        action={restoreLabelAction}
                        fields={fields}
                        label={t('restore')}
                        ariaLabel={t('restoreLabel', { name: label.name })}
                      />
                    ) : (
                      <RowAction
                        action={archiveLabelAction}
                        fields={fields}
                        label={t('archive')}
                        ariaLabel={t('archiveLabel', { name: label.name })}
                        variant="danger-subtle"
                        confirm={{
                          title: t('archiveTitle', { name: label.name }),
                          description: t('archiveDescription'),
                          confirmLabel: t('archiveConfirm'),
                        }}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
