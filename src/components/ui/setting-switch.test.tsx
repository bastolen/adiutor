/**
 * @file Tests for the badge and the button of a setting that's on or off.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';
import { defined } from '@/lib/defined';

import SettingSwitch, { OnOffBadge } from './setting-switch';
import { Toaster } from './toast';

/** The question asked before turning off. */
const TURN_OFF = { title: 'Turn off ratings?', description: 'No rating shows.' };

/**
 * An action that always works.
 *
 * @returns The mocked action.
 */
const working = () =>
  vi.fn(async (_previous: ActionResult | null, _formData: FormData): Promise<ActionResult> => ({
    ok: true,
    message: 'Done.',
  }));

describe('OnOffBadge', () => {
  it('says whether the setting is on', () => {
    const { rerender } = render(<OnOffBadge on />);
    expect(screen.getByText('On')).toBeInTheDocument();
    rerender(<OnOffBadge on={false} />);
    expect(screen.getByText('Off')).toBeInTheDocument();
  });
});

describe('SettingSwitch', () => {
  it('turns the setting on at once', async () => {
    const action = working();
    const user = userEvent.setup();
    render(<SettingSwitch name="Ratings" on={false} action={action} turnOff={TURN_OFF} />);

    const button = screen.getByRole('button', { name: 'Turn on Ratings' });
    expect(button).toHaveTextContent('Turn on');
    await user.click(button);

    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(defined(action.mock.calls[0], 'the call')[1].get('enabled')).toBe('yes');
  });

  it('asks before turning it off, and Cancel changes nothing', async () => {
    const action = working();
    const user = userEvent.setup();
    render(<SettingSwitch name="Ratings" on action={action} turnOff={TURN_OFF} />);

    await user.click(screen.getByRole('button', { name: 'Turn off Ratings' }));
    expect(screen.getByRole('alertdialog', { name: 'Turn off ratings?' })).toHaveTextContent(
      'No rating shows.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(action).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Turn off Ratings' }));
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(defined(action.mock.calls[0], 'the call')[1].get('enabled')).toBe('no');
  });

  it('keeps keyboard focus on the button as it turns into its opposite', async () => {
    /** A setting that's saved in the page itself. */
    function Setting() {
      const [on, setOn] = useState(false);
      return (
        <>
          <Toaster />
          <SettingSwitch
            name="Ratings"
            on={on}
            action={async (_previous, formData) => {
              setOn(formData.get('enabled') === 'yes');
              return { ok: true, message: 'Saved.' };
            }}
            turnOff={TURN_OFF}
          />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Setting />);

    await user.click(screen.getByRole('button', { name: 'Turn on Ratings' }));
    expect(await screen.findByRole('button', { name: 'Turn off Ratings' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Turn off Ratings' }));
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    const turnOn = await screen.findByRole('button', { name: 'Turn on Ratings' });
    await waitFor(() => expect(turnOn).toHaveFocus());
  });

  it('can’t be pressed while disabled', () => {
    render(
      <SettingSwitch name="Ratings" on={false} action={working()} turnOff={TURN_OFF} disabled />,
    );
    expect(screen.getByRole('button', { name: 'Turn on Ratings' })).toBeDisabled();
  });
});
