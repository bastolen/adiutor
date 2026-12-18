/**
 * @file The Milestones card of a project's Settings (decision 0088): each
 * milestone with its due date and whether it's open, and, for whoever may
 * change them now, the buttons to add one, edit, close and reopen. Everyone
 * who opens the Settings sees it; while the project is archived nobody may
 * change them, and it only lists them. Its text comes from
 * `projects.settings.milestones` (the dialog's through `ClientMessages`).
 */
import { Flag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import { formatCalendarDay } from '@/lib/format';
import type { MilestoneView } from '@/server/projects';

import { closeMilestoneAction, reopenMilestoneAction } from './milestone-actions';
import MilestoneDialog from './milestone-dialog';

/**
 * The milestones, the open ones first as the service gives them. A short
 * list in a card, not a table. Closing asks first; its button then becomes
 * Reopen, and focus goes to the card's heading (`RowAction`). Without
 * `changes` it's only the list, with no button at all.
 *
 * @param props - Component props.
 * @param props.project - The project's key and name.
 * @param props.project.key - The project's key.
 * @param props.project.name - The project's name.
 * @param props.milestones - Its milestones, closed ones too.
 * @param props.changes - Whether the reader may change them now: `project:edit`, which nobody has
 *   while the project is archived.
 */
export default function MilestonesCard({
  project,
  milestones,
  changes,
}: {
  project: { key: string; name: string };
  milestones: readonly MilestoneView[];
  changes: boolean;
}) {
  const t = useTranslations('projects.settings.milestones');
  const locale = useLocale();
  return (
    <Card
      id="milestones"
      title={t('title')}
      description={t('description')}
      actions={changes ? <MilestoneDialog project={project} /> : undefined}
    >
      {milestones.length === 0 ? (
        <EmptyState icon={Flag} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {milestones.map((milestone) => {
            const closed = milestone.closedAt !== null;
            const fields = { project: project.key, milestone: milestone.id };
            return (
              <li
                key={milestone.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1 text-sm">
                  <p className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium wrap-anywhere">{milestone.name}</span>
                    <Badge tone={closed ? 'neutral' : 'success'}>
                      {closed ? t('statusClosed') : t('statusOpen')}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {milestone.dueOn ? (
                      <time dateTime={milestone.dueOn}>
                        {t('due', { date: formatCalendarDay(milestone.dueOn, locale) })}
                      </time>
                    ) : (
                      t('noDue')
                    )}
                  </p>
                  {milestone.description && (
                    <p className="wrap-anywhere text-muted-foreground">{milestone.description}</p>
                  )}
                </div>
                {changes && (
                  <div className="flex flex-wrap items-center gap-2">
                    <MilestoneDialog project={project} milestone={milestone} />
                    {closed ? (
                      <RowAction
                        action={reopenMilestoneAction}
                        fields={fields}
                        label={t('reopen')}
                        ariaLabel={t('reopenLabel', { name: milestone.name })}
                      />
                    ) : (
                      <RowAction
                        action={closeMilestoneAction}
                        fields={fields}
                        label={t('close')}
                        ariaLabel={t('closeLabel', { name: milestone.name })}
                        variant="danger-subtle"
                        confirm={{
                          title: t('closeTitle', { name: milestone.name }),
                          description: t('closeDescription'),
                          confirmLabel: t('closeConfirm'),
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
