/**
 * @file Tests for the button that opens a dialog with a short form for an
 * action: an opening button that its own action disables keeps keyboard
 * focus and ignores presses, except while signed in as a user; a refused
 * action is shown in the dialog only, anew each time, and one Escape closes
 * the dialog. A caller can open it itself, without a button, and decide where
 * focus goes when it closes.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';

import ActionDialog from './action-dialog';
import { SignedInAsMarker } from './signed-in-as';
import { Toaster } from './toast';
import { useTransientState } from './use-transient-state';

/**
 * "Reset two-step verification", which its own action turns off once nothing
 * is left to reset.
 *
 * @param props - Harness props.
 * @param props.nothingLeft - Whether nothing is left to reset.
 * @returns The action dialog.
 */
function ResetMfa({ nothingLeft }: { nothingLeft: boolean }) {
  return (
    <ActionDialog
      action={vi.fn()}
      triggerLabel="Reset two-step verification"
      title="Reset Jane's two-step verification?"
      description="She signs in with her password only until she sets it up again."
      confirmLabel="Reset"
      disabled={nothingLeft}
      focusableWhenDisabled
    />
  );
}

describe('ActionDialog', () => {
  it('opens its dialog from the button', async () => {
    const user = userEvent.setup();
    render(<ResetMfa nothingLeft={false} />);

    await user.click(screen.getByRole('button', { name: 'Reset two-step verification' }));

    expect(
      screen.getByRole('dialog', { name: "Reset Jane's two-step verification?" }),
    ).toBeInTheDocument();
  });

  it('keeps focus on a button its own action disables, which then opens nothing', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ResetMfa nothingLeft={false} />);
    const button = screen.getByRole('button', { name: 'Reset two-step verification' });
    button.focus();

    // The refresh after the action: nothing is left to reset.
    rerender(<ResetMfa nothingLeft />);

    expect(button).toHaveFocus();
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('points its button to the text that explains it', () => {
    render(
      <>
        <ActionDialog
          action={vi.fn()}
          triggerLabel="Add to company"
          title="Add Jane to a company"
          description="She becomes a member right away."
          confirmLabel="Add to company"
          disabled
          focusableWhenDisabled
          describedBy="why-off"
        />
        <p id="why-off">This account is deactivated. Reactivate it first.</p>
      </>,
    );

    const button = screen.getByRole('button', { name: 'Add to company' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('This account is deactivated. Reactivate it first.');
  });

  it('has no description unless it’s given one', () => {
    render(<ResetMfa nothingLeft={false} />);

    expect(screen.getByRole('button', { name: 'Reset two-step verification' })).not.toHaveAttribute(
      'aria-describedby',
    );
  });

  it('opens on arrival once, from its focused button, which gets focus back on close', async () => {
    const user = userEvent.setup();
    const onArrival = vi.fn();
    /**
     * The dialog that opens on arrival, as a page that may be hidden and shown again.
     *
     * @param props - Harness props.
     * @param props.shown - Whether the page is shown.
     * @returns The action dialog, while shown.
     */
    function Arriving({ shown }: { shown: boolean }) {
      return (
        <div hidden={!shown}>
          <ActionDialog
            action={vi.fn()}
            triggerLabel="Rate this request"
            title="Rate this request"
            description="How did it go?"
            confirmLabel="Send rating"
            tone="primary"
            openOnArrival
            onArrival={onArrival}
          />
        </div>
      );
    }
    const { rerender } = render(<Arriving shown />);

    expect(await screen.findByRole('dialog', { name: 'Rate this request' })).toBeInTheDocument();
    expect(onArrival).toHaveBeenCalledOnce();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rate this request' })).toHaveFocus();
    rerender(<Arriving shown={false} />);
    rerender(<Arriving shown />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onArrival).toHaveBeenCalledOnce();
  });

  it('is disabled all the same while signed in as a user', () => {
    render(
      <>
        <SignedInAsMarker />
        <ResetMfa nothingLeft={false} />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Reset two-step verification' })).toBeDisabled();
  });

  it('can’t be closed while its action runs, so a refusal is never missed', async () => {
    const user = userEvent.setup();
    /** Answers the action with a refusal. */
    let refuse: (result: ActionResult) => void = () => undefined;
    const action = vi.fn(
      () =>
        new Promise<ActionResult>((resolve) => {
          refuse = resolve;
        }),
    );
    render(
      <ActionDialog
        action={action}
        triggerLabel="Edit"
        title="Mail server"
        description="Tried first."
        confirmLabel="Save"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(action).toHaveBeenCalledOnce());

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Mail server' })).toBeVisible();

    await act(async () => refuse({ ok: false, message: 'The server refused the login.' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The server refused the login.');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a refusal in the dialog only, anew each time, and closes with one Escape', async () => {
    const user = userEvent.setup();
    // The same refusal every time, as a new result, like a wrong password typed twice.
    const action = vi.fn(async () => ({
      ok: false as const,
      message: 'That password is incorrect.',
    }));
    render(
      <>
        <Toaster />
        <ActionDialog
          action={action}
          triggerLabel="Deactivate"
          title="Deactivate your account?"
          description="You're signed out on every device right away."
          confirmLabel="Deactivate my account"
        />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = screen.getByRole('dialog', { name: 'Deactivate your account?' });
    const submit = within(dialog).getByRole('button', { name: 'Deactivate my account' });

    await user.click(submit);
    const first = await within(dialog).findByRole('alert');
    expect(first).toHaveTextContent('That password is incorrect.');
    // It takes focus just after it shows.
    await waitFor(() => expect(first).toHaveFocus());

    await user.click(submit);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    // A new alert in the old one's place, which is announced and takes focus again.
    await waitFor(() => expect(within(dialog).getByRole('alert')).not.toBe(first));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveFocus());

    // No toast above the dialog (the region is hidden from assistive technology meanwhile).
    await act(async () => {});
    expect(document.querySelectorAll('[role="region"] li')).toHaveLength(0);
    expect(screen.getAllByText('That password is incorrect.')).toHaveLength(1);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends its kept fields as they were when it opened, until it is opened again', async () => {
    const user = userEvent.setup();
    const action = vi.fn<
      (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>
    >(async () => ({ ok: false, message: 'Refused.' }));
    /**
     * The dialog of a page whose version moves on.
     *
     * @param props - Harness props.
     * @param props.version - The version the page shows.
     * @returns The action dialog.
     */
    function Versioned({ version }: { version: string }) {
      return (
        <ActionDialog
          action={action}
          keptFields={{ version }}
          triggerLabel="Change"
          title="Change time"
          description="Correct it."
          confirmLabel="Save"
          tone="primary"
        />
      );
    }
    const { rerender } = render(<Versioned version="2" />);
    await user.click(screen.getByRole('button', { name: 'Change' }));

    // A refused save refreshes the page behind the dialog, which now shows version 3.
    rerender(<Versioned version="3" />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(action.mock.calls[0]?.[1].get('version')).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[1]?.[1].get('version')).toBe('3');
  });

  describe('opened by its caller', () => {
    /**
     * A page with its own "More" button that opens the dialog, and a second
     * button that a closing dialog returns focus to.
     *
     * @param props - Harness props.
     * @param props.action - The action.
     * @param props.withReturn - Whether the dialog gets `returnFocusTo`.
     * @returns The page.
     */
    function CallerOpens({
      action,
      withReturn,
    }: {
      action: () => Promise<ActionResult>;
      withReturn: boolean;
    }) {
      const [open, setOpen] = useTransientState(false);
      const returnTo = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            More
          </button>
          <button type="button" ref={returnTo}>
            Menu button
          </button>
          <ActionDialog
            action={action}
            title="Edit item"
            description="Change its text."
            confirmLabel="Save"
            tone="primary"
            open={open}
            onOpenChange={setOpen}
            returnFocusTo={withReturn ? returnTo : undefined}
          />
        </>
      );
    }

    it('renders no button of its own, and opens and closes with the caller', async () => {
      const user = userEvent.setup();
      render(<CallerOpens action={vi.fn()} withReturn={false} />);

      expect(screen.getAllByRole('button')).toHaveLength(2);
      await user.click(screen.getByRole('button', { name: 'More' }));
      expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('returns focus to where the caller says when it closes', async () => {
      const user = userEvent.setup();
      render(<CallerOpens action={vi.fn()} withReturn />);

      await user.click(screen.getByRole('button', { name: 'More' }));
      await user.keyboard('{Escape}');

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Menu button' })).toHaveFocus();
    });

    it('closes after a success, with a toast, and focus where the caller says', async () => {
      const user = userEvent.setup();
      const action = vi.fn().mockResolvedValue({ ok: true, message: 'Item saved.' });
      render(
        <>
          <Toaster />
          <CallerOpens action={action} withReturn />
        </>,
      );

      await user.click(screen.getByRole('button', { name: 'More' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(action).toHaveBeenCalledOnce();
      expect(screen.getByRole('region', { name: /^Notifications/ })).toHaveTextContent(
        'Item saved.',
      );
      expect(screen.getByRole('button', { name: 'Menu button' })).toHaveFocus();
    });
  });
});
