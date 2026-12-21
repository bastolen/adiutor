/**
 * @file A field for a time of day that follows the reader's time format
 * (decision 0095). The browser's own `type="time"` follows the device's
 * clock instead, whatever the page around it shows.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type ChangeEvent, useState } from 'react';

import useReaderTimes from '@/lib/i18n/reader-times';
import { clockTime, minutesOfTypedTime } from '@/lib/slas';

import TextField from './text-field';

/** The time the hint gives as an example, in minutes after midnight: half past nine. */
const EXAMPLE_MINUTES = 9 * 60 + 30;

/**
 * Props for {@link TimeField}.
 */
interface TimeFieldProps {
  /** Visible label text. */
  label: string;
  /** The form field; it's sent as `HH:MM` on a 24-hour clock, whichever clock is shown. */
  name: string;
  /** The time it starts with, in minutes after midnight. */
  defaultMinutes: number;
}

/**
 * A required time, typed as people write one ("9", "930", "9.30", "9 pm") and
 * tidied into the reader's time format when they leave the field. Something
 * that isn't a time stays as it was typed, with what to type under it, and
 * keeps the form from being sent.
 */
export default function TimeField({ label, name, defaultMinutes }: TimeFieldProps) {
  const t = useTranslations('common.timeField');
  const times = useReaderTimes();
  const [text, setText] = useState(() => times.clockTime(defaultMinutes));
  // Only once they leave the field or send the form: never while they're still typing.
  const [showsProblem, setShowsProblem] = useState(false);
  const minutes = minutesOfTypedTime(text);
  const example = times.clockTime(EXAMPLE_MINUTES);
  const problem = t('invalid', { example });

  /**
   * Takes what's typed, and has the browser hold the form back while it isn't a time.
   *
   * @param event - The change.
   */
  const type = (event: ChangeEvent<HTMLInputElement>) => {
    const { currentTarget } = event;
    const typed = currentTarget.value;
    // An empty field is `required`'s to refuse.
    currentTarget.setCustomValidity(
      typed !== '' && minutesOfTypedTime(typed) === null ? problem : '',
    );
    setText(typed);
    setShowsProblem(false);
  };

  return (
    <div>
      <TextField
        label={label}
        description={t('hint', { example })}
        error={showsProblem && minutes === null ? problem : ''}
        value={text}
        onChange={type}
        onBlur={() => {
          if (minutes === null) {
            setShowsProblem(true);
          } else {
            setText(times.clockTime(minutes));
          }
        }}
        onInvalid={() => setShowsProblem(true)}
        autoComplete="off"
        required
      />
      <input type="hidden" name={name} value={minutes === null ? '' : clockTime(minutes)} />
    </div>
  );
}
