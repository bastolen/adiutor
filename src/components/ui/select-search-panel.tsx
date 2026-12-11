/**
 * @file What the two searchable fields share: the open panel of
 * {@link SearchableSelect} (one choice) and of {@link MultiSelectField}
 * (several), with its search field above the list, the options in it, the
 * hooks that keep the active option in view and read out how many options
 * match, and the one that brings an uncontrolled field back to its first
 * value when its form is reset. Each field keeps its own state and decides
 * what picking an option does; this file only draws and scrolls.
 */
'use client';

import { Check, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefCallback,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import cn from '@/lib/cn';

import { keepFocus } from './focus-fallback';
import { showOption } from './searchable-select-keys';
import type { OptionGroup } from './select-option-list';
import {
  groupHeading,
  MatchedText,
  optionCheck,
  optionItem,
  OptionLabel,
  searchedGroupHeading,
  type SelectOption,
} from './select-options';
import { fieldControl, SCREEN_GUTTER } from './styles';

/** How long typing pauses before the number of matches is read out, in milliseconds. */
export const ANNOUNCE_DELAY = 400;

/**
 * What a screen reader hears about the open list: how many options match,
 * once typing pauses, or what the field says itself (e.g. an option added).
 *
 * @param open - Whether the panel is open.
 * @param query - What's typed in the search.
 * @param count - How many options match it.
 * @returns The text to read out, and a way to set it (to `''` to say nothing).
 */
export function useMatchAnnouncement(
  open: boolean,
  query: string,
  count: number,
): [string, (text: string) => void] {
  const t = useTranslations('common.select');
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (!open || query.trim() === '') {
      return undefined;
    }
    const timer = setTimeout(() => setAnnouncement(t('results', { count })), ANNOUNCE_DELAY);
    return () => clearTimeout(timer);
  }, [open, query, count, t]);
  return [announcement, setAnnouncement];
}

/**
 * Keeps the active option in view: as the keys move it, and in the middle of
 * the list when the list appears (the option the list opens on, which carries
 * `data-highlighted`).
 *
 * @param open - Whether the panel is open.
 * @param activeId - The active option's element ID.
 * @returns The ref for the list's element.
 */
export function useActiveOptionInView(
  open: boolean,
  activeId: string | undefined,
): RefCallback<HTMLDivElement> {
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (open) {
      showOption(listRef, activeId, false);
    }
  }, [activeId, open]);
  return useCallback((list: HTMLDivElement | null) => {
    listRef.current = list;
    showOption(listRef, list?.querySelector('[data-highlighted]')?.id, true);
  }, []);
}

/**
 * Brings an uncontrolled field back to the value it started with when its
 * form is reset, as a native field is, so forms that edit a saved setting
 * aren't cleared after a save.
 *
 * @param fieldRef - An element of the field, inside the form.
 * @param controlled - Whether the field is controlled: then the owner decides.
 * @param reset - Puts the first value back.
 */
export function useResetWithForm(
  fieldRef: RefObject<HTMLElement | null>,
  controlled: boolean,
  reset: () => void,
): void {
  // The latest reset, without listening again each time it changes.
  const latest = useRef(reset);
  useEffect(() => {
    latest.current = reset;
  });
  useEffect(() => {
    const form = fieldRef.current?.closest('form');
    if (!form || controlled) {
      return undefined;
    }
    /** Runs the latest reset. */
    const onReset = () => latest.current();
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, [fieldRef, controlled]);
}

/** Props for {@link ListOption}. */
interface ListOptionProps {
  /** The option's element ID. */
  id: string;
  /** The option. */
  option: SelectOption;
  /** What's typed in the search, to mark the part of the label it matches. */
  query: string;
  /** Whether it's the active option: filled and outlined, the one Enter picks. */
  active: boolean;
  /** Its `aria-selected`: the active option in a single select, a chosen one in a multiple one. */
  selected: boolean;
  /** Whether it shows the check of a chosen option. */
  checked: boolean;
  /** Whether it can't be picked now (`aria-disabled`); the keys still move to it. */
  disabled?: boolean;
  /** The label as it's drawn, instead of the plain one (e.g. in a tag's badge). */
  label?: ReactNode;
  /** Makes it the active option, as the pointer moves over it. */
  onPoint: () => void;
  /** Picks it, on a click. */
  onPick: () => void;
}

/**
 * One option in a searchable list. It's never focused (the search field
 * keeps the focus and points at it, `aria-activedescendant`), but it's
 * focusable, as an option must be. With a description, its name is the label
 * followed by the description, so it holds all of its visible text
 * (WCAG 2.5.3).
 *
 * @returns The option's element.
 */
export function ListOption({
  id,
  option,
  query,
  active,
  selected,
  checked,
  disabled = false,
  label = undefined,
  onPoint,
  onPick,
}: ListOptionProps) {
  return (
    // Picked from the search field with the keyboard, which keeps the focus; a click is the
    // pointer's way.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The keys go through the search field (aria-activedescendant).
    <div
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      aria-labelledby={option.description ? `${id}-label ${id}-description` : undefined}
      data-highlighted={active ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      onMouseDown={keepFocus}
      onPointerMove={() => {
        if (!active) {
          onPoint();
        }
      }}
      onClick={() => {
        if (!disabled) {
          onPick();
        }
      }}
      className={cn(optionItem, disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
    >
      {checked && (
        <span className={optionCheck}>
          <Check aria-hidden="true" className="size-4 text-highlight" />
        </span>
      )}
      <span id={`${id}-label`}>{label ?? <OptionLabel option={option} query={query} />}</span>
      {/* A space between label and description in the text (not visible in the column layout). */}
      {option.description && ' '}
      {option.description && (
        <span id={`${id}-description`} className="text-xs text-muted-foreground">
          {option.description}
        </span>
      )}
    </div>
  );
}

/** Props for {@link SearchPanel}. */
interface SearchPanelProps<T extends SelectOption> {
  /** The panel's ID, which the closed field controls (`aria-controls`). */
  panelId: string;
  /** The list's ID. */
  listId: string;
  /** The visible label's ID: it names the panel, the search field and the list. */
  labelId: string;
  /** The search field. */
  searchRef: RefObject<HTMLInputElement | null>;
  /** The ref for the list's element ({@link useActiveOptionInView}). */
  listRef: RefCallback<HTMLDivElement>;
  /** What's typed in the search. */
  query: string;
  /**
   * Called as the search changes.
   *
   * @param query - What's typed now.
   */
  onQueryChange: (query: string) => void;
  /**
   * The search field's keys.
   *
   * @param event - The key press.
   */
  onSearchKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** The active option's element ID (`aria-activedescendant`). */
  activeId: string | undefined;
  /** Whether several options can be chosen (`aria-multiselectable`). */
  multiselectable?: boolean;
  /** The options the search shows, in their groups. */
  groups: readonly OptionGroup<T>[];
  /**
   * Draws one option ({@link ListOption}).
   *
   * @param option - The option.
   * @returns Its element.
   */
  renderOption: (option: T) => ReactNode;
  /** What a screen reader hears about the list ({@link useMatchAnnouncement}). */
  announcement: string;
  /** A line under the list, e.g. that no more can be chosen. */
  footer?: ReactNode;
}

/**
 * The open panel of a searchable field: the search field, which takes the
 * focus with its text cursor after what's typed, and the list under it,
 * named by the field's label. Options with a `group` sit under their
 * heading, which stays at the top while its options scroll and is set at
 * normal weight while a search is on, so the part of it that matches stands
 * out. When nothing matches, it says so on screen too.
 *
 * @returns The panel, in a portal.
 */
export function SearchPanel<T extends SelectOption>({
  panelId,
  listId,
  labelId,
  searchRef,
  listRef,
  query,
  onQueryChange,
  onSearchKeyDown,
  activeId,
  multiselectable = false,
  groups,
  renderOption,
  announcement,
  footer = null,
}: SearchPanelProps<T>) {
  const t = useTranslations('common.select');
  const searching = query.trim() !== '';
  return (
    <Popover.Portal>
      <Popover.Content
        id={panelId}
        aria-labelledby={labelId}
        align="start"
        sideOffset={4}
        collisionPadding={SCREEN_GUTTER}
        onOpenAutoFocus={(event) => {
          // The search field takes the focus, with its text cursor after what's typed.
          event.preventDefault();
          const search = searchRef.current;
          search?.focus();
          search?.setSelectionRange(search.value.length, search.value.length);
        }}
        className="z-50 flex max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) max-w-[calc(100vw-2rem)] min-w-64 flex-col overflow-hidden rounded-lg border border-border bg-raised text-foreground shadow-lg"
      >
        <div className="relative border-b border-border p-2">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchRef}
            type="text"
            role="combobox"
            aria-labelledby={labelId}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t('searchPlaceholder')}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={onSearchKeyDown}
            className={cn(fieldControl, 'pl-9')}
          />
        </div>
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          aria-multiselectable={multiselectable || undefined}
          className="max-h-80 min-h-0 flex-1 overflow-y-auto p-1"
        >
          {groups.map((group, place) =>
            group.heading === undefined ? (
              group.options.map(renderOption)
            ) : (
              <div
                key={`${group.heading}-${group.options[0]?.value ?? ''}`}
                role="group"
                aria-labelledby={`${listId}-group-${place}`}
              >
                <div
                  id={`${listId}-group-${place}`}
                  role="presentation"
                  data-group-heading=""
                  className={cn(
                    searching ? searchedGroupHeading : groupHeading,
                    'sticky top-0 z-10 bg-raised',
                  )}
                >
                  <MatchedText text={group.heading} query={query} />
                </div>
                {group.options.map(renderOption)}
              </div>
            ),
          )}
        </div>
        {groups.length === 0 && (
          <p className="px-3 pt-1 pb-3 text-sm text-muted-foreground">{t('noMatches')}</p>
        )}
        {footer}
        <p role="status" className="sr-only">
          {announcement}
        </p>
      </Popover.Content>
    </Popover.Portal>
  );
}
