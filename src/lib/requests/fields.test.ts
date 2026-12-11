/**
 * @file Tests for the values a custom field can have: its kinds, fillers and
 * placements, the keys a new field and option get from their names, numbers
 * and days a field takes, and the one written form of a value.
 */
import { describe, expect, it } from 'vitest';

import {
  canonicalFieldValue,
  FIELD_DATE_MAX,
  FIELD_DATE_MIN,
  type FieldValue,
  fieldKeyFromName,
  fieldNumber,
  fieldOptionKeyFromName,
  isFieldDay,
  isFieldFiller,
  isFieldKey,
  isFieldKind,
  isFieldPlacement,
  parseCanonicalFieldValue,
} from './fields';

describe('what a field is', () => {
  it.each([['short_text'], ['long_text'], ['number'], ['date'], ['choice'], ['yes_no']])(
    'takes the kind %s',
    (kind) => {
      expect(isFieldKind(kind)).toBe(true);
    },
  );

  it('refuses anything else', () => {
    expect(isFieldKind('colour')).toBe(false);
    expect(isFieldFiller('everyone')).toBe(false);
    expect(isFieldPlacement('sidebar')).toBe(false);
    expect(isFieldFiller('staff')).toBe(true);
    expect(isFieldPlacement('card')).toBe(true);
  });
});

describe('the key a new field or option gets from its name', () => {
  it.each([
    ['Order number', 'order_number'],
    ['Versión', 'version'],
    ['🚀', 'field'],
  ])('makes the field %j into %s', (name, key) => {
    const made = fieldKeyFromName(name, () => false);
    expect(made).toBe(key);
    expect(isFieldKey(made)).toBe(true);
  });

  it('numbers a key that is taken, and falls back to option for an option', () => {
    expect(fieldKeyFromName('Version', (key) => key === 'version')).toBe('version_2');
    expect(fieldOptionKeyFromName('—', () => false)).toBe('option');
    expect(fieldOptionKeyFromName('Production', (key) => key === 'production')).toBe(
      'production_2',
    );
  });

  it.each([['Order'], ['a'.repeat(41)], [''], [3]])('refuses the key %j', (value) => {
    expect(isFieldKey(value)).toBe(false);
  });
});

describe('a number a field takes', () => {
  it.each([
    ['12', '12'],
    [' 007.50 ', '7.5'],
    ['-0', '0'],
    ['-0.000', '0'],
    ['-3.25', '-3.25'],
    ['12.5000', '12.5'],
    ['0.0001', '0.0001'],
    ['999999999999999.9999', '999999999999999.9999'],
  ])('writes %j as %s', (text, written) => {
    expect(fieldNumber(text)).toBe(written);
  });

  it.each([
    [''],
    ['1e3'],
    ['1,5'],
    ['+1'],
    ['.5'],
    ['1.'],
    ['1.00001'],
    ['1000000000000000'],
    ['12 34'],
  ])('refuses %j', (text) => {
    expect(fieldNumber(text)).toBeNull();
  });
});

describe('a day a field takes', () => {
  it('takes the days from the first to the last, ones that exist', () => {
    expect(isFieldDay(FIELD_DATE_MIN)).toBe(true);
    expect(isFieldDay(FIELD_DATE_MAX)).toBe(true);
    expect(isFieldDay('2026-12-25')).toBe(true);
    expect(isFieldDay('1899-12-31')).toBe(false);
    expect(isFieldDay('2101-01-01')).toBe(false);
    expect(isFieldDay('2026-02-30')).toBe(false);
    expect(isFieldDay('25-12-2026')).toBe(false);
  });
});

describe('the written form of a value', () => {
  it.each<[FieldValue, string]>([
    [{ kind: 'short_text', value: '2.1' }, '2.1'],
    [{ kind: 'long_text', value: 'One\nTwo' }, 'One\nTwo'],
    [{ kind: 'number', value: '-3.25' }, '-3.25'],
    [{ kind: 'date', value: '2026-12-25' }, '2026-12-25'],
    [{ kind: 'choice', value: ['production', 'staging'] }, 'production,staging'],
    [{ kind: 'yes_no', value: true }, 'true'],
    [{ kind: 'yes_no', value: false }, 'false'],
  ])('writes %j as %j and reads it back', (value, written) => {
    expect(canonicalFieldValue(value)).toBe(written);
    expect(parseCanonicalFieldValue(value.kind, written)).toEqual(value);
  });

  it.each<[FieldValue['kind'], string]>([
    ['short_text', ''],
    ['number', 'twelve'],
    ['date', '2026-13-01'],
    ['choice', 'production,Staging'],
    ['choice', ''],
    ['yes_no', 'yes'],
  ])('reads nothing from a %s written as %j', (kind, text) => {
    expect(parseCanonicalFieldValue(kind, text)).toBeNull();
  });
});
