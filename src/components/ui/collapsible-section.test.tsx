/**
 * @file Tests for the section that folds: its heading button folds and
 * unfolds it (`aria-expanded`), kept by itself or by the caller, a section
 * that can't fold has a plain heading, the group is named by its title alone,
 * and focus lands on its heading when a control inside is removed.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import stubLayout from '../../../tests/ui/layout';
import nextFrames from '../../../tests/ui/next-frames';
import Card from './card';
import CollapsibleSection from './collapsible-section';
import restoreFocusIfLost from './focus-fallback';

describe('CollapsibleSection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is a group named by its title alone, with the note beside the title', () => {
    render(
      <CollapsibleSection title="Checklist" note="1 of 3 done">
        <p>Items</p>
      </CollapsibleSection>,
    );

    const group = screen.getByRole('group', { name: 'Checklist' });
    expect(within(group).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Checklist1 of 3 done',
    );
    expect(within(group).getByText('Items')).toBeInTheDocument();
  });

  it('folds and unfolds from its heading button, which keeps focus', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection title="Checklist">
        <p>Items</p>
      </CollapsibleSection>,
    );
    const button = screen.getByRole('button', { name: 'Checklist' });
    expect(button).toHaveAttribute('aria-expanded', 'true');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Items')).not.toBeInTheDocument();
    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Items')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-controls', screen.getByText('Items').parentElement?.id);
  });

  it('starts folded with defaultOpen false', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection title="Subtasks" defaultOpen={false}>
        <p>Rows</p>
      </CollapsibleSection>,
    );

    expect(screen.getByRole('button', { name: 'Subtasks' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText('Rows')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Subtasks' }));
    expect(screen.getByText('Rows')).toBeInTheDocument();
  });

  it('follows the caller when controlled, and tells it what the reader asked for', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <CollapsibleSection title="Checklist" open onOpenChange={onOpenChange}>
        <p>Items</p>
      </CollapsibleSection>,
    );

    await user.click(screen.getByRole('button', { name: 'Checklist' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    // The caller didn't change it, so it stays open.
    expect(screen.getByText('Items')).toBeInTheDocument();
    rerender(
      <CollapsibleSection title="Checklist" open={false} onOpenChange={onOpenChange}>
        <p>Items</p>
      </CollapsibleSection>,
    );
    expect(screen.queryByText('Items')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checklist' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('shows a plain heading and its content when it isn’t collapsible', () => {
    render(
      <CollapsibleSection title="Subtasks" collapsible={false} defaultOpen={false}>
        <form>
          <input aria-label="Title" />
        </form>
      </CollapsibleSection>,
    );

    expect(screen.queryByRole('button', { name: 'Subtasks' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Subtasks' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Subtasks' })).toBeInTheDocument();
  });

  it('shows its actions beside the heading', () => {
    render(
      <CollapsibleSection title="Checklist" actions={<button type="button">Add item</button>}>
        <p>Items</p>
      </CollapsibleSection>,
    );

    expect(
      within(screen.getByRole('group', { name: 'Checklist' })).getByRole('button', {
        name: 'Add item',
      }),
    ).toBeInTheDocument();
  });

  describe('focus when a control inside goes away', () => {
    /**
     * A card with a section whose only button removes itself, as a row
     * action's row does.
     *
     * @returns The page.
     */
    function RemovingRow() {
      const [shown, setShown] = useState(true);
      return (
        <main id="main" tabIndex={-1}>
          <Card title="Description">
            <CollapsibleSection title="Checklist">
              {shown && (
                <button
                  type="button"
                  onClick={(event) => {
                    restoreFocusIfLost(event.currentTarget);
                    setShown(false);
                  }}
                >
                  Remove item
                </button>
              )}
            </CollapsibleSection>
          </Card>
        </main>
      );
    }

    it('lands on the section’s own heading, not the card’s', async () => {
      stubLayout(() => false);
      const user = userEvent.setup();
      render(<RemovingRow />);

      await user.click(screen.getByRole('button', { name: 'Remove item' }));
      await nextFrames();

      expect(screen.getByRole('button', { name: 'Checklist' })).toHaveFocus();
    });
  });
});
