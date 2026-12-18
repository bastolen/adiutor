/**
 * @file When the people on a task are reminded of its due date (decision
 * 0091): from {@link TASK_REMINDER_HOUR} in their own time zone, once the
 * day before it (`due_soon`) and once on a day after it passed (`overdue`).
 * The job that reminds them (`checkTaskReminders` in
 * `src/server/tasks/reminders.ts`) asks this for each person every hour.
 */
import type { TaskReminderKind } from './values';

/** The hour of a person's own day from which they're reminded, so nobody gets one at night. */
export const TASK_REMINDER_HOUR = 8;

/**
 * How many days on either side of today (in UTC) the job looks for due
 * dates: enough for every time zone's today, so a task that was due long
 * ago (before projects were turned on, say) reminds nobody.
 */
export const TASK_REMINDER_WINDOW_DAYS = 2;

/** One day, in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/**
 * A calendar day some days before or after another.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @param days - How many days later; negative for earlier.
 * @returns The day, `YYYY-MM-DD`.
 */
export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/**
 * The hour of the day it is in a time zone.
 *
 * @param timeZone - The time zone, e.g. "Europe/Amsterdam".
 * @param at - The moment.
 * @returns The hour, 0 to 23.
 */
export function hourIn(timeZone: string, at: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(at),
  );
}

/**
 * What a person is reminded of about a task's due date now, if anything:
 * `due_soon` on their day before it, `overdue` on any day after it, each
 * only from {@link TASK_REMINDER_HOUR} on. Whether they were reminded of it
 * already is for the job to know.
 *
 * @param reminder - When.
 * @param reminder.dueOn - The task's due date, `YYYY-MM-DD`.
 * @param reminder.today - The person's own day, `YYYY-MM-DD`.
 * @param reminder.hour - The hour of their day.
 * @returns The reminder, or `null`.
 */
export function taskReminderFor({
  dueOn,
  today,
  hour,
}: {
  dueOn: string;
  today: string;
  hour: number;
}): TaskReminderKind | null {
  if (hour < TASK_REMINDER_HOUR) {
    return null;
  }
  if (today === shiftDay(dueOn, -1)) {
    return 'due_soon';
  }
  return today > dueOn ? 'overdue' : null;
}
