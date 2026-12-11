/**
 * @file Tests for the menu of links that tick or untick one of several
 * choices: a checkbox per choice with its state, a link that takes every
 * choice away once one is ticked, a choice that can't be ticked now, the
 * keyboard, and the button busy while a choice loads.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import LinkCheckboxMenu, { type CheckboxLinkOption } from './link-checkbox-menu';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({
  /**
   * Mocked router; choosing an option pushes its link.
   *
   * @returns The router.
   */
  useRouter: () => ({ push }),
}));

vi.mock('next/link', () => ({
  /**
   * A plain anchor that reports a click to `onNavigate`, as Next.js's link does in the app.
   *
   * @param props - The link's props.
   * @param props.href - Where it goes.
   * @param props.onNavigate - Called with the click.
   * @param props.scroll - Dropped: a plain anchor has no use for it.
   * @param props.children - The label.
   * @returns The anchor.
   */
  default: ({
    href,
    onNavigate,
    scroll: _scroll,
    children,
    ...rest
  }: {
    href: string;
    onNavigate?: (event: { preventDefault: () => void }) => void;
    scroll?: boolean;
    children: ReactNode;
  }) => (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        onNavigate?.(event);
        event.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

/** Three choices, the first one ticked and the last one not to be ticked now. */
const OPTIONS: readonly CheckboxLinkOption[] = [
  { value: 'a', label: 'Alpha', href: '/list', checked: true },
  { value: 'b', label: 'Beta', href: '/list?x=a,b', checked: false },
  { value: 'c', label: 'Gamma', href: '/list?x=a,c', checked: false, disabled: true },
];

/**
 * Renders the menu, its button saying how many choices are ticked.
 *
 * @param options - The choices.
 * @param clear - The link that takes every choice away.
 */
function renderMenu(
  options: readonly CheckboxLinkOption[] = OPTIONS,
  clear: { label: string; href: string } | undefined = { label: 'Clear', href: '/list' },
) {
  render(
    <LinkCheckboxMenu
      icon={Check}
      align="start"
      menuLabel="Pick some"
      options={options}
      clear={clear}
      note="One more at most."
      renderTrigger={(checked) => `Letters: ${checked.length}`}
    />,
  );
}

describe('LinkCheckboxMenu', () => {
  it('lists every choice as a checkbox item with its state, and the way to take them all away', async () => {
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole('button', { name: 'Letters: 1' });
    expect(trigger).not.toHaveAttribute('aria-busy');
    await user.click(trigger);

    expect(screen.getByRole('menu')).toHaveAccessibleName('Letters: 1');
    expect(screen.getByText('One more at most.')).toBeInTheDocument();
    const items = screen.getAllByRole('menuitemcheckbox');
    expect(
      items.map((item) => [
        item.textContent,
        item.getAttribute('aria-checked'),
        item.getAttribute('href'),
      ]),
    ).toEqual([
      ['Alpha', 'true', '/list'],
      ['Beta', 'false', '/list?x=a,b'],
      // Not a link while it can't be ticked.
      ['Gamma', 'false', null],
    ]);
    expect(items[2]).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Clear' })).toHaveAttribute('href', '/list');
  });

  it('offers no way to take every choice away while none is ticked', async () => {
    const user = userEvent.setup();
    renderMenu(OPTIONS.map((option) => ({ ...option, checked: false })));

    await user.click(screen.getByRole('button', { name: 'Letters: 0' }));

    expect(screen.queryByRole('menuitem', { name: 'Clear' })).not.toBeInTheDocument();
  });

  it('moves with the arrow keys past a choice that can’t be ticked, and closes with Escape', async () => {
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole('button', { name: 'Letters: 1' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Alpha' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Clear' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('pushes the chosen link without scrolling and is busy until it settles', async () => {
    const user = userEvent.setup();
    const navigation = Promise.withResolvers<void>();
    push.mockImplementationOnce(() => navigation.promise);
    renderMenu();

    await user.click(screen.getByRole('button', { name: 'Letters: 1' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Beta' }));

    expect(push).toHaveBeenCalledWith('/list?x=a,b', { scroll: false });
    expect(screen.getByRole('button', { name: 'Letters: 1', hidden: true })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await act(async () => {
      navigation.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Letters: 1', hidden: true })).not.toHaveAttribute(
      'aria-busy',
    );
  });
});
