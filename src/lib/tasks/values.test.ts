/**
 * @file Tests for the values of tasks: closed statuses, how far subtasks
 * are, the type guards, the kinds of entry that change a value or are about
 * another task (and those about a milestone or a label, which are neither),
 * a link as seen from the other task, the statuses each filter of the Tasks
 * table shows, and which estimates a task may have.
 */
import { describe, expect, it } from 'vitest';

import {
  isClosedTaskStatus,
  isTaskChangeKind,
  isTaskDueFilter,
  isTaskEntryKind,
  isTaskEstimate,
  isTaskLabelChange,
  isTaskLinkKind,
  isTaskPriority,
  isTaskRelationKind,
  isTaskStatus,
  isTaskStatusFilter,
  isTaskTimeChange,
  OPEN_TASK_STATUSES,
  otherSideOfLink,
  statusesOfTaskFilter,
  subtaskProgress,
  TASK_ENTRY_KINDS,
  TASK_ESTIMATE_MAX_MINUTES,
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

describe('subtaskProgress', () => {
  it('counts the done subtasks of those that aren’t cancelled', () => {
    expect(subtaskProgress([])).toEqual({ done: 0, total: 0 });
    expect(subtaskProgress(['done', 'todo', 'cancelled', 'done', 'in_review'])).toEqual({
      done: 2,
      total: 4,
    });
    expect(subtaskProgress(['cancelled'])).toEqual({ done: 0, total: 0 });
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
    expect(isTaskEntryKind('assignees')).toBe(true);
    expect(isTaskStatusFilter('open')).toBe(true);
    expect(isTaskStatusFilter('active')).toBe(false);
    expect(isTaskDueFilter('week')).toBe(true);
    expect(isTaskDueFilter('month')).toBe(false);
    expect(isTaskStatus(undefined)).toBe(false);
    expect(isTaskLinkKind('blocked_by')).toBe(true);
    expect(isTaskLinkKind('duplicates')).toBe(false);
    expect(isTaskEntryKind('milestone')).toBe(true);
    expect(isTaskEntryKind('labels')).toBe(true);
    expect(isTaskEntryKind('tags')).toBe(false);
    expect(isTaskLabelChange('added')).toBe(true);
    expect(isTaskLabelChange('removed')).toBe(true);
    expect(isTaskLabelChange('archived')).toBe(false);
    expect(isTaskEntryKind('time')).toBe(true);
    expect(isTaskTimeChange('changed')).toBe(true);
    expect(isTaskTimeChange('counted')).toBe(false);
  });
});

describe('entry kinds', () => {
  it('counts every kind but a comment, an assignment, another task and time as a change of a value', () => {
    expect(TASK_ENTRY_KINDS.filter(isTaskChangeKind)).toEqual([
      'status',
      'priority',
      'due',
      'title',
      'estimate',
    ]);
  });

  it('counts subtasks, a parent and links as entries about another task', () => {
    expect(TASK_ENTRY_KINDS.filter(isTaskRelationKind)).toEqual(['subtasks', 'parent', 'link']);
  });

  it('counts a milestone and a label as neither a change of a value nor another task', () => {
    expect(
      (['milestone', 'labels'] as const).map((kind) => [
        isTaskChangeKind(kind),
        isTaskRelationKind(kind),
      ]),
    ).toEqual([
      [false, false],
      [false, false],
    ]);
  });
});

describe('isTaskEstimate', () => {
  it('takes whole minutes from one minute to 999 hours', () => {
    expect(isTaskEstimate(1)).toBe(true);
    expect(isTaskEstimate(TASK_ESTIMATE_MAX_MINUTES)).toBe(true);
    expect(TASK_ESTIMATE_MAX_MINUTES).toBe(999 * 60);
    expect(isTaskEstimate(0)).toBe(false);
    expect(isTaskEstimate(TASK_ESTIMATE_MAX_MINUTES + 1)).toBe(false);
    expect(isTaskEstimate(1.5)).toBe(false);
    expect(isTaskEstimate(Number.NaN)).toBe(false);
  });
});

describe('otherSideOfLink', () => {
  it('turns a blocker round and keeps a related task related', () => {
    expect(otherSideOfLink('blocks')).toBe('blocked_by');
    expect(otherSideOfLink('blocked_by')).toBe('blocks');
    expect(otherSideOfLink('related')).toBe('related');
  });
});
