/**
 * @file Tests for the anchors of a task's page and the addresses at them.
 */
import { describe, expect, it } from 'vitest';

import { isSectionId } from '../redirect';
import { TASK_DESCRIPTION_ANCHOR, taskCommentAnchor, taskPathAt } from './anchors';

/** A comment's entry ID, as the database makes them. */
const ENTRY = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b';

describe('the anchors', () => {
  it('are section IDs, so signing in on the way keeps them', () => {
    expect(isSectionId(TASK_DESCRIPTION_ANCHOR)).toBe(true);
    expect(isSectionId(taskCommentAnchor(ENTRY))).toBe(true);
  });
});

describe('taskPathAt', () => {
  it('points at the anchor, asking for earlier chunks only when it needs them', () => {
    expect(taskPathAt('ABC-12', TASK_DESCRIPTION_ANCHOR)).toBe('/tasks/ABC-12#task-description');
    expect(taskPathAt('ABC-12', taskCommentAnchor(ENTRY), 0)).toBe(
      `/tasks/ABC-12#comment-${ENTRY}`,
    );
    expect(taskPathAt('ABC-12', taskCommentAnchor(ENTRY), 2)).toBe(
      `/tasks/ABC-12?earlier=2#comment-${ENTRY}`,
    );
  });
});
