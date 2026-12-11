/**
 * @file The options of a choice field, inside the dialog that adds or edits
 * a custom field on the Requests tab of Settings (decision 0075): a row per
 * option with its name, Up and Down, and Archive or Restore (Remove for an
 * option that isn't saved yet), and a button that adds one. Its text comes
 * from `admin.settings.requests.fields.options`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import Button from '@/components/ui/button';
import TextField from '@/components/ui/text-field';
import {
  FIELD_OPTION_NAME_MAX_LENGTH,
  MAX_FIELD_OPTIONS,
  MAX_FIELD_OPTIONS_KEPT,
} from '@/lib/input-rules';

/** An option as the editor holds it. */
interface EditedOption {
  /** What tells the rows apart while the dialog is open: the key, or a made-up one for a new option. */
  row: string;
  /** The saved option's key, which the form sends; `undefined` for a new option. */
  key: string | undefined;
  /** Its name, as typed. */
  name: string;
  /** Whether it's to be archived. */
  archived: boolean;
}

/** The controls of a row that keep focus after a change: its name, Up and Down. */
type RowControl = 'name' | 'up' | 'down';

/** Where focus goes after a change of the rows: a control of a row, or the add button. */
type FocusTarget = { row: string; control: RowControl } | 'add';

/** Props for {@link FieldOptionsEditor}. */
interface FieldOptionsEditorProps {
  /** The field's saved options in their order, archived ones too; none for a new field. */
  options: readonly { key: string; name: string; archived: boolean }[];
}

/**
 * The options editor. Each option sends three fields in its order:
 * `optionKey` (empty for a new one), `optionName` and `optionArchived`
 * (`yes` or `no`). A saved option is archived, never removed, since requests
 * may have chosen it; one added in this dialog can be removed again. A new
 * field starts with one empty option.
 *
 * Focus stays where the keyboard is: a moved option's button moves with it
 * (Up on the first option and Down on the last stay focusable, off), Archive
 * becomes Restore on the same button, a new option's name takes focus, and
 * a removed option hands focus to the name of the one that took its place
 * (or the one before it, or the add button). The add button is off once a
 * field offers as many options as it may.
 *
 * @param props - Component props.
 * @param props.options - The field's saved options in their order; none for a new field.
 */
export default function FieldOptionsEditor({ options }: FieldOptionsEditorProps) {
  const t = useTranslations('admin.settings.requests.fields.options');
  const made = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const fullId = useId();
  /** Where focus goes once the rows have changed; read and cleared by the effect below. */
  const focusNext = useRef<FocusTarget | null>(null);
  const [rows, setRows] = useState<EditedOption[]>(() =>
    options.length > 0
      ? options.map(({ key, name, archived }) => ({ row: key, key, name, archived }))
      : [{ row: 'new-0', key: undefined, name: '', archived: false }],
  );

  useEffect(() => {
    const focus = focusNext.current;
    focusNext.current = null;
    if (focus === null || !list.current) {
      return;
    }
    // Compared as text, never put in a selector, so no row's name can change what's matched.
    const target = [...list.current.querySelectorAll<HTMLElement>('[data-row-control]')].find(
      (element) =>
        focus === 'add'
          ? element.dataset.rowControl === 'add'
          : element.dataset.row === focus.row && element.dataset.rowControl === focus.control,
    );
    target?.focus();
  }, [rows]);

  const active = rows.filter(({ archived }) => !archived).length;
  const full = active >= MAX_FIELD_OPTIONS || rows.length >= MAX_FIELD_OPTIONS_KEPT;

  /**
   * Changes one row.
   *
   * @param row - The row.
   * @param changed - What changes in it.
   */
  const change = (row: string, changed: Partial<EditedOption>) =>
    setRows((current) =>
      current.map((each) => (each.row === row ? { ...each, ...changed } : each)),
    );

  /**
   * Moves a row one place, keeping focus on the button that moved it.
   *
   * @param index - The row's place.
   * @param control - Which way: `up` or `down`.
   */
  const move = (index: number, control: 'up' | 'down') => {
    const to = control === 'up' ? index - 1 : index + 1;
    const moved = rows[index];
    if (!moved || to < 0 || to >= rows.length) {
      return;
    }
    const next = rows.filter((_, place) => place !== index);
    next.splice(to, 0, moved);
    setRows(next);
    focusNext.current = { row: moved.row, control };
  };

  /** Adds an empty option at the end, and puts focus in its name. */
  const add = () => {
    made.current += 1;
    const row = `new-${made.current}`;
    setRows((current) => [...current, { row, key: undefined, name: '', archived: false }]);
    focusNext.current = { row, control: 'name' };
  };

  /**
   * Removes an option added in this dialog, handing focus on.
   *
   * @param index - Its place.
   */
  const remove = (index: number) => {
    const next = rows.filter((_, place) => place !== index);
    const neighbour = next[index] ?? next[index - 1];
    setRows(next);
    focusNext.current = neighbour ? { row: neighbour.row, control: 'name' } : 'add';
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-foreground">{t('legend')}</legend>
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
      <div ref={list} className="flex flex-col gap-3">
        <ol aria-label={t('listLabel')} className="flex flex-col gap-3">
          {rows.map((option, index) => {
            const number = index + 1;
            return (
              <li
                key={option.row}
                className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-end"
              >
                <input type="hidden" name="optionKey" value={option.key ?? ''} />
                <input type="hidden" name="optionArchived" value={option.archived ? 'yes' : 'no'} />
                <div className="min-w-0 grow">
                  <TextField
                    label={t('nameLabel', { number })}
                    name="optionName"
                    value={option.name}
                    onChange={(event) => change(option.row, { name: event.target.value })}
                    maxLength={FIELD_OPTION_NAME_MAX_LENGTH}
                    description={option.archived ? t('archivedHint') : undefined}
                    autoComplete="off"
                    required
                    data-row={option.row}
                    data-row-control="name"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('moveUpLabel', { number })}
                    disabled={index === 0}
                    focusableWhenDisabled
                    onClick={() => move(index, 'up')}
                    data-row={option.row}
                    data-row-control="up"
                  >
                    {t('moveUp')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('moveDownLabel', { number })}
                    disabled={index === rows.length - 1}
                    focusableWhenDisabled
                    onClick={() => move(index, 'down')}
                    data-row={option.row}
                    data-row-control="down"
                  >
                    {t('moveDown')}
                  </Button>
                  {/* One button that changes, so focus stays on it when Archive becomes Restore. */}
                  {option.key === undefined ? (
                    <Button
                      variant="danger-subtle"
                      size="sm"
                      aria-label={t('removeLabel', { number })}
                      onClick={() => remove(index)}
                    >
                      {t('remove')}
                    </Button>
                  ) : (
                    <Button
                      variant={option.archived ? 'secondary' : 'danger-subtle'}
                      size="sm"
                      aria-label={
                        option.archived
                          ? t('restoreLabel', { number })
                          : t('archiveLabel', { number })
                      }
                      onClick={() => change(option.row, { archived: !option.archived })}
                    >
                      {option.archived ? t('restore') : t('archive')}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={full}
            focusableWhenDisabled
            aria-describedby={full ? fullId : undefined}
            onClick={add}
            data-row-control="add"
          >
            {t('add')}
          </Button>
          {full && (
            <p id={fullId} className="text-xs text-muted-foreground">
              {t('full', { maximum: MAX_FIELD_OPTIONS })}
            </p>
          )}
        </div>
      </div>
    </fieldset>
  );
}
