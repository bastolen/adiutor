/**
 * @file The "⋯" menu at the end of a list's line (a checklist item, a
 * subtask): one icon button that opens the line's actions, so the line stays
 * calm instead of showing a row of buttons. An entry runs a server action
 * (with a confirmation first when it asks for one), or just tells its caller
 * (`onSelect`), e.g. to open an edit dialog. Results are shown as
 * `RowAction`'s are: a success is a toast, an error a toast and a line beside
 * the button, and focus never falls to `<body>` when the action removes the
 * line.
 */
'use client';

import { Ellipsis } from 'lucide-react';
import { type Ref, type RefObject, useCallback, useRef, useTransition } from 'react';

import type { ActionResult } from '@/lib/action-result';
import cn from '@/lib/cn';

import Button from './button';
import ConfirmDialog from './confirm-dialog';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from './dropdown-menu';
import { useChangeButtonState } from './signed-in-as';
import { useToast } from './toast';
import useFocusAfterSuccess from './use-focus-after-success';
import { useTransientState } from './use-transient-state';

/** The question a {@link RowMenu} entry asks before it runs, as `ConfirmDialog` words it. */
export interface RowMenuConfirm {
  /** The question, e.g. "Remove this item?". */
  title: string;
  /** What will happen. */
  description: string;
  /** Text of the confirming button. Defaults to the entry's label. */
  confirmLabel?: string;
  /** Text of the button that closes the question. Defaults to "Cancel". */
  cancelLabel?: string;
}

/** What every entry of a {@link RowMenu} has. */
interface RowMenuItemBase {
  /** A key that's unique within the menu. */
  key: string;
  /** The entry's text. */
  label: string;
  /** Turns the entry off, e.g. "Move up" on the first line. */
  disabled?: boolean;
  /** `danger` colours the entry as destructive. */
  tone?: 'danger';
}

/** An entry that only tells the caller it was picked, e.g. to open an edit dialog. */
export interface RowMenuSelectItem extends RowMenuItemBase {
  /** Called when the entry is picked. */
  onSelect: () => void;
  /**
   * Set when `onSelect` opens a dialog: the menu then doesn't give focus back
   * to its button as it closes, which would fight the dialog for it. Give the
   * dialog `returnFocusTo` the menu's `buttonRef`, so closing it returns focus
   * to the button.
   */
  opensDialog?: boolean;
}

/** An entry that runs a server action. */
export interface RowMenuActionItem extends RowMenuItemBase {
  /** The server action to run. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** Fields to submit with it, e.g. IDs. Defaults to none. */
  fields?: Record<string, string>;
  /** Ask first; focus returns to the menu's button when the question closes. */
  confirm?: RowMenuConfirm;
  /** The toast after it worked, naming the line. Defaults to the action's message. */
  doneMessage?: string;
}

/** One entry of a {@link RowMenu}: it runs an action, or tells its caller. */
export type RowMenuItem = RowMenuSelectItem | RowMenuActionItem;

/**
 * Props for {@link RowMenu}.
 */
interface RowMenuProps {
  /** The button's name, which also names the menu, e.g. "Actions for AD-1-2". */
  label: string;
  /** The entries, in order. */
  items: readonly RowMenuItem[];
  /**
   * A ref to the button, for a dialog an entry opens (`opensDialog`) to
   * return focus to when it closes (`ActionDialog`'s `returnFocusTo`).
   */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /**
   * Whether the entries' changes are the user's own work, which stays allowed
   * while a staff member is signed in as them (see `useSignedInAs`). Every
   * other menu renders turned off then, as the server refuses the changes.
   */
  allowedWhileSignedInAs?: boolean;
}

/**
 * Whether an entry runs a server action.
 *
 * @param item - The entry.
 * @returns Whether it does.
 */
function isActionItem(item: RowMenuItem): item is RowMenuActionItem {
  return 'action' in item;
}

/**
 * Sets a ref to an element, whichever kind of ref it is.
 *
 * @param ref - The ref.
 * @param element - The element.
 */
function assignRef<T>(ref: Ref<T> | undefined, element: T | null): void {
  if (typeof ref === 'function') {
    ref(element);
  } else if (ref) {
    // eslint-disable-next-line no-param-reassign -- setting a ref's current is how a ref is assigned
    ref.current = element;
  }
}

/**
 * A "⋯" icon button, named by `label` (`aria-label`), that opens a menu of
 * the line's actions (Radix brings the arrow keys, typeahead and Escape,
 * which closes it with focus back on the button). An entry with an action
 * runs it in a transition: the button is busy (`aria-busy`, a spinner in
 * place of the dots), not disabled, so it keeps focus, and the menu doesn't
 * open then. With `confirm` the entry asks first, in a dialog that returns
 * focus to the button. In the signed-in app a success is a toast, shown as
 * soon as the action returns, before a refresh can remove the line; an error
 * is a toast and a line beside the button (`role="alert"`). If the action
 * removed the line while focus was on its button, focus moves to its
 * section's or card's heading (`restoreFocusIfLost`). The menu's open state
 * and the messages are transient, so they're gone when the reader comes back
 * to the page. Signed in as a user, the button is turned off unless the
 * changes are the user's own work.
 */
export default function RowMenu({
  label,
  items,
  buttonRef = undefined,
  allowedWhileSignedInAs = false,
}: RowMenuProps) {
  const showToast = useToast();
  const buttonState = useChangeButtonState({
    disabled: false,
    focusableWhenDisabled: false,
    allowedWhileSignedInAs,
  });
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useTransientState(false);
  // The entry whose question is open, and the question's own open state (kept apart, so it can close).
  const [confirmingKey, setConfirmingKey] = useTransientState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useTransientState(false);
  const [result, setResult] = useTransientState<ActionResult | null>(null);
  const containerRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // Set once an action worked, so the line going away afterwards can move focus.
  const succeededRef = useFocusAfterSuccess(containerRef);
  // Set when an entry that opens a dialog was picked: the dialog takes focus, not the menu.
  const handedOver = useRef(false);

  const run = useCallback(
    (item: RowMenuActionItem) => {
      const formData = new FormData();
      Object.entries(item.fields ?? {}).forEach(([name, value]) => formData.append(name, value));
      setResult(null);
      startTransition(async () => {
        const next = await item.action(null, formData);
        // Toasts as soon as the action returns: the refresh that comes with it may remove the line.
        if (showToast) {
          const message = next.ok ? (item.doneMessage ?? next.message) : next.message;
          if (message) {
            showToast(message, { tone: next.ok ? 'success' : 'error' });
          }
        }
        succeededRef.current = next.ok;
        setResult(next);
      });
    },
    [setResult, showToast, succeededRef],
  );

  const confirming = items.find((item) => item.key === confirmingKey);
  // With toasts, a success is only a toast; an error stays here too.
  const message = result?.message && !(result.ok && showToast) && (
    <span
      role={result.ok ? 'status' : 'alert'}
      className={cn(
        'max-w-44 text-xs wrap-anywhere',
        result.ok ? 'text-success' : 'font-medium text-danger',
      )}
    >
      {result.message}
    </span>
  );

  return (
    <span ref={containerRef} className="inline-flex items-center gap-2">
      {message}
      <MenuRoot open={open} onOpenChange={(next) => setOpen(next && !pending)}>
        <MenuTrigger asChild>
          <Button
            ref={(element) => {
              triggerRef.current = element;
              assignRef(buttonRef, element);
            }}
            variant="ghost"
            loading={pending}
            {...buttonState}
            aria-label={label}
            className="size-8 min-h-8 rounded-md p-0 text-muted-foreground"
          >
            {/* While busy, the spinner takes the dots' place. */}
            {!pending && <Ellipsis aria-hidden="true" />}
          </Button>
        </MenuTrigger>
        <MenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (handedOver.current) {
              handedOver.current = false;
              event.preventDefault();
            }
          }}
        >
          {items.map((item) => (
            <MenuItem
              key={item.key}
              disabled={item.disabled}
              className={cn(item.tone === 'danger' && 'text-danger')}
              onSelect={() => {
                if (!isActionItem(item)) {
                  handedOver.current = item.opensDialog === true;
                  item.onSelect();
                } else if (item.confirm) {
                  handedOver.current = true;
                  setConfirmingKey(item.key);
                  setConfirmOpen(true);
                } else {
                  run(item);
                }
              }}
            >
              {item.label}
            </MenuItem>
          ))}
        </MenuContent>
      </MenuRoot>
      {confirming && isActionItem(confirming) && confirming.confirm && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          // Closing the question gives focus back to the button (the menu's own return was held back).
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
          title={confirming.confirm.title}
          description={confirming.confirm.description}
          confirmLabel={confirming.confirm.confirmLabel ?? confirming.label}
          cancelLabel={confirming.confirm.cancelLabel}
          tone={confirming.tone === 'danger' ? 'danger' : 'primary'}
          onConfirm={() => run(confirming)}
        />
      )}
    </span>
  );
}
