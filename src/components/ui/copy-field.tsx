/**
 * @file A value someone copies to enter somewhere else, such as a callback
 * address to register at GitHub, shown among a form's fields but never
 * edited: whole, on as many lines as it needs, with a button that copies it.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import CopyButton from './copy-button';

/**
 * Props for {@link CopyField}.
 */
interface CopyFieldProps {
  /** What the value is, e.g. "Callback address". */
  label: string;
  /** The value. */
  value: string;
  /** Where it goes, below it. */
  description?: string;
}

/**
 * The value under its label, with Copy beside it, or below it on a phone.
 * It's text rather than a read-only field, so a long address isn't cut off
 * and isn't sent with the form.
 */
export default function CopyField({ label, value, description = undefined }: CopyFieldProps) {
  const t = useTranslations('common.actions');
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={description ? `${id}-description` : undefined}
      className="flex flex-col gap-1.5"
    >
      <p id={`${id}-label`} className="text-sm font-medium text-foreground">
        {label}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="min-w-0 rounded-lg border border-border bg-muted px-3 py-2 font-mono text-sm break-all text-foreground sm:flex-1">
          {value}
        </p>
        <CopyButton value={value} label={t('copy')} />
      </div>
      {description && (
        <p id={`${id}-description`} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}
