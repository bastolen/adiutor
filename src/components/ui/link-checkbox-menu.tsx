/**
 * @file A menu of links that each tick or untick one of several choices: a
 * button that opens a checkbox menu whose every item is a link to the page
 * with that choice added or taken away, navigating in a transition so the
 * button shows it is busy until the new rows arrive. The sibling of
 * `link-radio-menu.tsx`, for a filter that takes several choices at once.
 */
'use client';

import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useTransition } from 'react';

import Button from './button';
import {
  MenuCheckboxLinkItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from './dropdown-menu';
import { triggerWidth } from './menu-trigger-width';
import Spinner from './spinner';
import { useTransientState } from './use-transient-state';

/** One choice of a {@link LinkCheckboxMenu}. */
export interface CheckboxLinkOption {
  /** What it stands for, e.g. a tag's key; unique in the menu. */
  value: string;
  /** Its text. */
  label: string;
  /** The page with this choice ticked if it isn't, or unticked if it is. */
  href: string;
  /** Whether it's ticked now. */
  checked: boolean;
  /** Whether it can't be ticked now (e.g. as many are ticked as the page takes). */
  disabled?: boolean;
}

/**
 * Props for {@link LinkCheckboxMenu}.
 */
interface LinkCheckboxMenuProps {
  /** The icon in the button; a spinner takes its place while a choice loads. */
  icon: LucideIcon;
  /** Which side of the button the menu lines up with. */
  align: 'start' | 'end';
  /** The menu's heading. */
  menuLabel: string;
  /** The choices, in the order the menu lists them. */
  options: readonly CheckboxLinkOption[];
  /**
   * What the button says after its icon; it names the button and the menu.
   *
   * @param checked - The ticked choices, in the menu's order.
   */
  renderTrigger: (checked: CheckboxLinkOption[]) => ReactNode;
  /**
   * The link that unticks every choice, after the choices; shown only while
   * one is ticked.
   */
  clear?: { label: string; href: string };
  /** A line under the menu's heading, e.g. why some choices can't be ticked now. */
  note?: string;
  /**
   * Whether the button is at most 256px wide from 640px (the width of the
   * row on phones), its text ending in "…" past that, so a long choice never
   * pushes the buttons beside it to another line. The text is cut by CSS
   * only, so the button's name and the menu's keep all of it, and the open
   * menu shows the choice in full.
   */
  capped?: boolean;
}

/**
 * A secondary small button that opens a menu with one link per choice, each
 * with a box that shows whether it's ticked (`menuitemcheckbox` with
 * `aria-checked`; Radix brings the keyboard behaviour: arrow keys,
 * typeahead, Escape, focus back on the button). The menu closes as soon as a
 * choice is made, and until the new page arrives the button is busy (a
 * spinner and `aria-busy`), as `LinkRadioMenu`'s does. The menu's open
 * state is transient, so it isn't still open when the user comes back to
 * the page.
 *
 * @returns The menu's button (the menu itself opens in a portal).
 */
export default function LinkCheckboxMenu({
  icon: Icon,
  align,
  menuLabel,
  options,
  renderTrigger,
  clear = undefined,
  note = undefined,
  capped = false,
}: LinkCheckboxMenuProps) {
  const [open, setOpen] = useTransientState(false);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const checked = options.filter((option) => option.checked);
  /**
   * Follows a choice's link in a transition of its own, so the button shows it's busy.
   *
   * @param href - Where the choice goes.
   * @returns The link's `onNavigate`.
   */
  const navigate = (href: string) => (event: { preventDefault: () => void }) => {
    event.preventDefault();
    startTransition(() => router.push(href, { scroll: false }));
  };
  return (
    <MenuRoot open={open} onOpenChange={setOpen}>
      <MenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          aria-busy={pending || undefined}
          className={triggerWidth(capped)}
        >
          {pending ? <Spinner /> : <Icon aria-hidden="true" />}
          <span className="min-w-0 truncate">{renderTrigger(checked)}</span>
        </Button>
      </MenuTrigger>
      <MenuContent align={align} className="max-w-80">
        <MenuLabel>{menuLabel}</MenuLabel>
        {/* A label too, never a paragraph: a menu holds only items, groups and labels. */}
        {note && <MenuLabel className="pt-0 font-normal">{note}</MenuLabel>}
        {options.map((option) => (
          <MenuCheckboxLinkItem
            key={option.value}
            checked={option.checked}
            disabled={option.disabled}
            href={option.href}
            scroll={false}
            onNavigate={navigate(option.href)}
          >
            {option.label}
          </MenuCheckboxLinkItem>
        ))}
        {clear && checked.length > 0 && (
          <>
            <MenuSeparator />
            <MenuItem asChild>
              <Link href={clear.href} scroll={false} onNavigate={navigate(clear.href)}>
                {clear.label}
              </Link>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </MenuRoot>
  );
}
