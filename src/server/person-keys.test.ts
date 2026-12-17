/**
 * @file Tests for what the keys that stand for a person share: a key is the
 * same every time, made as it always was (so keys kept in a browser still
 * name their person), only valid for its purpose, scope and person, and as
 * long as the editor reads a mention's key; and lists of people named by key
 * are shown by name, then by key.
 */
import { createHmac } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { MENTION_KEY_LENGTH } from '@/lib/requests';

import { byNameThenKey, scopedPersonKey } from './person-keys';

vi.mock('./derived-secret', () => ({
  /**
   * A secret for each purpose, without the app's secret.
   *
   * @param purpose - What it's for.
   * @returns The secret.
   */
  default: (purpose: string) => Buffer.from(`adiutor tests secret of ${purpose}`),
}));

/** A person in the tests. */
const PERSON = '0190a1b2-0000-7000-8000-000000000001';

/** Another person. */
const OTHER_PERSON = '0190a1b2-0000-7000-8000-000000000002';

/** A scope (a company's or a project's ID). */
const SCOPE = '0190a1b2-0000-7000-8000-0000000000aa';

describe('scopedPersonKey', () => {
  it('makes the same key every time, as an HMAC of the scope and the person', () => {
    const key = scopedPersonKey('adiutor mention keys', SCOPE, PERSON);

    expect(scopedPersonKey('adiutor mention keys', SCOPE, PERSON)).toBe(key);
    expect(key).toBe(
      createHmac('sha256', Buffer.from('adiutor tests secret of adiutor mention keys'))
        .update(`${SCOPE}:${PERSON}`)
        .digest('base64url')
        .slice(0, MENTION_KEY_LENGTH),
    );
    expect(key).toMatch(new RegExp(`^[A-Za-z0-9_-]{${MENTION_KEY_LENGTH}}$`));
  });

  it('gives another key for another purpose, scope or person', () => {
    const key = scopedPersonKey('adiutor mention keys', SCOPE, PERSON);

    expect(scopedPersonKey('adiutor task person keys', SCOPE, PERSON)).not.toBe(key);
    expect(scopedPersonKey('adiutor mention keys', 'internal', PERSON)).not.toBe(key);
    expect(scopedPersonKey('adiutor mention keys', SCOPE, OTHER_PERSON)).not.toBe(key);
  });
});

describe('byNameThenKey', () => {
  it('sorts by name, ignoring case and accents, then by key', () => {
    const people = [
      { name: 'zoë', key: 'b' },
      { name: 'Ann', key: 'b' },
      { name: 'Zoe', key: 'a' },
      { name: 'ann', key: 'a' },
    ];

    expect([...people].sort(byNameThenKey)).toEqual([
      { name: 'ann', key: 'a' },
      { name: 'Ann', key: 'b' },
      { name: 'Zoe', key: 'a' },
      { name: 'zoë', key: 'b' },
    ]);
  });
});
