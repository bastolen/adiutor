/**
 * @file Tests for who an app is for (decision 0106).
 */
import { describe, expect, it } from 'vitest';

import { isAppFor } from './audience';

/** The company the tests' app belongs to. */
const OWN = '0199a000-0000-7000-8000-000000000001';

/** Another company. */
const OTHER = '0199a000-0000-7000-8000-000000000002';

/** People to ask about: on the staff, at the app's company, both, at another company, neither. */
const PEOPLE = {
  staff: { platformRole: 'platform_admin', memberships: {} },
  member: { platformRole: null, memberships: { [OWN]: 'watcher' } },
  both: { platformRole: 'support', memberships: { [OWN]: 'client' } },
  elsewhere: { platformRole: null, memberships: { [OTHER]: 'admin' } },
  nobody: { platformRole: null, memberships: {} },
} as const;

describe('isAppFor', () => {
  it.each([
    ['everyone', null, ['staff', 'member', 'both', 'elsewhere', 'nobody']],
    ['staff', null, ['staff', 'both']],
    ['company', OWN, ['member', 'both']],
  ] as const)('says who an app for %s is for', (audience, companyId, expected) => {
    const found = Object.entries(PEOPLE)
      .filter(([, person]) => isAppFor({ audience, companyId }, person))
      .map(([name]) => name);
    expect(found).toEqual(expected);
  });

  it('is for nobody without its company', () => {
    expect(isAppFor({ audience: 'company', companyId: null }, PEOPLE.both)).toBe(false);
  });
});
