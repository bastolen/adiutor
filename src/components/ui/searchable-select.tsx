/**
 * @file The searchable kind of {@link SelectField}, for a field with many
 * options: the closed field opens a panel with a search field above the
 * list, and the list shows only the options whose label (or group heading)
 * contains what's typed, with that part marked. Built on Radix Popover, following the WAI-ARIA 1.2
 * combobox pattern: the closed field is a select-only combobox that opens
 * the panel, and the search field in it is an editable combobox that keeps
 * the focus while the arrow keys move through the list
 * (`aria-activedescendant`). Only `SelectField` renders it. What the keys
 * do is in `searchable-select-keys.ts`; the open panel, which
 * `MultiSelectField` shares, is in `select-search-panel.tsx`.
 */
'use client';

import { ChevronDown } from 'lucide-react';
import { Popover } from 'radix-ui';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';

import cn from '@/lib/cn';

import { onSearchKey, onTriggerKey } from './searchable-select-keys';
import { groupOptions, matchingOptions } from './select-option-list';
import { OptionLabel, type SelectOption, selectTrigger } from './select-options';
import {
  ListOption,
  SearchPanel,
  useActiveOptionInView,
  useMatchAnnouncement,
  useResetWithForm,
} from './select-search-panel';
import { useTransientState } from './use-transient-state';

/** Props for {@link SearchableSelect}. */
interface SearchableSelectProps {
  /** The closed field's ID, which the visible label points at (`htmlFor`). */
  id: string;
  /** The visible label's ID: it names the panel, the search field and the list too. */
  labelId: string;
  /** The help text's ID, if the field has one (`aria-describedby`). */
  descriptionId?: string;
  /** The choices. */
  options: readonly SelectOption[];
  /** Field name, for forms (submitted through a hidden input). */
  name?: string;
  /** Initial value (uncontrolled). */
  defaultValue?: string;
  /** Current value (controlled). */
  value?: string;
  /** Text shown while nothing is chosen (when the value is `''`). */
  placeholder?: string;
  /** Called with the new value once a different choice is picked. */
  onValueChange?: (value: string) => void;
  /** Disable the field. */
  disabled: boolean;
  /** Busy: focusable, but doesn't open. */
  busy: boolean;
  /** Extra classes for the closed field. */
  className: string;
}

/**
 * A select whose list can be searched, for a field with many options.
 *
 * The closed field looks and reads like the short select: a combobox named
 * by the visible label that shows the chosen option. Opening it (a click,
 * Enter, Space or the arrow keys) opens a panel with a search field, which
 * takes the focus, and the list under it with the chosen option in view.
 * Typing a character on the closed field opens it with that character in
 * the search.
 *
 * Typing filters the list at once, and shows the part of each option's
 * label, or of its group's heading, that matches in semibold
 * (`MatchedText`; the headings are at normal weight while a search is on).
 * The first option that matches becomes the active one.
 * The arrow keys move it one option, PageDown and PageUp ten, Home and End
 * to the first and the last; the active option is
 * filled and outlined, like the short select's. Enter (or a click) picks it
 * and closes the panel with the focus back on the field. Escape, Tab,
 * Shift+Tab or a click outside close it without changing the choice. A
 * screen reader hears how many options match once typing pauses, and
 * nothing matching is said on screen too.
 *
 * The value is submitted through a hidden input, which the server renders,
 * so a form sends the value it starts with before JavaScript loads, as the
 * short select's does. A form reset brings an uncontrolled field back to
 * its `defaultValue`. While `busy` it keeps the focus but doesn't open.
 * The panel and what's typed are gone when the user comes back to the page
 * (`useTransientState`), and the search starts empty each time it opens.
 *
 * @returns The closed field, its hidden input and, while open, the panel.
 */
export default function SearchableSelect({
  id,
  labelId,
  descriptionId = undefined,
  options,
  name = undefined,
  defaultValue = undefined,
  value = undefined,
  placeholder = undefined,
  onValueChange = undefined,
  disabled,
  busy,
  className,
}: SearchableSelectProps) {
  const listId = `${id}-list`;
  const panelId = `${id}-panel`;
  const [uncontrolled, setUncontrolled] = useState(defaultValue ?? '');
  const current = value ?? uncontrolled;
  const [open, setOpen] = useTransientState(false);
  const [query, setQuery] = useTransientState('');
  // The option the keys or the pointer moved to, and the search it was in; any other search
  // makes its first match the active option again.
  const [pointer, setPointer] = useState<{ query: string; value: string } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const places = useMemo(
    () => new Map(options.map((option, place) => [option.value, place])),
    [options],
  );
  const shown = useMemo(() => matchingOptions(options, query), [options, query]);
  const groups = useMemo(() => groupOptions(shown), [shown]);
  const chosen = options.find((option) => option.value === current);

  let activeValue: string | undefined;
  if (pointer?.query === query && shown.some((option) => option.value === pointer.value)) {
    activeValue = pointer.value;
  } else if (query.trim() === '' && chosen) {
    activeValue = chosen.value;
  } else {
    activeValue = shown[0]?.value;
  }
  const activeIndex = shown.findIndex((option) => option.value === activeValue);
  /**
   * An option's element ID, by its place among all the options, so it stays
   * the same while the search changes what's shown.
   *
   * @param option - The option.
   * @returns Its ID.
   */
  const optionId = (option: SelectOption) => `${id}-option-${places.get(option.value) ?? 0}`;
  const active = shown[activeIndex];
  const activeId = active ? optionId(active) : undefined;

  // A form reset brings an uncontrolled field back to the value it started with, as the short
  // select does, so forms that edit a saved setting aren't cleared after a save.
  useResetWithForm(triggerRef, value !== undefined, () => setUncontrolled(defaultValue ?? ''));
  // What the status says: how many options match, a moment after typing pauses.
  const [announcement, setAnnouncement] = useMatchAnnouncement(open, query, shown.length);
  // The active option stays in view as the keys move it; when the list appears, the chosen one is
  // put in its middle.
  const listMounted = useActiveOptionInView(open, activeId);

  /**
   * Opens the panel, if the field may open now.
   *
   * @param typed - What the search starts with: a character typed on the closed field.
   */
  const openList = (typed = '') => {
    if (busy || disabled) {
      return;
    }
    setQuery(typed);
    setPointer(null);
    setAnnouncement('');
    setOpen(true);
  };

  /** Closes the panel; the focus goes back to the field (Radix does that). */
  const closeList = () => {
    setOpen(false);
    setQuery('');
    setPointer(null);
    setAnnouncement('');
  };

  /**
   * Picks an option: it becomes the value (reported when it's a different
   * one), and the panel closes.
   *
   * @param next - The option's value.
   */
  const pick = (next: string) => {
    if (next !== current) {
      if (value === undefined) {
        setUncontrolled(next);
      }
      onValueChange?.(next);
    }
    closeList();
  };

  /**
   * The closed field's keys ({@link onTriggerKey}).
   *
   * @param event - The key press.
   */
  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onTriggerKey(event, {
      busy,
      open,
      openList,
      /**
       * Adds a character to the search and gives it the focus.
       *
       * @param character - The character typed.
       */
      typeInSearch: (character) => {
        setQuery((typed) => `${typed}${character}`);
        searchRef.current?.focus();
      },
    });
  };

  /**
   * The search field's keys ({@link onSearchKey}).
   *
   * @param event - The key press.
   */
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onSearchKey(event, {
      activeIndex,
      count: shown.length,
      /** Picks the active option, when there is one. */
      pickActive: () => {
        if (active) {
          pick(active.value);
        }
      },
      close: closeList,
      /**
       * Makes the option at a place the active one, in this search.
       *
       * @param index - Its place among the options shown.
       */
      moveTo: (index) => {
        const option = shown[index];
        if (option) {
          setPointer({ query, value: option.value });
        }
      },
    });
  };

  /**
   * One option in the list.
   *
   * @param option - The option.
   * @returns Its element.
   */
  const renderOption = (option: SelectOption) => (
    <ListOption
      key={option.value}
      id={optionId(option)}
      option={option}
      query={query}
      active={option.value === activeValue}
      selected={option.value === activeValue}
      checked={option.value === current}
      onPoint={() => setPointer({ query, value: option.value })}
      onPick={() => pick(option.value)}
    />
  );

  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) {
            openList();
          } else {
            closeList();
          }
        }}
      >
        <Popover.Trigger asChild>
          <button
            ref={triggerRef}
            type="button"
            id={id}
            role="combobox"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            disabled={disabled}
            aria-busy={busy || undefined}
            aria-disabled={busy || undefined}
            aria-describedby={descriptionId}
            data-placeholder={chosen ? undefined : ''}
            onKeyDown={onTriggerKeyDown}
            className={cn(selectTrigger, className)}
          >
            <span className="min-w-0">
              {chosen ? <OptionLabel option={chosen} /> : placeholder}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </Popover.Trigger>
        <SearchPanel
          panelId={panelId}
          listId={listId}
          labelId={labelId}
          searchRef={searchRef}
          listRef={listMounted}
          query={query}
          onQueryChange={(typed) => {
            setQuery(typed);
            if (typed.trim() === '') {
              setAnnouncement('');
            }
          }}
          onSearchKeyDown={onSearchKeyDown}
          activeId={activeId}
          groups={groups}
          renderOption={renderOption}
          announcement={announcement}
        />
      </Popover.Root>
      {name !== undefined && (
        <input type="hidden" name={name} value={current} disabled={disabled} />
      )}
    </>
  );
}
