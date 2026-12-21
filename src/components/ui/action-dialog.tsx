/**
 * @file A button that opens a dialog with a short form for an important
 * action that needs extra input, e.g. typing an email address to confirm a
 * deletion or a password to deactivate an account. In the signed-in app its
 * success is a toast, so it's seen even when the action removes the button.
 * An action after which every page must start over (starting a sign-in as a
 * user) loads a page afresh instead, and the browser's other tabs load
 * theirs (`loadOnSuccess`); one that only changes how pages read for this
 * person (their language), or whose page is gone with what it deleted, loads
 * this tab alone (`loadEveryTab={false}`).
 * Hidden fields that must keep the value the dialog opened with (a version)
 * are `keptFields`.
 */
'use client';

import { useTranslations } from 'next-intl';
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { ReturnToField, useRecentConfirmation } from '@/components/auth/recent-confirmation';
import type { ActionResult } from '@/lib/action-result';

import Button, { type ButtonProps } from './button';
import loadFresh from './load-fresh';
import Modal, { useStaysOpenWhile } from './modal';
import ResultAlert from './result-alert';
import { useChangeButtonState } from './signed-in-as';
import { showToastAfterLoad, useToast } from './toast';
import useFocusAfterSuccess from './use-focus-after-success';
import { useTransientActionState, useTransientState } from './use-transient-state';

/**
 * Props for {@link ActionDialog}.
 */
interface ActionDialogProps {
  /** The server action to run with the form. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** Hidden fields to submit, e.g. IDs. */
  fields?: Record<string, string>;
  /**
   * Hidden fields that keep the value they had when the dialog opened, e.g.
   * the version of what it changes or the text an edit started from: a
   * refused change refreshes the page behind the open dialog, and with the
   * newer value a second press would overwrite a change the user never saw.
   * So a retry is refused too until the dialog is closed and opened again,
   * which takes them afresh.
   */
  keptFields?: Record<string, string>;
  /**
   * Text of the button that opens the dialog. Not used when the caller opens
   * the dialog itself (`open`), which renders no button.
   */
  triggerLabel?: string;
  /**
   * The opening button's name for screen readers when its text alone says too
   * little, e.g. "Edit Printers" for one of several "Edit" buttons. It starts
   * with the visible text, as WCAG 2.5.3 asks.
   */
  triggerAriaLabel?: string;
  /** Style of the button that opens the dialog. Defaults to `secondary`. */
  triggerVariant?: ButtonProps['variant'];
  /** The dialog's title, e.g. "Delete Jane's account?". */
  title: string;
  /** What will happen. */
  description: ReactNode;
  /** Text of the submit button, e.g. "Delete account". */
  confirmLabel: string;
  /** `danger` styles the submit button as destructive. Defaults to `danger`. */
  tone?: 'danger' | 'primary';
  /** The form's fields (labelled inputs). */
  children?: ReactNode;
  /**
   * The dialog's size: `md` (the default) for a form in one column, `wide` for one with several
   * fields side by side or Markdown to write (see `Modal`).
   */
  size?: 'md' | 'wide';
  /** Disables the opening button, e.g. when there's nothing to act on. */
  disabled?: boolean;
  /**
   * While `disabled`, keep the opening button focusable and ignoring presses
   * (`Button`'s `focusableWhenDisabled`), for one that its own action
   * disables, such as "Reset two-step verification" once nothing is left to
   * reset: a disabled button would lose keyboard focus after the refresh.
   * Signed in as a user, it's disabled all the same.
   */
  focusableWhenDisabled?: boolean;
  /**
   * ID of the text that explains the opening button, e.g. why it's turned
   * off (its `aria-describedby`). With `focusableWhenDisabled`, a keyboard or
   * screen-reader user reaches the button and hears the reason.
   */
  describedBy?: string;
  /**
   * Runs when the opening button is clicked, before the dialog opens; call
   * `event.preventDefault()` to keep it closed (e.g. to send the user to
   * confirm it's them first).
   */
  onTriggerClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /**
   * Send the user to confirm it's them before the dialog opens, when they
   * haven't lately (`useRecentConfirmation`), e.g. for "Make staff", whose
   * every role needs a recent confirmation. A server page can pass it,
   * unlike `onTriggerClick`.
   */
  confirmFirst?: boolean;
  /**
   * Whether the action is the user's own work, which stays allowed while a
   * staff member is signed in as them (see `useSignedInAs`). Every other
   * action's button renders disabled then, as the server refuses it.
   */
  allowedWhileSignedInAs?: boolean;
  /**
   * A page of the app to load afresh after a successful result
   * (`loadFresh`), for an action after which every page must start over,
   * such as starting a sign-in as a user: a navigation within the app would
   * keep the pages Next keeps alive, with the values from before. The
   * browser's other tabs load their own page afresh too (`everyTab`), since
   * the browser acts as someone else in them as well. The dialog stays open,
   * its button busy, until the page goes; the result's message is a toast on
   * the next page.
   */
  loadOnSuccess?: string;
  /**
   * Whether `loadOnSuccess` has the browser's other tabs load their page
   * afresh too. Defaults to `true`, which every change of who the browser
   * acts as needs; `false` for one that only changes how pages read.
   */
  loadEveryTab?: boolean;
  /**
   * Opens the dialog once when the page arrives, as if its button had been
   * pressed, e.g. for a link from an email that asks for a rating
   * (decision 0079). Focus goes to the button first, so closing the dialog
   * returns it there. A page kept alive and shown again doesn't open it a
   * second time, nor does a disabled button.
   */
  openOnArrival?: boolean;
  /**
   * Runs once the dialog opened on arrival (`openOnArrival`), e.g. to take
   * the parameter that asked for it out of the address (`dropParameter`).
   */
  onArrival?: () => void;
  /**
   * Whether the dialog is open, for a caller that opens it itself (e.g. from
   * an entry of a menu) instead of with the dialog's own button, which isn't
   * rendered then (with it, `triggerLabel` and the other button props do
   * nothing, and neither does `openOnArrival`). Keep it in `useTransientState`,
   * so it's closed when the user comes back to the page. Closing it (Cancel,
   * Escape, a success) calls `onOpenChange(false)`.
   */
  open?: boolean;
  /** Called when the dialog asks to open or close, with the new `open`; needed with `open`. */
  onOpenChange?: (open: boolean) => void;
  /**
   * What gets focus when a caller-opened dialog (`open`) closes, e.g. the
   * "⋯" button of the row that opened it. Without it (or when it's gone),
   * focus goes to what had it when the dialog opened.
   */
  returnFocusTo?: RefObject<HTMLElement | null>;
}

/**
 * The form inside an {@link ActionDialog}.
 *
 * @param props - Form props.
 * @param props.action - The server action.
 * @param props.fields - Hidden fields.
 * @param props.keptFields - Hidden fields that keep the value they had when the form mounted.
 * @param props.confirmLabel - Submit button text.
 * @param props.tone - Submit button style.
 * @param props.onDone - Called with the message after a successful result.
 * @param props.onCancel - Called when Cancel is pressed.
 * @param props.leaving - Whether a page is loading afresh after the action, which keeps it busy.
 * @param props.children - Form fields.
 */
function ActionDialogForm({
  action,
  fields,
  keptFields,
  confirmLabel,
  tone,
  onDone,
  onCancel,
  leaving,
  children,
}: Pick<ActionDialogProps, 'action' | 'confirmLabel' | 'children'> & {
  fields: Record<string, string>;
  keptFields: Record<string, string>;
  tone: 'danger' | 'primary';
  onDone: (message?: string) => void;
  onCancel: () => void;
  leaving: boolean;
}) {
  // Through the shared hook's `onSubmit`, so a refused submit (a wrong password) keeps the input.
  const t = useTranslations('common.actions');
  const [result, formAction, running, onSubmit] = useTransientActionState(action, null);
  const pending = running || leaving;
  // Taken once, when the dialog opens (closing unmounts the form), whatever the page shows later.
  const [kept] = useState(keptFields);

  useEffect(() => {
    if (result?.ok) {
      onDone(result.message);
    }
  }, [result, onDone]);

  useStaysOpenWhile(pending);

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {Object.entries(kept).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {/* The page and card to come back to, if the action sends the user to confirm first. */}
      <ReturnToField />
      <ResultAlert result={result} errorsOnly />
      {children}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={pending}>
          {t('cancel')}
        </Button>
        <Button type="submit" variant={tone} loading={pending}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Opens a {@link Modal} with a form posting to a server action. A failed
 * result is shown in the dialog, which stays open: inline only, without a
 * toast (see `InsideDialog`), in a new
 * alert each time, so the same refusal twice is announced and takes focus
 * twice. A successful one closes it, and its message is a toast in
 * the signed-in app (shown as soon as the action returns) or else shown next
 * to the button. Escape or Cancel closes it without submitting (not while the
 * action runs, whose result would be missed), and focus
 * returns to the button; if the action removed the button (e.g. "Make staff"
 * becoming "Remove staff access"), focus moves to its card's heading. With
 * `loadOnSuccess`, a successful result loads that page afresh instead.
 *
 * A caller can open it itself instead (`open`, `onOpenChange`), e.g. from an
 * entry of a row's menu: then there's no button, and focus returns to
 * `returnFocusTo` when it closes.
 */
export default function ActionDialog({
  action,
  fields = {},
  keptFields = {},
  triggerLabel = '',
  triggerAriaLabel = undefined,
  triggerVariant = 'secondary',
  title,
  description,
  confirmLabel,
  tone = 'danger',
  children = undefined,
  disabled = false,
  focusableWhenDisabled = false,
  describedBy = undefined,
  onTriggerClick = undefined,
  confirmFirst = false,
  allowedWhileSignedInAs = false,
  loadOnSuccess = undefined,
  loadEveryTab = true,
  size = 'md',
  openOnArrival = false,
  onArrival = undefined,
  open: callerOpen = undefined,
  onOpenChange = undefined,
  returnFocusTo = undefined,
}: ActionDialogProps) {
  const { askToConfirm } = useRecentConfirmation();
  const buttonState = useChangeButtonState({
    disabled,
    focusableWhenDisabled,
    allowedWhileSignedInAs,
  });
  const [ownOpen, setOwnOpen] = useTransientState(false);
  // Opened by its caller: no button of its own, and the caller decides when it's open.
  const callerOpens = callerOpen !== undefined;
  const open = callerOpens ? callerOpen : ownOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (callerOpens) {
        onOpenChange?.(next);
      } else {
        setOwnOpen(next);
      }
    },
    [callerOpens, onOpenChange, setOwnOpen],
  );
  const [message, setMessage] = useTransientState<string | null>(null);
  const showToast = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  // Set once the action worked, so this button going away afterwards can move focus.
  const succeededRef = useFocusAfterSuccess(containerRef);
  // Set once the action worked with `loadOnSuccess`, so the dialog stays busy until the page goes.
  const [leaving, setLeaving] = useTransientState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Refs survive a kept-alive page being hidden and shown, so it opens on arrival only once.
  const arrived = useRef(false);

  useEffect(() => {
    if (callerOpens || !openOnArrival || arrived.current || buttonState.disabled === true) {
      return;
    }
    arrived.current = true;
    // What has focus when it opens gets it back on close: the button, as if it had been pressed.
    triggerRef.current?.focus();
    setOpen(true);
    onArrival?.();
  }, [callerOpens, openOnArrival, onArrival, buttonState.disabled, setOpen]);

  // Toasts a success as soon as the action returns: the refresh may remove this button.
  // Errors stay in the dialog's `ResultAlert`, inline only (see `InsideDialog`).
  const run = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await action(previous, formData);
      if (next.ok && loadOnSuccess) {
        if (next.message) {
          showToastAfterLoad(next.message);
        }
        setLeaving(true);
        loadFresh(loadOnSuccess, { everyTab: loadEveryTab });
        return next;
      }
      if (showToast && next.ok) {
        if (next.message) {
          showToast(next.message);
        }
        succeededRef.current = true;
      }
      return next;
    },
    [action, showToast, loadOnSuccess, loadEveryTab, setLeaving, succeededRef],
  );

  return (
    <div
      ref={containerRef}
      className={callerOpens ? 'contents' : 'flex items-center justify-end gap-2'}
    >
      {message && (
        <span role="status" className="text-xs text-success">
          {message}
        </span>
      )}
      {!callerOpens && (
        <Button
          ref={triggerRef}
          variant={triggerVariant}
          size="sm"
          {...buttonState}
          aria-label={triggerAriaLabel}
          aria-describedby={describedBy}
          onClick={(event) => {
            onTriggerClick?.(event);
            if (event.defaultPrevented) {
              return;
            }
            if (confirmFirst && askToConfirm()) {
              return;
            }
            setMessage(null);
            setOpen(true);
          }}
        >
          {triggerLabel}
        </Button>
      )}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        size={size}
        finalFocus={
          returnFocusTo
            ? () => {
                const target = returnFocusTo.current;
                if (!target?.isConnected) {
                  return false;
                }
                target.focus();
                return true;
              }
            : undefined
        }
      >
        {/* Closing unmounts the form, so each opening starts with a fresh form state. */}
        <ActionDialogForm
          action={run}
          fields={fields}
          keptFields={keptFields}
          confirmLabel={confirmLabel}
          tone={tone}
          onDone={(done) => {
            if (loadOnSuccess) {
              // Stays open and busy until the page goes; the next page has the toast.
              return;
            }
            // With toasts, the toast already said it.
            setMessage(showToast || callerOpens ? null : (done ?? null));
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
          leaving={leaving}
        >
          {children}
        </ActionDialogForm>
      </Modal>
    </div>
  );
}
