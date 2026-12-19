/**
 * @file Tests for the settings row with its choice on it: what it shows while
 * it follows the default and once something was chosen, saving on a press,
 * waiting without losing focus, a refusal, and a staff member signed in as
 * the user.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';
import { defined } from '@/lib/defined';

import Card from './card';
import SettingChoice from './setting-choice';
import { SignedInAsMarker } from './signed-in-as';

/** The full page load, mocked. */
const { loadFresh } = vi.hoisted(() => ({ loadFresh: vi.fn() }));
vi.mock('./load-fresh', () => ({ default: loadFresh }));

/** The server action. */
const action =
  vi.fn<(previous: ActionResult | null, formData: FormData) => Promise<ActionResult>>();

afterEach(() => {
  action.mockReset();
  loadFresh.mockReset();
});

/**
 * The row, following a default of 24-hour unless the test says otherwise.
 *
 * @param props - What differs.
 */
function Row(props: Partial<ComponentProps<typeof SettingChoice>>) {
  return (
    <ul>
      <SettingChoice
        name="Time format"
        field="timeFormat"
        options={[
          { value: '12h', label: '12-hour', example: '2:05 PM' },
          { value: '24h', label: '24-hour', example: '14:05' },
        ]}
        current="24h"
        chosen={false}
        notes={{ followed: 'Follows the default', chosen: 'Your choice' }}
        reset={{
          value: 'default',
          label: 'Use the default',
          fullLabel: 'Use the default time format',
        }}
        action={action}
        loadOnSuccess="/account/preferences?timeFormat=saved#language-and-time"
        {...props}
      />
    </ul>
  );
}

/**
 * The button of a value.
 *
 * @param name - Its label.
 * @returns The button.
 */
const button = (name: string) => screen.getByRole('button', { name });

/**
 * What the last save sent.
 *
 * @returns The field's value.
 */
const sent = () => defined(action.mock.lastCall, 'the save')[1].get('timeFormat');

/** Waits until the frame in which a page that arrived moves the focus has passed. */
const nextFrame = () =>
  act(async () => {
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  });

describe('SettingChoice', () => {
  it('shows the default’s value pressed while it follows it, with nothing to go back to', () => {
    render(<Row />);

    const group = screen.getByRole('group', { name: 'Time format' });
    expect(group).toHaveAccessibleDescription('Follows the default');
    expect(button('24-hour')).toHaveAttribute('aria-pressed', 'true');
    expect(button('12-hour')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('14:05')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /default/ })).not.toBeInTheDocument();
  });

  it('saves the pressed value at once and loads the page afresh, busy until it goes', async () => {
    const saving = Promise.withResolvers<ActionResult>();
    action.mockReturnValue(saving.promise);
    const user = userEvent.setup();
    render(<Row />);

    await user.click(button('12-hour'));

    expect(sent()).toBe('12h');
    expect(button('12-hour')).toHaveAttribute('aria-pressed', 'true');
    expect(button('12-hour')).toHaveFocus();
    expect(button('12-hour')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('2:05 PM')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    // A press while it saves does nothing.
    await user.click(button('24-hour'));
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => saving.resolve({ ok: true }));
    expect(loadFresh).toHaveBeenCalledExactlyOnceWith(
      '/account/preferences?timeFormat=saved#language-and-time',
      { everyTab: false },
    );
    expect(button('12-hour')).toHaveAttribute('aria-disabled', 'true');
  });

  it('makes the default’s value the person’s own when it’s pressed', async () => {
    action.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<Row />);

    await user.click(button('24-hour'));

    await waitFor(() => expect(loadFresh).toHaveBeenCalledTimes(1));
    expect(sent()).toBe('24h');
  });

  it('saves nothing when the chosen value is pressed again', async () => {
    const user = userEvent.setup();
    render(<Row chosen current="12h" />);

    expect(screen.getByText('Your choice')).toBeInTheDocument();
    await user.click(button('12-hour'));

    expect(action).not.toHaveBeenCalled();
  });

  it('goes back to the default', async () => {
    action.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<Row chosen current="12h" />);

    await user.click(button('Use the default time format'));

    await waitFor(() => expect(loadFresh).toHaveBeenCalledTimes(1));
    expect(sent()).toBe('default');
  });

  it('puts the row back after a refusal, and says why', async () => {
    action.mockResolvedValue({ ok: false, message: 'Something went wrong.' });
    const user = userEvent.setup();
    render(<Row />);

    await user.click(button('12-hour'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.');
    expect(button('24-hour')).toHaveAttribute('aria-pressed', 'true');
    expect(button('12-hour')).not.toHaveAttribute('aria-disabled');
    expect(loadFresh).not.toHaveBeenCalled();
  });

  it('gives the pressed value focus on the page that loads once it’s saved, before its card', async () => {
    window.history.replaceState(null, '', '#language-and-time');
    render(
      <StrictMode>
        <Card id="language-and-time" title="Language and time">
          <Row saved chosen current="12h" />
        </Card>
      </StrictMode>,
    );

    await nextFrame();

    expect(button('12-hour')).toHaveFocus();
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('takes it once the notice that had it is gone, and never from a control', async () => {
    const { rerender } = render(
      <>
        <div tabIndex={-1} data-testid="notice" />
        <Row saved chosen current="12h" />
      </>,
    );
    screen.getByTestId('notice').focus();
    rerender(<Row saved chosen current="12h" />);
    await nextFrame();
    expect(button('12-hour')).toHaveFocus();
    cleanup();

    render(
      <>
        <input aria-label="Search" />
        <Row saved chosen current="12h" />
      </>,
    );
    vi.spyOn(screen.getByLabelText('Search'), 'getClientRects').mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    screen.getByLabelText('Search').focus();
    await nextFrame();
    expect(screen.getByLabelText('Search')).toHaveFocus();
  });

  it('leaves the focus alone on any other visit', async () => {
    render(<Row chosen current="12h" />);

    await nextFrame();

    expect(document.body).toHaveFocus();
  });

  it('only shows the choice while a staff member is signed in as the user', () => {
    render(
      <>
        <SignedInAsMarker />
        <Row chosen current="12h" />
      </>,
    );

    expect(button('12-hour')).toBeDisabled();
    expect(button('24-hour')).toBeDisabled();
    expect(button('Use the default time format')).toBeDisabled();
  });
});
