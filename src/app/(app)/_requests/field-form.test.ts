/**
 * @file Tests for reading a request's custom fields from a submitted form.
 */
import { describe, expect, it } from 'vitest';

import { NOT_FILLED_CHOICE } from '@/lib/requests';

import { fieldInputName, fieldWasName, sentFields } from './field-form';

describe('sentFields', () => {
  it('reads each field’s value, a choice of several as a list, and what each started from', () => {
    const formData = new FormData();
    formData.append('request', '142');
    formData.append(fieldWasName('version'), '2.1');
    formData.append(fieldInputName('version'), '2.2');
    formData.append(fieldWasName('systems'), 'web');
    formData.append(fieldInputName('systems'), 'web');
    formData.append(fieldInputName('systems'), 'api');
    formData.append(fieldWasName('environment'), 'production');
    formData.append(fieldInputName('environment'), NOT_FILLED_CHOICE);
    // A text of a dash is a text, never read as "Not filled in".
    formData.append(fieldInputName('order_number'), '-');
    // A choice of several with nothing chosen sends nothing but where it started.
    formData.append(fieldWasName('regions'), '');

    const { filled, was } = sentFields(formData);

    expect(Object.fromEntries(filled)).toEqual({
      version: '2.2',
      systems: ['web', 'api'],
      environment: NOT_FILLED_CHOICE,
      order_number: '-',
    });
    expect(Object.fromEntries(was)).toEqual({
      version: '2.1',
      systems: 'web',
      environment: 'production',
      regions: '',
    });
  });

  it('leaves out names that aren’t a field’s, and files', () => {
    const formData = new FormData();
    formData.append('field.Not A Key', 'x');
    formData.append('field.', 'x');
    formData.append('was.x-y', 'x');
    formData.append(fieldInputName('upload'), new File(['x'], 'x.txt'));
    formData.append('fields.version', 'x');

    const { filled, was } = sentFields(formData);

    expect(filled.size).toBe(0);
    expect(was.size).toBe(0);
  });

  it('keeps the first value a field started from when it’s sent twice', () => {
    const formData = new FormData();
    formData.append(fieldWasName('version'), '2.1');
    formData.append(fieldWasName('version'), '9.9');

    expect(sentFields(formData).was.get('version')).toBe('2.1');
  });
});
