/**
 * @file Labelled text input with an optional description. Forms report
 * errors with `Alert` / `ResultAlert`; only a field that reads what's typed
 * itself (`TimeField`) says under it that it can't.
 *
 * A client component because its ids come from `useId` (why: "Ids stay unique
 * across pages kept alive" in docs/design.md).
 */
'use client';

import { type ComponentProps, useId } from 'react';

import cn from '@/lib/cn';

import { fieldControl } from './styles';

/**
 * Props for {@link TextField}.
 */
type TextFieldProps = ComponentProps<'input'> & {
  /** Visible label text. */
  label: string;
  /** Help text below the input, read out with it. */
  description?: string;
  /** What's wrong with what was typed, in the description's place; announced when it appears. */
  error?: string;
};

/**
 * A text input with a visible label. The description is linked with
 * `aria-describedby`, so screen readers announce it with the field, and so is
 * the error that takes its place.
 */
export default function TextField({
  label,
  description = '',
  error = '',
  id,
  className = '',
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const descriptionId = `${inputId}-description`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={inputId}
        aria-describedby={error || description ? descriptionId : undefined}
        aria-invalid={error ? true : undefined}
        className={cn(fieldControl, 'h-10 aria-invalid:border-danger', className)}
        {...props}
      />
      {error ? (
        <p id={descriptionId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : (
        description && (
          <p id={descriptionId} className="text-xs text-muted-foreground">
            {description}
          </p>
        )
      )}
    </div>
  );
}
