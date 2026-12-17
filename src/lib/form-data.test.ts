/**
 * @file Tests for reading text fields from submitted forms.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../tests/cpu-time';
import field, { checkboxChanges, fieldValues, localeField, textFields } from './form-data';

describe('field', () => {
  it('returns a text value unchanged, without trimming', () => {
    const formData = new FormData();
    formData.set('name', '  Jane Doe ');
    expect(field(formData, 'name')).toBe('  Jane Doe ');
  });

  it('returns an empty string for a missing field', () => {
    expect(field(new FormData(), 'name')).toBe('');
  });

  it('returns an empty string for a file', () => {
    const formData = new FormData();
    formData.set('avatar', new File(['content'], 'avatar.txt', { type: 'text/plain' }));
    expect(field(formData, 'avatar')).toBe('');
  });
});

describe('textFields', () => {
  it('reads each field’s first text value by name in one pass, leaving files out', () => {
    const formData = new FormData();
    formData.append('types', 'bug');
    formData.append('counting.bug', 'all_days');
    formData.append('types', 'hotfix');
    formData.append('file', new File(['x'], 'x.txt'));

    expect(Object.fromEntries(textFields(formData))).toEqual({
      types: 'bug',
      'counting.bug': 'all_days',
    });
  });
});

describe('fieldValues', () => {
  it('returns every text value of a field, in order, leaving files out', () => {
    const formData = new FormData();
    formData.append('assignee', 'first');
    formData.append('assignee', new File(['x'], 'x.txt'));
    formData.append('assignee', 'second');

    expect(fieldValues(formData, 'assignee')).toEqual(['first', 'second']);
  });

  it('returns nothing for a missing field', () => {
    expect(fieldValues(new FormData(), 'assignee')).toEqual([]);
  });
});

describe('checkboxChanges', () => {
  /**
   * Builds a dialog's form.
   *
   * @param ticked - The values ticked.
   * @param was - The values ticked when it opened.
   * @returns The form.
   */
  const dialogForm = (ticked: string[], was: string[]) => {
    const formData = new FormData();
    ticked.forEach((value) => formData.append('tag', value));
    was.forEach((value) => formData.append('was_tag', value));
    return formData;
  };

  it('gives what was ticked newly and what no longer is, each once, in the order sent', () => {
    expect(
      checkboxChanges(dialogForm(['c', 'kept', 'a', 'c'], ['kept', 'gone', 'gone', 'b']), 'tag'),
    ).toEqual({ add: ['c', 'a'], remove: ['gone', 'b'] });
  });

  it('changes nothing when the dialog was left as it opened, or sent nothing', () => {
    expect(checkboxChanges(dialogForm(['a', 'b'], ['b', 'a']), 'tag')).toEqual({
      add: [],
      remove: [],
    });
    expect(checkboxChanges(new FormData(), 'tag')).toEqual({ add: [], remove: [] });
  });

  it('compares long lists in linear time', () => {
    const many = Array.from({ length: 100_000 }, (_, index) => `value-${index}`);
    const form = dialogForm(many, many.slice(1));

    // Linear work takes a tenth of a second or less; comparing them pair by pair took seconds.
    const { result, ms } = cpuTimeOf(() => checkboxChanges(form, 'tag'));

    expect(result).toEqual({ add: ['value-0'], remove: [] });
    expect(ms).toBeLessThan(1000);
  });
});

describe('localeField', () => {
  it('reads one of the languages', () => {
    const formData = new FormData();
    formData.set('locale', 'es-ES');
    expect(localeField(formData)).toBe('es-ES');
  });

  it('ignores anything else, or nothing', () => {
    const formData = new FormData();
    formData.set('locale', 'fr-FR');
    expect(localeField(formData)).toBeUndefined();
    expect(localeField(new FormData())).toBeUndefined();
  });
});
