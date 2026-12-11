/**
 * @file A labelled field that holds several choices from a list that can be
 * searched, such as a request's tags. The chosen options show as chips above
 * a closed field, each with a button that removes it; the closed field opens
 * the same panel `SearchableSelect` has (`select-search-panel.tsx`), whose
 * list is `aria-multiselectable` and stays open while options are added and
 * removed. Built on Radix Popover, following the WAI-ARIA 1.2 combobox
 * pattern, with the keys of `searchable-select-keys.ts`.
 */
'use client';

import { ChevronDown, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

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
import { focusRing } from './styles';
import { useTransientState } from './use-transient-state';

/** One option of a {@link MultiSelectField}. */
export interface MultiSelectOption extends SelectOption {
  /**
   * It can't be added (e.g. an archived tag). Already chosen, it shows as a
   * chip all the same and can be removed.
   */
  disabled?: boolean;
  /**
   * Draws the label in the list and on its chip, e.g. in a tag's badge.
   *
   * @param label - The label's text, with the part that matches the search marked in the list.
   * @returns What to show.
   */
  render?: (label: ReactNode) => ReactNode;
}

/** Props for {@link MultiSelectField}. */
interface MultiSelectFieldProps {
  /** Visible label text: it names the closed field, the list and the chips. */
  label: string;
  /** The choices, in the order they're listed; the chips keep that order too. */
  options: readonly MultiSelectOption[];
  /** Field name, for forms: each chosen value is submitted under it (hidden inputs). */
  name?: string;
  /** The values chosen at first (uncontrolled). */
  defaultValue?: readonly string[];
  /** The values chosen (controlled). */
  value?: readonly string[];
  /**
   * Called with the values chosen once an option is added or removed.
   *
   * @param value - The values, in the options' order.
   */
  onValueChange?: (value: string[]) => void;
  /** The closed field's text. Defaults to "Choose…". */
  placeholder?: string;
  /** What shows while nothing is chosen. Defaults to "Nothing chosen yet.". */
  emptyText?: string;
  /** The most options that can be chosen; then the others can't be added. */
  max?: number;
  /** Help text under the field, linked to it for screen readers (`aria-describedby`). */
  description?: string;
  /** Disable the field and its chips. */
  disabled?: boolean;
  /** Busy: everything stays focusable, but nothing opens or changes. */
  busy?: boolean;
  /** Extra classes for the closed field. */
  className?: string;
}

/**
 * A field with several choices: the chosen options as removable chips, and a
 * closed field that opens a list to search and pick from.
 *
 * The closed field is a combobox named by the visible label. Opening it (a
 * click, Enter, Space or the arrow keys; a typed character starts the
 * search with it) gives the focus to the search field, which filters the
 * list as `SearchableSelect`'s does. Enter, or a click, adds the active
 * option, or removes it when it's chosen; the list stays open for the next
 * one, with the search emptied and the option still active, and a screen
 * reader hears what changed. Escape, Tab, Shift+Tab or a click outside close
 * it, with the focus back on the closed field.
 *
 * Each chip's button removes its option; the focus then goes to the next
 * chip's button, or the one before when it was the last, or the closed
 * field when no chip is left, never to the page. An option that's
 * `disabled` can't be added; with `max` chosen, no other can be, and the
 * list says so. Picking one that can't be added tells a screen reader why.
 *
 * Every chosen value is submitted under `name` through a hidden input, which
 * the server renders too. A form reset brings an uncontrolled field back to
 * its `defaultValue`. While `busy`, it keeps the focus but nothing opens or
 * changes. The panel and what's typed are gone when the user comes back to
 * the page (`useTransientState`).
 *
 * @returns The label, the chips, the closed field, its hidden inputs and, while open, the panel.
 */
export default function MultiSelectField({
  label,
  options,
  name = undefined,
  defaultValue = undefined,
  value = undefined,
  onValueChange = undefined,
  placeholder = undefined,
  emptyText = undefined,
  max = undefined,
  description = '',
  disabled = false,
  busy = false,
  className = '',
}: MultiSelectFieldProps) {
  const t = useTranslations('common.multiSelect');
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = description ? `${id}-description` : undefined;
  const listId = `${id}-list`;
  const panelId = `${id}-panel`;
  const [uncontrolled, setUncontrolled] = useState<readonly string[]>(defaultValue ?? []);
  const current = value ?? uncontrolled;
  const [open, setOpen] = useTransientState(false);
  const [query, setQuery] = useTransientState('');
  // The option the keys or the pointer moved to, and the search it was in.
  const [pointer, setPointer] = useState<{ query: string; value: string } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  // Where the focus goes once a chip is removed: the place of the chip that was removed, and its
  // option. Every removal renders again (`removals`), so it's settled by the render that follows,
  // also when a controlled field's parent keeps the value.
  const focusAfterRemoval = useRef<{ place: number; value: string } | null>(null);
  const [removals, setRemovals] = useState(0);

  const places = useMemo(
    () => new Map(options.map((option, place) => [option.value, place])),
    [options],
  );
  const chosenOptions = useMemo(
    () => options.filter((option) => current.includes(option.value)),
    [options, current],
  );
  const shown = useMemo(() => matchingOptions(options, query), [options, query]);
  const groups = useMemo(() => groupOptions(shown), [shown]);
  const full = max !== undefined && chosenOptions.length >= max;

  let activeValue: string | undefined;
  if (pointer?.query === query && shown.some((option) => option.value === pointer.value)) {
    activeValue = pointer.value;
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

  useResetWithForm(triggerRef, value !== undefined, () => setUncontrolled(defaultValue ?? []));
  const [announcement, setAnnouncement] = useMatchAnnouncement(open, query, shown.length);
  const listMounted = useActiveOptionInView(open, activeId);

  // Once a chip is removed, the focus goes to the chip that took its place, the one before it, or
  // the closed field. When the option is still chosen (a controlled field's parent kept the
  // value), its chip keeps the focus, and nothing waits for a later change.
  useEffect(() => {
    const removed = focusAfterRemoval.current;
    if (removed === null) {
      return;
    }
    focusAfterRemoval.current = null;
    if (current.includes(removed.value)) {
      return;
    }
    const buttons = chipsRef.current?.querySelectorAll<HTMLButtonElement>('[data-chip-remove]');
    const next = buttons?.[Math.min(removed.place, buttons.length - 1)];
    (next ?? triggerRef.current)?.focus();
  }, [current, removals]);

  /**
   * Whether an option can be added or removed now: one that's chosen can
   * always be removed; another can be added unless it's disabled or the
   * field is full.
   *
   * @param option - The option.
   * @returns Whether it can change.
   */
  const changeable = (option: MultiSelectOption) =>
    current.includes(option.value) || (!option.disabled && !full);

  /**
   * Sets the chosen values, in the options' order, and reports them.
   *
   * @param next - The values chosen now.
   */
  const choose = (next: readonly string[]) => {
    const ordered = options.flatMap((option) =>
      next.includes(option.value) ? [option.value] : [],
    );
    if (value === undefined) {
      setUncontrolled(ordered);
    }
    onValueChange?.(ordered);
  };

  /**
   * Adds an option, or removes it when it's chosen, if it can change now.
   *
   * @param option - The option.
   * @returns Whether it was chosen before, or `undefined` when nothing changed.
   */
  const toggle = (option: MultiSelectOption): boolean | undefined => {
    if (busy || disabled || !changeable(option)) {
      return undefined;
    }
    const was = current.includes(option.value);
    choose(was ? current.filter((chosen) => chosen !== option.value) : [...current, option.value]);
    return was;
  };

  /**
   * Adds or removes an option from the list, which stays open: the search
   * empties for the next one, the option stays active, and a screen reader
   * hears what changed. When the option can't be added, a screen reader
   * hears why: the field is full, or the option can't be chosen.
   *
   * @param option - The option.
   */
  const pickInList = (option: MultiSelectOption) => {
    const was = toggle(option);
    if (was === undefined) {
      if (!busy && !disabled) {
        setAnnouncement(
          full ? t('full', { max: max ?? 0 }) : t('unavailable', { option: option.label }),
        );
      }
      return;
    }
    setQuery('');
    setPointer({ query: '', value: option.value });
    setAnnouncement(t('changed', { change: was ? 'removed' : 'added', option: option.label }));
  };

  /**
   * Removes a chosen option with its chip's button, and moves the focus on.
   *
   * @param option - The option.
   * @param place - Its chip's place.
   */
  const removeChip = (option: MultiSelectOption, place: number) => {
    if (toggle(option) !== undefined) {
      focusAfterRemoval.current = { place, value: option.value };
      setRemovals((count) => count + 1);
    }
  };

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

  /** Closes the panel; the focus goes back to the closed field (Radix does that). */
  const closeList = () => {
    setOpen(false);
    setQuery('');
    setPointer(null);
    setAnnouncement('');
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
   * The search field's keys ({@link onSearchKey}): Enter adds or removes the
   * active option.
   *
   * @param event - The key press.
   */
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onSearchKey(event, {
      activeIndex,
      count: shown.length,
      /** Adds or removes the active option, when there is one. */
      pickActive: () => {
        if (active) {
          pickInList(active);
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
   * One option in the list: chosen ones are selected and checked, and one
   * that can't be added now is disabled.
   *
   * @param option - The option.
   * @returns Its element.
   */
  const renderOption = (option: MultiSelectOption) => {
    const chosen = current.includes(option.value);
    return (
      <ListOption
        key={option.value}
        id={optionId(option)}
        option={option}
        query={query}
        active={option.value === activeValue}
        selected={chosen}
        checked={chosen}
        disabled={!changeable(option)}
        label={option.render?.(<OptionLabel option={option} query={query} />)}
        onPoint={() => setPointer({ query, value: option.value })}
        onPick={() => pickInList(option)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label id={labelId} htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {chosenOptions.length > 0 ? (
        <ul ref={chipsRef} aria-labelledby={labelId} className="flex flex-wrap gap-2 py-0.5">
          {chosenOptions.map((option, place) => (
            <li
              key={option.value}
              className="inline-flex max-w-full min-w-0 items-center gap-0.5 rounded-lg border border-border bg-surface py-0.5 pr-0.5 pl-1.5 text-sm text-foreground"
            >
              <span className="min-w-0 wrap-anywhere">
                {option.render ? option.render(option.label) : <OptionLabel option={option} />}
              </span>
              <button
                type="button"
                data-chip-remove=""
                aria-label={t('remove', { option: option.label })}
                disabled={disabled}
                aria-disabled={busy || undefined}
                onClick={() => removeChip(option, place)}
                className={cn(
                  'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed aria-disabled:cursor-wait',
                  focusRing,
                )}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{emptyText ?? t('noneChosen')}</p>
      )}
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
            data-placeholder=""
            onKeyDown={onTriggerKeyDown}
            className={cn(selectTrigger, className)}
          >
            <span className="min-w-0">{placeholder ?? t('placeholder')}</span>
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
          multiselectable
          groups={groups}
          renderOption={renderOption}
          announcement={announcement}
          footer={
            full && (
              <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                {t('full', { max: max ?? 0 })}
              </p>
            )
          }
        />
      </Popover.Root>
      {name !== undefined &&
        chosenOptions.map((option) => (
          <input
            key={option.value}
            type="hidden"
            name={name}
            value={option.value}
            disabled={disabled}
          />
        ))}
      {description && (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}
