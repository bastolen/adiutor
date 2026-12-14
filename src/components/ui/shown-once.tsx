/**
 * @file A value that's shown once, right after it was made, and never again:
 * an access token, a webhook's signing secret, an invite link. It takes the
 * place of the form in the dialog that made it.
 */
'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import cn from '@/lib/cn';

import Button from './button';
import CopyButton from './copy-button';
import { useIgnoresClicksBeside } from './modal';
import { fieldControl } from './styles';

/** Props for {@link ShownOnce}. */
interface ShownOnceProps {
  /** What was made, announced when the value appears, e.g. "Access token made." */
  made: ReactNode;
  /** That it won't be shown again, and what to do with it. */
  description: string;
  /** The value's name, for its field, e.g. "Access token". */
  label: string;
  /** The value. */
  value: string;
  /** Text of the button that copies it, e.g. "Copy token". */
  copyLabel: string;
  /** Closes the dialog it's in: the value is never shown again. */
  onClose: () => void;
}

/**
 * Says what was made and that it won't be shown again, with the value in a
 * read-only field (selected on focus), a button that copies it and Done. A
 * click beside the dialog it's in doesn't close that while it shows, so the
 * value isn't lost by accident; Escape, the close button and Done do.
 */
export default function ShownOnce({
  made,
  description,
  label,
  value,
  copyLabel,
  onClose,
}: ShownOnceProps) {
  const t = useTranslations('common.actions');
  useIgnoresClicksBeside();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success-soft p-4">
        <p role="status" className="text-sm font-medium text-success">
          {made}
        </p>
        <p className="text-sm text-foreground">{description}</p>
        {/* On a phone the button goes below the field, which then has room for the value. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            aria-label={label}
            readOnly
            value={value}
            onFocus={(event) => event.currentTarget.select()}
            className={cn(fieldControl, 'h-10 min-w-0 font-mono sm:flex-1')}
          />
          <CopyButton value={value} label={copyLabel} />
        </div>
      </div>
      <div className="flex flex-col sm:flex-row sm:justify-end">
        <Button variant="primary" onClick={onClose}>
          {t('done')}
        </Button>
      </div>
    </div>
  );
}
