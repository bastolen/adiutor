/**
 * @file The values of projects (decision 0088): the levels a company is given
 * in a project. Free of zod and server code, so the database schema, the
 * services and client components can all import them.
 */

/**
 * What a company may do in a project it's given access to, from least to
 * most: `follow` (read the project's tasks and comment on them) or `work`
 * (also create tasks, assign them, be assigned and change them). Everyone at
 * the company gets its level, within what their company role allows: a
 * Watcher only reads.
 */
export const PROJECT_LEVELS = ['follow', 'work'] as const;

/** A company's level in a project. */
export type ProjectLevel = (typeof PROJECT_LEVELS)[number];

/** The level that works on a project's tasks. */
export const WORK_LEVEL = 'work' satisfies ProjectLevel;

/**
 * Whether a value is a project level, e.g. from a form.
 *
 * @param value - The value.
 * @returns Whether it's one of {@link PROJECT_LEVELS}.
 */
export function isProjectLevel(value: unknown): value is ProjectLevel {
  return typeof value === 'string' && (PROJECT_LEVELS as readonly string[]).includes(value);
}
