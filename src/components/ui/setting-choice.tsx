/**
 * @file A settings row whose choice is made on the row itself (decision
 * 0095): two short values side by side, for a setting that needs no
 * explanation, with a way back to the default it follows until one is chosen.
 * Anything with more choices, or that needs a word about what it does, gets a
 * `SettingDialog`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type MouseEvent, useCallback, useEffect, useId, useRef } from 'react';

import type { ActionResult } from '@/lib/action-result';
import cn from '@/lib/cn';

import { focusIsLost } from './focus-fallback';
import loadFresh from './load-fresh';
import ResultAlert from './result-alert';
import SettingRow from './setting-row';
import { useSignedInAs } from './signed-in-as';
import { focusRing, pressedItem } from './styles';
import { useTransientActionState, useTransientState } from './use-transient-state';

/** One of the values side by side. */
interface SettingChoiceOption {
  /** What the form sends. */
  value: string;
  /** Its name, e.g. "24-hour". */
  label: string;
  /** What the row shows while it's in effect, e.g. "14:05". */
  example: string;
}

/**
 * Props for {@link SettingChoice}.
 */
interface SettingChoiceProps {
  /** The setting's name: the row's, and the buttons' group's. */
  name: string;
  /** The form field that holds the choice. */
  field: string;
  /** The values, in order. */
  options: readonly SettingChoiceOption[];
  /** The value in effect now, chosen or the default's. */
  current: string;
  /** Whether it was chosen; otherwise it follows the default. */
  chosen: boolean;
  /** What the row says about it: while it follows the default, and once it was chosen. */
  notes: { followed: string; chosen: string };
  /** The way back to the default: what the form sends, the button's text and its name in full. */
  reset: { value: string; label: string; fullLabel: string };
  /** The server action that saves it; a success needs no message, the page it loads says so. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** The page to load afresh once it's saved, in this tab only. */
  loadOnSuccess: string;
  /** Whether the page just loaded because it was saved: the value in effect then has focus again. */
  saved?: boolean;
}

/**
 * A setting's row with its values as toggle buttons. Pressing one saves it at
 * once and loads the page afresh, so no page kept alive shows the old one.
 * While it follows the default the default's value is the pressed one, and
 * pressing it makes it the person's own choice; a value that was chosen does
 * nothing when it's pressed again. While it saves, the buttons stay focusable
 * and ignore presses, and the pressed one shows already; a refusal puts the
 * row back, with the error in it.
 */
export default function SettingChoice({
  name,
  field,
  options,
  current,
  chosen,
  notes,
  reset,
  action,
  loadOnSuccess,
  saved = false,
}: SettingChoiceProps) {
  const t = useTranslations('common.actions');
  const signedInAs = useSignedInAs();
  const formId = useId();
  const noteId = useId();
  const pressedRef = useRef<HTMLButtonElement>(null);
  // Refs survive a kept-alive page being hidden and shown, so focus moves only once.
  const arrived = useRef(false);
  const [picked, setPicked] = useTransientState<string | null>(null);
  // Set once it's saved, so the row stays busy until the page goes.
  const [leaving, setLeaving] = useTransientState(false);

  const run = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await action(previous, formData);
      if (next.ok) {
        setLeaving(true);
        loadFresh(loadOnSuccess, { everyTab: false });
      } else {
        setPicked(null);
      }
      return next;
    },
    [action, loadOnSuccess, setLeaving, setPicked],
  );
  const [result, formAction, pending, onSubmit] = useTransientActionState(run, null, {
    resetOnSuccess: false,
  });
  const busy = pending || leaving;

  useEffect(() => {
    // One frame later, like the card this row is in (`AnchoredSection`), and just before it, so the
    // card leaves the focus here: until then the notice that becomes the toast can have it.
    const frame = requestAnimationFrame(() => {
      // Only when nothing has focus: never away from what the person went on to.
      if (saved && !arrived.current && focusIsLost()) {
        pressedRef.current?.focus({ preventScroll: true });
      }
      arrived.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [saved]);

  const shown = options.find(({ value }) => value === (picked ?? current));

  /**
   * Ignores a press that has nothing to save, or comes while the last one is
   * being saved; otherwise shows the pressed value at once.
   *
   * @param event - The press.
   * @param value - The button's value.
   */
  const press = (event: MouseEvent<HTMLButtonElement>, value: string) => {
    if (busy || (chosen && value === current)) {
      event.preventDefault();
      return;
    }
    if (value !== reset.value) {
      setPicked(value);
    }
  };

  return (
    <SettingRow
      name={name}
      value={shown?.example}
      note={
        <>
          <span className="flex flex-wrap items-center gap-x-2">
            <span id={noteId}>{chosen ? notes.chosen : notes.followed}</span>
            {chosen && (
              <button
                type="submit"
                form={formId}
                name={field}
                value={reset.value}
                aria-label={reset.fullLabel}
                aria-disabled={busy || undefined}
                disabled={signedInAs}
                onClick={(event) => press(event, reset.value)}
                className={cn(
                  'inline-flex min-h-6 cursor-pointer items-center rounded-sm font-medium text-primary underline underline-offset-4 transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:text-muted-foreground aria-disabled:cursor-wait aria-disabled:text-muted-foreground',
                  focusRing,
                )}
              >
                {reset.label}
              </button>
            )}
          </span>
          <ResultAlert result={result} errorsOnly />
        </>
      }
    >
      <form id={formId} action={formAction} onSubmit={onSubmit}>
        <span role="status" className="sr-only">
          {busy ? t('saving') : ''}
        </span>
        <div
          role="group"
          aria-label={name}
          aria-describedby={noteId}
          aria-busy={busy || undefined}
          className="inline-flex gap-1 rounded-lg border border-border bg-muted p-1"
        >
          {options.map(({ value, label }) => {
            const pressed = value === shown?.value;
            return (
              <button
                key={value}
                ref={pressed ? pressedRef : undefined}
                type="submit"
                name={field}
                value={value}
                aria-pressed={pressed}
                aria-disabled={busy || undefined}
                disabled={signedInAs}
                onClick={(event) => press(event, value)}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed aria-disabled:cursor-wait',
                  focusRing,
                  pressedItem,
                  pressed
                    ? 'bg-surface text-foreground shadow-xs'
                    : 'text-muted-foreground hover:bg-surface/60 hover:text-foreground disabled:hover:bg-transparent disabled:hover:text-muted-foreground',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </form>
    </SettingRow>
  );
}
