/**
 * @file The Milestones card of a project's Overview (decision 0094): the
 * open milestones with how far their tasks are (a bar and "6 of 10 done"),
 * and Past due on an open one whose day has gone, then the closed ones
 * folded away. Each name links to the Tasks list with that milestone, in
 * every status. A project without a milestone gets no card, unless the
 * reader may edit it, who gets a note with a link to add one in its
 * Settings. Its text comes from `projects.overview.milestones`.
 */
import { Flag, Plus } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import Badge from '@/components/ui/badge';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import CollapsibleSection from '@/components/ui/collapsible-section';
import EmptyState from '@/components/ui/empty-state';
import ProgressBar from '@/components/ui/progress-bar';
import TextLink from '@/components/ui/text-link';
import type { ProjectPermission } from '@/lib/authz/projects';
import { todayIn } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import type { ProjectOverview, ProjectOverviewMilestone } from '@/server/tasks';

import type { TasksLink } from './overview-links';

/**
 * One milestone: its name (a link to its tasks), what it's about, its due
 * date, and how far its tasks are.
 *
 * @param props - Component props.
 * @param props.milestone - The milestone, with its counts.
 * @param props.today - Today in the reader's time zone, for Past due.
 * @param props.tasksLink - Builds a link to the Tasks list with filters.
 */
function MilestoneItem({
  milestone,
  today,
  tasksLink,
}: {
  milestone: ProjectOverviewMilestone;
  today: string;
  tasksLink: TasksLink;
}) {
  const t = useTranslations('projects.overview.milestones');
  const locale = useLocale();
  const open = milestone.closedAt === null;
  const { dueOn } = milestone;
  return (
    <li className="flex flex-col gap-1.5 py-3 text-sm">
      <TextLink
        href={tasksLink({ milestone: milestone.id, status: 'all' })}
        standalone
        className="self-start wrap-anywhere"
      >
        {milestone.name}
      </TextLink>
      {milestone.description && (
        <p className="text-xs wrap-anywhere text-muted-foreground">{milestone.description}</p>
      )}
      {dueOn && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <time dateTime={dueOn}>{t('due', { date: formatCalendarDay(dueOn, locale) })}</time>
          {open && dueOn < today && <Badge tone="warning">{t('pastDue')}</Badge>}
        </p>
      )}
      {milestone.total > 0 ? (
        <div className="flex items-center gap-3">
          <ProgressBar value={milestone.done} max={milestone.total} />
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {t('progress', { done: milestone.done, total: milestone.total })}
          </span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {milestone.cancelled > 0 ? t('allCancelled') : t('noTasks')}
        </p>
      )}
    </li>
  );
}

/**
 * The card of milestones, or nothing for a project without any that its
 * reader can't add to.
 *
 * @param props - Component props.
 * @param props.projectKey - The project's key.
 * @param props.archived - Whether the project is archived.
 * @param props.permissions - What the reader may do in the project.
 * @param props.signedInAs - Whether the reader is signed in as someone, who changes nothing.
 * @param props.milestones - The project's milestones, as the overview reads them.
 * @param props.timeZone - The reader's time zone, for what "today" is.
 * @param props.tasksLink - Builds a link to the Tasks list with filters.
 */
export default async function MilestonesCard({
  projectKey,
  archived,
  permissions,
  signedInAs,
  milestones,
  timeZone,
  tasksLink,
}: {
  projectKey: string;
  archived: boolean;
  permissions: ReadonlySet<ProjectPermission>;
  signedInAs: boolean;
  milestones: ProjectOverview['milestones'];
  timeZone: string;
  tasksLink: TasksLink;
}) {
  const t = await getTranslations('projects.overview.milestones');
  const { open, closed, closedTotal } = milestones;
  if (open.length === 0 && closed.length === 0) {
    // As the Settings' milestones card decides who may add one.
    if (!permissions.has('project:edit') || archived || signedInAs) {
      return null;
    }
    return (
      <Card title={t('title')}>
        <EmptyState
          icon={Flag}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            <Button asChild variant="secondary">
              <Link href={`/projects/${projectKey}/settings#milestones`}>
                <Plus aria-hidden="true" className="size-4" />
                {t('emptyAction')}
              </Link>
            </Button>
          }
        />
      </Card>
    );
  }
  const today = todayIn(timeZone);
  return (
    <Card title={t('title')} description={t('description')}>
      <div className="flex flex-col gap-4">
        {open.length > 0 ? (
          <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
            {open.map((milestone) => (
              <MilestoneItem
                key={milestone.id}
                milestone={milestone}
                today={today}
                tasksLink={tasksLink}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noOpen')}</p>
        )}
        {closed.length > 0 && (
          <CollapsibleSection
            title={t('closedTitle')}
            note={t('closedNote', { count: closedTotal })}
            defaultOpen={false}
          >
            <ul aria-label={t('closedListLabel')} className="-my-3 divide-y divide-border">
              {closed.map((milestone) => (
                <MilestoneItem
                  key={milestone.id}
                  milestone={milestone}
                  today={today}
                  tasksLink={tasksLink}
                />
              ))}
            </ul>
            {closedTotal > closed.length && (
              <p className="pt-3 text-sm text-muted-foreground">
                {t('more', { count: closedTotal - closed.length })}
              </p>
            )}
          </CollapsibleSection>
        )}
      </div>
    </Card>
  );
}
