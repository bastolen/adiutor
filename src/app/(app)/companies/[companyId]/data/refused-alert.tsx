/**
 * @file Says why a download was refused, above a company's list of copies:
 * once, for the visit the refused download came back to.
 */
'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import Alert from '@/components/ui/alert';
import dropParameter from '@/components/ui/drop-parameter';

import { REFUSED_PARAM } from './refusals';

/**
 * Shows the reason inline and as a toast, and takes what asked for it out of
 * the address, so the next refresh of the page (making another copy) shows
 * the page without it. It's gone too when the reader comes back to a page
 * that was kept alive.
 *
 * @param props - Component props.
 * @param props.message - Why the download was refused.
 * @returns The alert, or nothing once the page was left.
 */
export default function RefusedAlert({ message }: { message: string }) {
  const [left, setLeft] = useState(false);
  // Whether the page is shown; Strict Mode sets the effect up again before the microtask runs.
  const shown = useRef(false);

  useLayoutEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      queueMicrotask(() => {
        if (!shown.current) {
          setLeft(true);
        }
      });
    };
  }, []);
  useEffect(() => dropParameter(REFUSED_PARAM), []);

  return left ? null : (
    <Alert tone="error" alsoToast>
      {message}
    </Alert>
  );
}
