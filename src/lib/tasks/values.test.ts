/**
 * @file Tests for the values of tasks: closed statuses, the type guards and
 * the statuses each filter of the Tasks table shows.
 */
import { describe, expect, it } from 'vitest';

import {
  isClosedTaskStatus,
  isTaskDueFilter,
  isTaskEntryKind,
  isTaskPriority,
  isTaskStatus,
  isTaskStatusFilter,
  OPEN_TASK_STATUSES,
  statusesOfTaskFilter,
  TASK_STATUSES,
} from './values';

describe('statuses', () => {
  it('closes done and cancelled tasks only', () => {
    expect(TASK_STATUSES.filter(isClosedTaskStatus)).toEqual(['done', 'cancelled']);
    expect(OPEN_TASK_STATUSES).toEqual(['todo', 'in_progress', 'in_review']);
  });

  it('shows the statuses of each filter', () => {
    expect(statusesOfTaskFilter('open')).toEqual(OPEN_TASK_STATUSES);
    expect(statusesOfTaskFilter('done')).toEqual(['done']);
    expect(statusesOfTaskFilter('cancelled')).toEqual(['cancelled']);
    expect(statusesOfTaskFilter('all')).toBeNull();
  });
});

describe('type guards', () => {
  it('takes the values and refuses anything else', () => {
    expect(isTaskStatus('in_review')).toBe(true);
    expect(isTaskStatus('waiting')).toBe(false);
    expect(isTaskPriority('high')).toBe(true);
    expect(isTaskPriority('urgent')).toBe(false);
    expect(isTaskEntryKind('due')).toBe(true);
    expect(isTaskEntryKind('note')).toBe(false);
    expect(isTaskStatusFilter('open')).toBe(true);
    expect(isTaskStatusFilter('active')).toBe(false);
    expect(isTaskDueFilter('week')).toBe(true);
    expect(isTaskDueFilter('month')).toBe(false);
    expect(isTaskStatus(undefined)).toBe(false);
  });
});
