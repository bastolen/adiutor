/**
 * @file A task's number as people see and type it (decision 0088). Each
 * project numbers its own tasks from 1, after its key: "ABC-12" is the
 * twelfth task of the project with the key ABC, and "DEF-1" the first of
 * another. A key never changes and is never reused, so a number always
 * names the same task. A task's address names it the same way
 * (`/tasks/ABC-12`); the key in other capitals redirects there. My tasks,
 * the tasks assigned to the reader across their projects, is at `/tasks`.
 */
import { isProjectKey } from '../projects';

/** A task named the way people write it: a key, a hyphen and the number, in either case. */
const TASK_REFERENCE = /^([A-Za-z][A-Za-z0-9]{1,9})-([1-9]\d{0,8})$/;

/**
 * A task number as someone types it into a search of tasks: the digits, on
 * their own or after "#" or a project's key ("12", "#12", "ABC-12", "abc
 * 12"). The key is matched by the caller, which knows the projects.
 */
const NUMBER_IN_SEARCH = /^#?\s*(?:([a-z][a-z0-9]{1,9})[-\s]+)?([1-9]\d{0,8})$/i;

/** A task, as an address or a link names it. */
export interface TaskReference {
  /** Its project's key, in capitals. */
  key: string;
  /** Its number in the project. */
  number: number;
}

/**
 * Writes a task's number as people see it.
 *
 * @param key - Its project's key, e.g. "ABC".
 * @param number - Its number in the project.
 * @returns The number with the key, e.g. "ABC-12".
 */
export function formatTaskNumber(key: string, number: number): string {
  return `${key}-${number}`;
}

/**
 * Reads a task as an address names it: its project's key, in any case, a
 * hyphen and its number (`ABC-12`, `abc-12`). Strict, so nothing that
 * isn't a number a task can have reaches the database: the number never
 * starts with 0 and has at most nine digits, and the key is one a project
 * can have.
 *
 * @param segment - The part of the address that names the task.
 * @returns The key in capitals and the number, or `null` when it names no task.
 */
export function parseTaskReference(segment: string): TaskReference | null {
  const match = TASK_REFERENCE.exec(segment);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const key = match[1].toUpperCase();
  return isProjectKey(key) ? { key, number: Number(match[2]) } : null;
}

/** A task number as someone typed it into a search ({@link taskNumberInSearch}). */
export interface TaskNumberInSearch {
  /** The key typed before the digits, in capitals; `null` when none was. */
  key: string | null;
  /** The digits: the start of the numbers it names (1 to 9 of them, never starting with 0). */
  digits: string;
  /** Whether the digits came on their own, without "#" or a key, so they may be words too. */
  bare: boolean;
}

/**
 * Reads a task number in what someone searched tasks for, if what they
 * typed is one: its digits, on their own or after "#" or a key ("12", "#12",
 * "ABC-12", "abc 12"), with the key in capitals. Whether a key names a
 * project is up to the caller, which knows the projects.
 *
 * @param term - The search term.
 * @returns The key and the digits, or `null` when the term is something else.
 */
export function taskNumberInSearch(term: string): TaskNumberInSearch | null {
  const trimmed = term.trim();
  const match = NUMBER_IN_SEARCH.exec(trimmed);
  const digits = match?.[2];
  if (!match || digits === undefined) {
    return null;
  }
  const typedKey = match[1];
  return {
    key: typedKey === undefined ? null : typedKey.toUpperCase(),
    digits,
    bare: /^\d+$/.test(trimmed),
  };
}

/**
 * Finds the start of a task number in what someone searched a project's
 * tasks for, if what they typed is one: its digits, without "#" or the
 * project's key. "ABC-1" gives "1", which the numbers 1, 10 to 19, 100 to
 * 199 and so on start with. A number after another project's key is no
 * number of this project's.
 *
 * @param term - The search term.
 * @param key - The project's key.
 * @returns The digits (1 to 9 of them, never starting with 0), or `null` when the term is
 *   something else.
 */
export function taskNumberStartInSearch(term: string, key: string): string | null {
  const typed = taskNumberInSearch(term);
  if (typed === null || (typed.key !== null && typed.key !== key)) {
    return null;
  }
  return typed.digits;
}

/**
 * A task's address, which names it the way people see it. A key is capitals
 * and digits only, so the address needs no encoding.
 *
 * @param reference - The task's number with its key ({@link formatTaskNumber}), e.g. "ABC-12".
 * @returns The path of its page, e.g. `/tasks/ABC-12`.
 */
export function taskPath(reference: string): string {
  return `/tasks/${reference}`;
}

/** The address of My tasks: the tasks assigned to the reader, across their projects. */
export const MY_TASKS_PATH = '/tasks';

/**
 * The address of a project's Tasks table.
 *
 * @param key - The project's key.
 * @returns The path, e.g. `/projects/ABC/tasks`.
 */
export function projectTasksPath(key: string): string {
  return `/projects/${key}/tasks`;
}

/**
 * The address of a project's new-task form, for a task of its own or a
 * subtask of one of the project's tasks.
 *
 * @param key - The project's key.
 * @param parent - The task the new one is a subtask of, by its number with its key ("ABC-3").
 * @returns The path, e.g. `/projects/ABC/tasks/new` or `/projects/ABC/tasks/new?parent=ABC-3`.
 */
export function newTaskPath(key: string, parent?: string): string {
  const path = `${projectTasksPath(key)}/new`;
  return parent ? `${path}?${new URLSearchParams({ parent })}` : path;
}
