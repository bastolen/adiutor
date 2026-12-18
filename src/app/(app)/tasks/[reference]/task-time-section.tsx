/**
 * @file The Time section of a task's Description card (decision 0093), after
 * its linked tasks: the time logged on the task, the latest day first, and
 * how it stands against the estimate beside its name ("3 h 20 min of 5 h
 * estimated", with how far it's over once it is). It shows only once time is
 * logged. Each line is calm: how long, who worked it, which day, a mark when
 * it was corrected, and what was done under it. Whoever works on the project
 * logs time from the section's quiet "Log time" button (or the page's Add
 * menu); whoever may correct or remove an entry gets its "⋯" menu. Its text
 * comes from `tasks.detail.time`.
 */
import { useLocale, useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import ShowMoreList from '@/components/ui/show-more-list';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import type { TaskView } from '@/server/tasks';

import TaskPersonLine, { useTaskPersonName } from '../../_tasks/task-person';
import { TaskTimeMenu } from './change-task-time-dialog';
import { LogTaskTimeButton } from './log-task-time-dialog';
import { TaskSection } from './task-sections';
import type { TaskTimeWorker } from './task-time-fields';
import timeSummary from './task-time-summary';

/** How many entries the section shows until "Show all" is pressed. */
export const TIME_SHOWN = 5;

/**
 * The Time section, once time is logged on the task: open at first, its
 * heading folds it and says how much time there is against the estimate, and
 * whoever may log time gets "Log time" beside it. The first few entries show,
 * then "Show all". Without entries it shows nothing: the page's Add menu logs
 * the first.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.workers - Who the reader may log time for, themselves among them; empty for
 *   someone who logs only their own.
 * @param props.logs - Whether "Log time" is offered: false once the task holds as many entries as
 *   it may (the page works it out); it takes `task.time.mayLog` too.
 * @returns The section, or nothing.
 */
export default function TaskTimeSection({
  task,
  workers,
  logs = true,
}: {
  task: TaskView;
  workers: readonly TaskTimeWorker[];
  logs?: boolean;
}) {
  const t = useTranslations('tasks.detail.time');
  const tDuration = useTranslations('common.duration');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  const { reference, estimateMinutes, time } = task;
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));

  return (
    <TaskSection
      name="time"
      title={t('title')}
      note={t('summary', { ...timeSummary(estimateMinutes, time.totalMinutes, duration) })}
      count={time.entries.length}
      startsFolded={false}
      action={time.mayLog && logs ? <LogTaskTimeButton task={reference} workers={workers} /> : null}
    >
      <ShowMoreList
        label={t('listLabel')}
        shown={TIME_SHOWN}
        moreLabel={t('showAll', { count: time.entries.length })}
        items={time.entries.map((entry) => {
          const day = formatCalendarDay(entry.day, locale);
          return {
            key: entry.id,
            content: (
              <div className="flex items-start gap-2 border-t border-border py-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                    {duration(entry.minutes)}
                    {entry.changed && <Badge>{t('changedMark')}</Badge>}
                  </p>
                  <TaskPersonLine person={entry.worker}>
                    <span className="text-muted-foreground">{day}</span>
                  </TaskPersonLine>
                  <p className="text-sm wrap-anywhere text-foreground">{entry.description}</p>
                </div>
                {entry.mayChange && (
                  <TaskTimeMenu
                    task={reference}
                    time={entry.id}
                    version={entry.version}
                    values={{
                      day: entry.day,
                      minutes: entry.minutes,
                      description: entry.description,
                    }}
                    which={{
                      time: duration(entry.minutes),
                      name: nameOf(entry.worker),
                      day,
                    }}
                  />
                )}
              </div>
            ),
          };
        })}
      />
    </TaskSection>
  );
}
