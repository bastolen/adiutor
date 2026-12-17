/**
 * @file A select that saves as soon as a value is picked, in a form of its
 * own: a request's status (`StatusSelect`) and a task's. Where it's used
 * decides what it saves with (the action, the fields that go with it) and
 * what it says; its behaviour is `useSaveOnPick`'s.
 */
'use client';

import type { ActionResult } from '@/lib/action-result';

import SelectField, { type SelectOption } from './select-field';
import Spinner from './spinner';
import useSaveOnPick from './use-save-on-pick';

/** Props for {@link SaveOnPickSelect}. */
interface SaveOnPickSelectProps {
  /** The server action that saves a picked value, with the form's fields. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** The hidden fields that go with each save, e.g. the request's number and the value the page showed. */
  fields: Readonly<Record<string, string>>;
  /** The select's own field, e.g. `status`. */
  name: string;
  /** Its saved value. */
  saved: string;
  /** The values to choose from, with their names. */
  options: readonly SelectOption[];
  /** The select's name for screen readers, e.g. "Status": the row it stands in shows it already. */
  label: string;
  /** What screen readers hear while a value is saved, e.g. "Saving…". */
  savingLabel: string;
}

/**
 * A select that saves when a value is picked (`useSaveOnPick`), like the
 * role select of a member. It only commits on Enter, Space or click, so
 * moving through the values with the arrow keys never saves one by accident.
 * It stays mounted and focusable while saving (busy, not disabled), so
 * keyboard focus stays on it; the outcome is a toast, and a refusal is also
 * shown under the select, which goes back to the saved value. As wide as its
 * place: the longest value wraps rather than being cut off.
 *
 * @returns The select in its form.
 */
export default function SaveOnPickSelect({
  action,
  fields,
  name,
  saved,
  options,
  label,
  savingLabel,
}: SaveOnPickSelectProps) {
  const { formRef, formAction, onSubmit, result, pending, shown, pick, save } = useSaveOnPick(
    action,
    { name, saved },
  );

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      className="flex w-full flex-col gap-1"
    >
      {Object.entries(fields).map(([field, value]) => (
        <input key={field} type="hidden" name={field} value={value} />
      ))}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SelectField
            label={label}
            hideLabel
            name={name}
            options={options}
            value={shown}
            busy={pending}
            onValueChange={(next) => {
              if (next === shown) {
                return;
              }
              pick(next);
              save(next);
            }}
            className="h-auto min-h-9 py-1.5"
          />
        </div>
        {pending && (
          <>
            <Spinner className="text-muted-foreground" />
            <span className="sr-only" role="status">
              {savingLabel}
            </span>
          </>
        )}
      </div>
      {result && !result.ok && (
        <span role="alert" className="max-w-56 text-xs font-medium text-danger">
          {result.message}
        </span>
      )}
    </form>
  );
}
