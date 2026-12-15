/**
 * @file A filter of a list as a menu: a button that says what's chosen and
 * opens the choices, each of which is a link. The sibling of the Sort menu
 * (`sort-menu.tsx`), for filters with more choices than fit in a row of
 * links (`SegmentedNav`), and {@link FilterChecksMenu}, for a filter that
 * takes several choices at once.
 */
'use client';

import { ListFilter } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { SortOption } from '@/lib/tables/table-state';

import LinkCheckboxMenu, { type CheckboxLinkOption } from './link-checkbox-menu';
import LinkRadioMenu from './link-radio-menu';

/**
 * One choice of a {@link FilterMenu}: the same shape as a sort choice
 * (`value` is `''` for the choice that shows everything; `href` is built with
 * `TableLinks.withParams`).
 */
export type FilterOption = SortOption;

/**
 * Props for {@link FilterMenu}.
 */
interface FilterMenuProps {
  /** What's filtered by, e.g. "Type": the button's text while everything shows. */
  label: string;
  /** The menu's heading, e.g. "Filter by type". */
  menuLabel: string;
  /** The choices, the one that shows everything (value `''`) first. */
  options: readonly FilterOption[];
}

/**
 * A button that says what a list is filtered by ("Type", or "Type: Bug" once
 * a choice is made) and opens a menu with every choice, the current one
 * checked. A long choice ends in "…" past 256px (`capped`), so the filters
 * beside it stay where they are. Each choice is a link, so a filtered list
 * has its own address. How
 * the menu behaves (keyboard, busy while the filtered rows arrive) is
 * {@link LinkRadioMenu}'s.
 *
 * @returns The menu's button (the menu itself opens in a portal).
 */
export default function FilterMenu({ label, menuLabel, options }: FilterMenuProps) {
  const t = useTranslations('common.filter');
  return (
    <LinkRadioMenu
      icon={ListFilter}
      align="start"
      menuLabel={menuLabel}
      options={options}
      capped
      renderTrigger={(current) =>
        current && current.value !== ''
          ? t('chosen', { filter: label, choice: current.label })
          : label
      }
    />
  );
}

/**
 * Props for {@link FilterChecksMenu}.
 */
interface FilterChecksMenuProps {
  /** What's filtered by, e.g. "Tags": the button's text while nothing is chosen. */
  label: string;
  /** The menu's heading, e.g. "Filter by tags". */
  menuLabel: string;
  /**
   * The choices, each a link to the list with it added or taken away
   * (built with `TableLinks.withParams`).
   */
  options: readonly CheckboxLinkOption[];
  /** The text of the link that takes every choice away, e.g. "Any tags". */
  clearLabel: string;
  /** The list without the filter. */
  clearHref: string;
  /** A line under the menu's heading, e.g. that no more can be chosen now. */
  limitNote?: string;
}

/**
 * A button that says what a list is filtered by when several choices can
 * be made at once ("Tags", "Tags: Billing", or "Tags: Billing +2") and opens
 * a menu with every choice, each ticked or not, and a link that takes them
 * all away once one is chosen. Like {@link FilterMenu}, it ends in "…" past
 * 256px. Each choice is a link, so a filtered list has
 * its own address. How the menu behaves (keyboard, busy while the filtered
 * rows arrive) is `LinkCheckboxMenu`'s.
 *
 * @returns The menu's button (the menu itself opens in a portal).
 */
export function FilterChecksMenu({
  label,
  menuLabel,
  options,
  clearLabel,
  clearHref,
  limitNote = undefined,
}: FilterChecksMenuProps) {
  const t = useTranslations('common.filter');
  return (
    <LinkCheckboxMenu
      icon={ListFilter}
      align="start"
      menuLabel={menuLabel}
      options={options}
      clear={{ label: clearLabel, href: clearHref }}
      note={limitNote}
      capped
      renderTrigger={(checked) => {
        const [first] = checked;
        if (!first) {
          return label;
        }
        return checked.length === 1
          ? t('chosen', { filter: label, choice: first.label })
          : t('chosenSeveral', { filter: label, choice: first.label, more: checked.length - 1 });
      }}
    />
  );
}
