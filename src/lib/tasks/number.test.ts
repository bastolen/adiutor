/**
 * @file Tests for a task's number: how it's written, read from an address,
 * found in a search (one project's, and across projects), and the addresses
 * built from it.
 */
import { describe, expect, it } from 'vitest';

import {
  formatTaskNumber,
  MY_TASKS_PATH,
  newTaskPath,
  parseTaskReference,
  projectTasksPath,
  taskNumberInSearch,
  taskNumberStartInSearch,
  taskPath,
} from './number';

describe('formatTaskNumber', () => {
  it('writes the key, a hyphen and the number', () => {
    expect(formatTaskNumber('ABC', 12)).toBe('ABC-12');
    expect(formatTaskNumber('WEB2', 1)).toBe('WEB2-1');
  });
});

describe('parseTaskReference', () => {
  it('reads the key in capitals and the number', () => {
    expect(parseTaskReference('ABC-12')).toEqual({ key: 'ABC', number: 12 });
    expect(parseTaskReference('abc-12')).toEqual({ key: 'ABC', number: 12 });
    expect(parseTaskReference('Web2-1')).toEqual({ key: 'WEB2', number: 1 });
    expect(parseTaskReference('ABCDEFGHIJ-999999999')).toEqual({
      key: 'ABCDEFGHIJ',
      number: 999_999_999,
    });
  });

  it.each([
    '',
    '12',
    'ABC',
    'ABC-',
    '-12',
    'ABC-0',
    'ABC-012',
    'ABC-1000000000',
    'A-12',
    '1BC-12',
    'ABCDEFGHIJK-1',
    'ABC 12',
    'ABC--12',
    'ABC-12 ',
    ' ABC-12',
    'ÄBC-12',
    'ABC-1e3',
    'ABC-١٢',
  ])('names no task with %j', (segment) => {
    expect(parseTaskReference(segment)).toBeNull();
  });
});

describe('taskNumberStartInSearch', () => {
  it.each([
    ['12', '12'],
    ['#12', '12'],
    ['# 12', '12'],
    ['ABC-12', '12'],
    ['abc-12', '12'],
    ['abc 12', '12'],
    ['  ABC-1  ', '1'],
  ])('finds the digits in %j', (term, digits) => {
    expect(taskNumberStartInSearch(term, 'ABC')).toBe(digits);
  });

  it.each(['DEF-12', 'AB-12', '012', 'ABC-0', 'drawer', 'ABC', '12 drawers', ''])(
    'finds no number of the project in %j',
    (term) => {
      expect(taskNumberStartInSearch(term, 'ABC')).toBeNull();
    },
  );
});

describe('taskNumberInSearch', () => {
  it.each([
    ['12', { key: null, digits: '12', bare: true }],
    [' 12 ', { key: null, digits: '12', bare: true }],
    ['#12', { key: null, digits: '12', bare: false }],
    ['ABC-12', { key: 'ABC', digits: '12', bare: false }],
    ['web 3', { key: 'WEB', digits: '3', bare: false }],
    ['#web2-30', { key: 'WEB2', digits: '30', bare: false }],
  ])('reads %j with the key in capitals', (term, typed) => {
    expect(taskNumberInSearch(term)).toEqual(typed);
  });

  it.each(['012', 'ABC-0', 'drawer', 'ABC', '12 drawers', 'A-12', ''])(
    'reads no number in %j',
    (term) => {
      expect(taskNumberInSearch(term)).toBeNull();
    },
  );
});

describe('addresses', () => {
  it('builds My tasks, the task page, the Tasks table and the new-task form, also for a subtask', () => {
    expect(MY_TASKS_PATH).toBe('/tasks');
    expect(taskPath('ABC-12')).toBe('/tasks/ABC-12');
    expect(projectTasksPath('ABC')).toBe('/projects/ABC/tasks');
    expect(newTaskPath('ABC')).toBe('/projects/ABC/tasks/new');
    expect(newTaskPath('ABC', 'ABC-3')).toBe('/projects/ABC/tasks/new?parent=ABC-3');
  });
});
