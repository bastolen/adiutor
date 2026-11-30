/**
 * @file The dialog that adds an SLA, or edits one, on the Requests tab of
 * Settings: its name and, for each request type, how its times are counted
 * and its response and resolution times in hours and minutes. Its text comes
 * from `admin.settings.requests.slas` and `slas`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { SLA_NAME_MAX_LENGTH } from '@/lib/input-rules';
import { hoursAndMinutes, SLA_COUNTINGS, SLA_MAX_HOURS, type SlaCounting } from '@/lib/slas';

import { addSlaAction, updateSlaAction } from './actions';

/** A request type the dialog may show. */
export interface SlaDialogType {
  /** Its key, which the fields are named with. */
  key: string;
  /** Its name. */
  name: string;
  /** Whether it's archived: shown only while the SLA has times for it, so they can be cleared. */
  archived: boolean;
}

/** What an SLA promises for a type now. */
export interface SlaDialogTarget {
  /** How its times are counted. */
  counting: SlaCounting;
  /** The response time in minutes, or `null` for none. */
  responseMinutes: number | null;
  /** The resolution time in minutes, or `null` for none. */
  resolutionMinutes: number | null;
}

/** An SLA as the dialog edits it. */
export interface EditedSla {
  /** Its ID, which the form sends. */
  id: string;
  /** Its name. */
  name: string;
  /** Whether it's archived: its name can change, its times can't. */
  archived: boolean;
  /** What it promises now, by type key. */
  targets: Readonly<Record<string, SlaDialogTarget>>;
}

/** Props for {@link SlaDialog}. */
interface SlaDialogProps {
  /** The SLA to edit; without one, the dialog adds an SLA. */
  sla?: EditedSla;
  /** Every request type, in order, archived ones too. */
  types: readonly SlaDialogType[];
}

/**
 * One time's two fields, hours and minutes, in a group named after the time.
 *
 * @param props - Component props.
 * @param props.legend - The time's name, e.g. "Response time".
 * @param props.typeKey - The type's key, for the fields' names.
 * @param props.prefix - The fields' name before the key: `response` or `resolution`.
 * @param props.minutes - The time now, or `null` for none.
 * @param props.disabled - Whether the fields are off.
 */
function TimeFields({
  legend,
  typeKey,
  prefix,
  minutes,
  disabled,
}: {
  legend: string;
  typeKey: string;
  prefix: 'response' | 'resolution';
  minutes: number | null;
  disabled: boolean;
}) {
  const t = useTranslations('admin.settings.requests.slas');
  const split = minutes === null ? null : hoursAndMinutes(minutes);
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-2 text-sm font-medium text-foreground">{legend}</legend>
      <div className="flex gap-3">
        <TextField
          label={t('hours')}
          name={`${prefix}Hours.${typeKey}`}
          type="number"
          inputMode="numeric"
          min={0}
          max={SLA_MAX_HOURS}
          step={1}
          defaultValue={split ? String(split.hours) : ''}
          className="w-20"
          disabled={disabled}
        />
        <TextField
          label={t('minutes')}
          name={`${prefix}Minutes.${typeKey}`}
          type="number"
          inputMode="numeric"
          min={0}
          max={59}
          step={1}
          defaultValue={split ? String(split.minutes) : ''}
          className="w-20"
          disabled={disabled}
        />
      </div>
    </fieldset>
  );
}

/**
 * A button that opens a wide dialog with an SLA's name and a group per
 * request type, named after it, with a Counted on select and the two times,
 * the select lined up with the times' fields. "Add SLA" shows the types
 * that aren't archived; "Edit" (named with the SLA for screen readers) also
 * shows an archived type while the SLA has times for it. A time with both
 * fields empty is no deadline. An archived SLA's dialog shows its times with
 * the fields off and sends none: only its name can change. A success is a
 * toast; a refusal (a name another SLA has, a time that isn't one, named
 * with its type) stays in the dialog, with what was typed.
 */
export default function SlaDialog({ sla = undefined, types }: SlaDialogProps) {
  const t = useTranslations('admin.settings.requests.slas');
  const tSlas = useTranslations('slas');
  const countings = SLA_COUNTINGS.map((value) => ({
    value,
    label: tSlas('counting', { counting: value }),
  }));
  /**
   * What the SLA promises a type now: its own entry only, so a type keyed
   * like an object's property (`constructor`) has none.
   *
   * @param key - The type's key.
   * @returns Its times, or `undefined`.
   */
  const targetOf = (key: string) =>
    sla && Object.hasOwn(sla.targets, key) ? sla.targets[key] : undefined;
  const shown = types.filter(({ key, archived }) => !archived || targetOf(key) !== undefined);
  const timesOff = sla?.archived ?? false;

  const fields = (
    <>
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={SLA_NAME_MAX_LENGTH}
        defaultValue={sla?.name}
        description={t('nameHint')}
        autoComplete="off"
        required
      />
      {timesOff && <p className="text-sm text-muted-foreground">{t('archivedNote')}</p>}
      <div className="divide-y divide-border border-t border-border">
        {shown.map((type) => {
          const target = targetOf(type.key);
          return (
            <fieldset key={type.key} className="flex flex-col gap-3 py-4">
              <legend className="float-left w-full text-sm font-semibold wrap-anywhere text-foreground">
                {type.archived ? t('archivedType', { name: type.name }) : type.name}
              </legend>
              {/* An archived SLA's times are read-only, so its form sends none. */}
              {!timesOff && <input type="hidden" name="types" value={type.key} />}
              <div className="grid gap-4 md:grid-cols-[11rem_max-content_max-content] md:items-end md:justify-start md:gap-x-6">
                <SelectField
                  label={t('counting')}
                  name={`counting.${type.key}`}
                  options={countings}
                  defaultValue={target?.counting ?? 'all_days'}
                  disabled={timesOff}
                />
                <TimeFields
                  legend={t('response')}
                  typeKey={type.key}
                  prefix="response"
                  minutes={target?.responseMinutes ?? null}
                  disabled={timesOff}
                />
                <TimeFields
                  legend={t('resolution')}
                  typeKey={type.key}
                  prefix="resolution"
                  minutes={target?.resolutionMinutes ?? null}
                  disabled={timesOff}
                />
              </div>
            </fieldset>
          );
        })}
      </div>
    </>
  );

  if (!sla) {
    return (
      <ActionDialog
        action={addSlaAction}
        triggerLabel={t('add')}
        title={t('addTitle')}
        description={t('formDescription')}
        confirmLabel={t('addConfirm')}
        tone="primary"
        size="wide"
      >
        {fields}
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      action={updateSlaAction}
      fields={{ sla: sla.id }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { name: sla.name })}
      title={t('editTitle', { name: sla.name })}
      description={t('formDescription')}
      confirmLabel={t('save')}
      tone="primary"
      size="wide"
    >
      {fields}
    </ActionDialog>
  );
}
