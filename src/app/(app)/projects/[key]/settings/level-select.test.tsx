/**
 * @file Tests for the level select of a company in a project: it saves only
 * when a level is picked, shows it is busy while saving, and shows a refusal.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import LevelSelect from './level-select';

/** The mocked server action. */
const { changeLevelAction } = vi.hoisted(() => ({ changeLevelAction: vi.fn() }));

vi.mock('./actions', () => ({ changeLevelAction }));

/**
 * Renders the select for a company that follows the project.
 *
 * @returns The rendered select.
 */
function renderSelect() {
  return render(
    <LevelSelect project="WR" company="company-1" companyName="Adiutor Tests" level="follow" />,
  );
}

/**
 * The select's trigger.
 *
 * @returns The combobox.
 */
function trigger(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Level of Adiutor Tests' });
}

describe('LevelSelect', () => {
  beforeEach(() => {
    changeLevelAction.mockReset();
  });

  it('saves a level picked with a click, with the project and company', async () => {
    const user = userEvent.setup();
    changeLevelAction.mockResolvedValue({ ok: true, message: 'Level changed.' });
    renderSelect();

    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: /^Work/ }));

    await waitFor(() => expect(changeLevelAction).toHaveBeenCalledOnce());
    const sent = defined(changeLevelAction.mock.calls[0], 'the first call')[1] as FormData;
    expect(Object.fromEntries(sent)).toEqual({
      project: 'WR',
      company: 'company-1',
      level: 'work',
    });
  });

  it('saves only when a level is picked with Enter, not while moving with the arrow keys', async () => {
    const user = userEvent.setup();
    changeLevelAction.mockResolvedValue({ ok: true, message: 'Level changed.' });
    renderSelect();

    trigger().focus();
    await user.keyboard('{Enter}{ArrowDown}{ArrowUp}{ArrowDown}');
    expect(changeLevelAction).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(changeLevelAction).toHaveBeenCalledOnce());
    expect((defined(changeLevelAction.mock.calls[0], 'call')[1] as FormData).get('level')).toBe(
      'work',
    );
  });

  it('saves nothing when the level it already has is picked', async () => {
    const user = userEvent.setup();
    renderSelect();

    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: /^Follow/ }));

    expect(changeLevelAction).not.toHaveBeenCalled();
  });

  it('is busy while saving, and says so', async () => {
    const user = userEvent.setup();
    /** Settles the save, which the test holds back until it has checked the busy state. */
    let finish: (result: unknown) => void = () => {};
    changeLevelAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    renderSelect();

    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: /^Work/ }));

    await waitFor(() => expect(trigger()).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    expect(trigger()).toHaveTextContent('Work');
    expect(trigger()).toHaveFocus();

    finish({ ok: true, message: 'Level changed.' });
    await waitFor(() => expect(trigger()).not.toHaveAttribute('aria-busy'));
    expect(screen.queryByText('Saving…')).not.toBeInTheDocument();
  });

  it('shows a refusal and goes back to the saved level', async () => {
    const user = userEvent.setup();
    changeLevelAction.mockResolvedValue({ ok: false, message: 'That company can’t be changed.' });
    renderSelect();

    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: /^Work/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That company can’t be changed.');
    expect(trigger()).toHaveTextContent('Follow');
  });
});
