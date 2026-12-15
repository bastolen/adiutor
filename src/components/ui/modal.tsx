/**
 * @file Modal dialog for short tasks (forms, setup steps), and, large, for
 * something to write with room, built on Radix Dialog. Its content knows
 * it's inside a dialog (`InsideDialog`), so an error it shows inline raises
 * no toast above the dialog.
 */
'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog } from 'radix-ui';
import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useRef } from 'react';

import cn from '@/lib/cn';

import Button from './button';
import { InsideDialog } from './inside-dialog';

/**
 * Classes per size of the dialog's panel. `md`, for nearly every dialog, is
 * up to 36rem wide, which suits a form in one column (a pair of short fields,
 * such as two dates, may share a row) and keeps its explanations short and
 * readable, and as tall as its content, which scrolls when the window is
 * lower; `wide` is the same up to 48rem wide, for several fields side by side
 * (an SLA's times per request type) and for Markdown to write or read (a
 * saved reply, a text's earlier versions). `large` is for something to write
 * with room: as tall as the window allows and up to 60rem wide, with its
 * content filling the height (the content scrolls what's too tall itself); on
 * a narrow screen it's the whole screen, without a border or round corners.
 * `viewer` is the same, up to 90rem wide, for a file to look at.
 */
const sizeClasses = {
  md: 'max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl gap-5 overflow-y-auto rounded-xl border p-6',
  wide: 'max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl gap-5 overflow-y-auto rounded-xl border p-6',
  large:
    'h-dvh w-full gap-4 p-4 sm:h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] sm:max-w-[60rem] sm:rounded-xl sm:border sm:p-6',
  viewer:
    'h-dvh w-full gap-3 p-3 sm:h-[calc(100dvh-3rem)] sm:w-[calc(100%-3rem)] sm:max-w-[90rem] sm:rounded-xl sm:border sm:p-4',
} as const;

/**
 * Props for {@link Modal}.
 */
interface ModalProps {
  /** Whether the dialog is open. */
  open: boolean;
  /** Called when it should open or close (Escape, the close button, clicking outside). */
  onOpenChange: (open: boolean) => void;
  /** The dialog's title. */
  title: string;
  /** Short explanation below the title. */
  description?: ReactNode;
  /**
   * The panel's size. Defaults to `md`; `wide` is wider, for several fields side by side and for
   * Markdown to write or read; `large` and `viewer` fill most of the window.
   */
  size?: keyof typeof sizeClasses;
  /**
   * Takes the focus when the dialog opens, instead of the dialog's first
   * control: for a dialog that's opened to go on with something, such as a
   * text that's being written.
   */
  initialFocus?: () => void;
  /**
   * Takes the focus when the dialog closes, instead of what opened it: for
   * when that isn't where it was any more, or for what the dialog asked for
   * to happen at that moment (so nothing takes the focus afterwards). It
   * returns `false` when it has nothing to focus after all: what opened the
   * dialog gets the focus back, as without it.
   */
  finalFocus?: () => boolean | void;
  /** The dialog's content. */
  children: ReactNode;
}

/** What something in a dialog tells it. */
interface DialogNotes {
  /** Whether its action is running. */
  running: (now: boolean) => void;
  /** Whether a click beside the dialog leaves it open. */
  ignoresClicksBeside: (now: boolean) => void;
}

/** Tells the dialog something is in how it may close; `null` outside a dialog. */
const DialogNotesContext = createContext<DialogNotes | null>(null);

/**
 * Keeps the dialog a form is in open while its action runs: Escape, the
 * close button and clicking outside do nothing then, so nobody misses how it
 * ended, such as a refusal that only shows in the dialog. Does nothing for a
 * form outside a dialog.
 *
 * @param running - Whether the action is running.
 */
export function useStaysOpenWhile(running: boolean): void {
  const notes = useContext(DialogNotesContext);
  useLayoutEffect(() => {
    notes?.running(running);
    // Closed after a success, or hidden with its page: nothing runs in it any more.
    return () => notes?.running(false);
  }, [notes, running]);
}

/**
 * Keeps the dialog something is in open when someone clicks beside it, for
 * what can't be shown again (`ShownOnce`): only a deliberate close (Escape,
 * the close button, a button of its own) makes it go. Does nothing outside a
 * dialog.
 */
export function useIgnoresClicksBeside(): void {
  const notes = useContext(DialogNotesContext);
  useLayoutEffect(() => {
    notes?.ignoresClicksBeside(true);
    return () => notes?.ignoresClicksBeside(false);
  }, [notes]);
}

/**
 * A dialog following the WAI-ARIA dialog pattern: focus moves into it and
 * stays there, Escape or the close button closes it, and focus returns to
 * what opened it (also when it's opened from code rather than a trigger).
 * An error shown in it (`ResultAlert`, `Alert`'s `alsoToast`) stays inline,
 * without a toast (see `InsideDialog`), so one Escape always closes the dialog.
 * Use `ConfirmDialog` for yes/no questions instead.
 *
 * A caller can say what gets the focus instead, when it opens
 * (`initialFocus`) and when it closes (`finalFocus`); focus never stays
 * behind on the page, or on nothing.
 */
export default function Modal({
  open,
  onOpenChange,
  title,
  description = undefined,
  size = 'md',
  initialFocus = undefined,
  finalFocus = undefined,
  children,
}: ModalProps) {
  const t = useTranslations('common.actions');
  /** What had focus when the dialog opened, to return focus to on close. */
  const opener = useRef<HTMLElement | null>(null);
  // Refs, not state: what's in the dialog is never rendered again because of them.
  const running = useRef(false);
  const ignoresClicksBeside = useRef(false);
  const notes = useMemo<DialogNotes>(
    () => ({
      /**
       * Notes whether the action of the form in it runs.
       *
       * @param now - Whether it does.
       */
      running: (now) => {
        running.current = now;
      },
      /**
       * Notes whether a click beside it leaves it open.
       *
       * @param now - Whether it does.
       */
      ignoresClicksBeside: (now) => {
        ignoresClicksBeside.current = now;
      },
    }),
    [],
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next || !running.current) {
          onOpenChange(next);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
        <Dialog.Content
          onOpenAutoFocus={(event) => {
            opener.current = document.activeElement as HTMLElement | null;
            if (initialFocus) {
              event.preventDefault();
              initialFocus();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (finalFocus && finalFocus() !== false) {
              event.preventDefault();
            } else if (opener.current?.isConnected) {
              event.preventDefault();
              opener.current.focus();
            }
          }}
          onPointerDownOutside={(event) => {
            if (ignoresClicksBeside.current) {
              event.preventDefault();
            }
          }}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex -translate-x-1/2 -translate-y-1/2 flex-col border-border bg-raised shadow-xl data-[state=open]:animate-pop-in',
            sizeClasses[size],
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <Dialog.Title className="text-lg font-semibold wrap-anywhere text-foreground">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="text-sm text-muted-foreground">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" aria-label={t('close')} className="-mt-1 -mr-2">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <DialogNotesContext value={notes}>
            <InsideDialog>{children}</InsideDialog>
          </DialogNotesContext>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
