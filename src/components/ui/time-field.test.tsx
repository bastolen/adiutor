/**
 * @file Tests for the time field: shown in the reader's time format, tidied
 * when it's left, sent as `HH:MM`, and refusing what isn't a time.
 */
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Locale } from '@/lib/i18n/locales';
import type { DefaultTimeFormat } from '@/lib/i18n/time-formats';

import renderInLocale from '../../../tests/i18n/render';
import TimeField from './time-field';

/**
 * Renders the field in a form, starting on half past five in the afternoon.
 *
 * @param locale - The reader's language.
 * @param timeFormat - Their time format.
 * @returns The user typing, the field, and what the form sent last.
 */
function renderField(locale: Locale = 'en-US', timeFormat: DefaultTimeFormat = '24h') {
  const sent = vi.fn<(value: FormDataEntryValue | null) => void>();
  renderInLocale(
    locale,
    <form
      onSubmit={(event) => {
        event.preventDefault();
        sent(new FormData(event.currentTarget).get('opensAt'));
      }}
    >
      <TimeField label="Opens at" name="opensAt" defaultMinutes={1050} />
      <button type="submit">Save</button>
    </form>,
    undefined,
    timeFormat,
  );
  return { user: userEvent.setup(), field: screen.getByLabelText('Opens at'), sent };
}

/** The spaces `Intl` puts in a time, as ordinary ones. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('TimeField', () => {
  it.each([
    ['en-US', '24h', '17:30', 'For example, 09:30.'],
    ['en-US', '12h', '5:30 PM', 'For example, 9:30 AM.'],
    ['nl-NL', 'auto', '17:30', 'Bijvoorbeeld 9:30.'],
    ['nl-NL', '12h', '5:30 p.m.', 'Bijvoorbeeld 9:30 a.m.'],
    ['es-ES', 'auto', '17:30', 'Por ejemplo, 9:30.'],
    ['es-ES', '12h', '5:30 p. m.', 'Por ejemplo, 9:30 a. m.'],
  ] as const)('in %s on %s it shows %s', async (locale, timeFormat, shown, hint) => {
    const { user, field, sent } = renderField(locale, timeFormat);

    expect(plain((field as HTMLInputElement).value)).toBe(shown);
    expect(plain(screen.getByText(/30/).textContent)).toContain(hint.replace(/\.$/, ''));
    // What it shows is what it reads: leaving it as it is sends the same time.
    await user.click(field);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sent).toHaveBeenLastCalledWith('17:30');
  });

  it('tidies what was typed when it’s left', async () => {
    const { user, field } = renderField('en-US', '12h');

    await user.clear(field);
    await user.type(field, '2130');
    expect(field).toHaveValue('2130');
    await user.tab();

    expect(plain((field as HTMLInputElement).value)).toBe('9:30 PM');
  });

  it('sends the time when Enter is pressed in the field', async () => {
    const { user, field, sent } = renderField();

    await user.clear(field);
    await user.type(field, '9{Enter}');

    expect(sent).toHaveBeenLastCalledWith('09:00');
  });

  it('keeps what isn’t a time, says what to type and holds the form back', async () => {
    const { user, field, sent } = renderField();

    await user.clear(field);
    await user.type(field, '25:00');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();

    expect(field).toHaveValue('25:00');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a time, like 09:30.');
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('Enter a time, like 09:30.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sent).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, '9.15');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(sent).toHaveBeenLastCalledWith('09:15');
  });

  it('wants a time', async () => {
    const { user, field, sent } = renderField();

    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a time, like 09:30.');
  });
});
