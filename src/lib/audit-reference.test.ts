/**
 * @file Tests for the number an audit event names: a request's with the
 * prefix, a task's as it is, and none for other events.
 */
import { describe, expect, it } from 'vitest';

import auditReference from './audit-reference';

describe('auditReference', () => {
  it('shows a request with the prefix, and a task by its reference', () => {
    expect(auditReference({ request: 142 }, 'HD')).toBe('HD-142');
    expect(auditReference({ task: 'ABC-1' }, 'HD')).toBe('ABC-1');
  });

  it('is nothing for an event that names neither', () => {
    expect(auditReference({}, 'HD')).toBeNull();
    expect(auditReference({ project: 'ABC', request: 'AD-1' }, 'HD')).toBeNull();
  });
});
