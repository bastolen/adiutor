/**
 * @file Tests for when a task's due date reminds people (decision 0091).
 */
import { describe, expect, it } from 'vitest';

import { hourIn, shiftDay, TASK_REMINDER_HOUR, taskReminderFor } from './reminders';

describe('shiftDay', () => {
  it('moves a day across months, years and leap days', () => {
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-03-29', 0)).toBe('2026-03-29');
  });
});

describe('hourIn', () => {
  it('reads the hour of the day in a time zone, midnight as 0', () => {
    const at = new Date('2026-03-10T10:30:00Z');
    expect(hourIn('UTC', at)).toBe(10);
    expect(hourIn('Europe/Amsterdam', at)).toBe(11);
    expect(hourIn('America/Los_Angeles', at)).toBe(3);
    expect(hourIn('UTC', new Date('2026-03-10T00:05:00Z'))).toBe(0);
  });
});

describe('taskReminderFor', () => {
  const dueOn = '2026-03-11';

  it('reminds the day before, and on any day after, from the reminder hour on', () => {
    expect(taskReminderFor({ dueOn, today: '2026-03-10', hour: TASK_REMINDER_HOUR })).toBe(
      'due_soon',
    );
    expect(taskReminderFor({ dueOn, today: '2026-03-12', hour: 23 })).toBe('overdue');
    expect(taskReminderFor({ dueOn, today: '2026-03-13', hour: 9 })).toBe('overdue');
  });

  it('reminds of nothing at night, on the day itself or further ahead', () => {
    expect(taskReminderFor({ dueOn, today: '2026-03-10', hour: TASK_REMINDER_HOUR - 1 })).toBe(
      null,
    );
    expect(taskReminderFor({ dueOn, today: '2026-03-11', hour: 12 })).toBe(null);
    expect(taskReminderFor({ dueOn, today: '2026-03-09', hour: 12 })).toBe(null);
  });
});
