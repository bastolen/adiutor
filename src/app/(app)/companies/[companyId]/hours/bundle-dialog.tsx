/**
 * @file The dialog that adds a bundle of prepaid hours to a company or
 * changes one, on its Hours tab (decision 0068): the hours bought, the first
 * and last day, a reference and a note, and, as they're typed, what the
 * company's balance becomes today, worked out in the browser from the
 * counted time per day the page passes (`hoursBalance`). Its text comes from
 * `companies.hours`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import DurationFields from '@/components/ui/duration-fields';
import TextField from '@/components/ui/text-field';
import { hoursAndMinutes, minutesFromFields } from '@/lib/calendar';
import {
  BUNDLE_LATEST_DAY,
  BUNDLE_MAX_HOURS,
  BUNDLE_MAX_MINUTES,
  type BundleTerms,
  type DayUsage,
  hoursBalance,
  isBundleDay,
  TIME_EARLIEST_DAY,
} from '@/lib/hours';
import { BUNDLE_NOTE_MAX_LENGTH, BUNDLE_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { addBundleAction, changeBundleAction } from './actions';

/** What a bundle holds, as its form shows it. */
export interface BundleFieldValues {
  /** The time bought, in minutes. */
  minutes: number;
  /** Its first day, `YYYY-MM-DD`. */
  startsOn: string;
  /** Its last day, or `null`. */
  endsOn: string | null;
  /** Its reference, or `null`. */
  reference: string | null;
  /** The staff's note, or `null`. */
  note: string | null;
}

/** The bundle being changed: its ID, its version and what it holds. */
export interface ChangedBundle {
  /** Its ID. */
  id: string;
  /** Its version, which the change sends back so a change made meanwhile isn't lost. */
  version: number;
  /** What it holds. */
  values: BundleFieldValues;
  /** The button's accessible name, which says which bundle it changes. */
  label: string;
}

/** Props for {@link BundleDialog}. */
interface BundleDialogProps {
  /** The company's ID. */
  company: string;
  /** The company's name, for the dialog's words. */
  companyName: string;
  /** Today in Adiutor's default time zone, which the days follow. */
  today: string;
  /** The company's counted time per day. */
  usage: readonly DayUsage[];
  /** The company's other bundles that aren't removed. */
  others: readonly BundleTerms[];
  /** The bundle to change; left out to add one. */
  bundle?: ChangedBundle | null;
}

/**
 * What the preview says: nothing to work out yet, a last day before the
 * first, no balance today, or what's left or over.
 */
type Preview =
  | { kind: 'unsure' }
  | { kind: 'ends' }
  | { kind: 'none' }
  | { kind: 'left' | 'over'; minutes: number };

/** What the balance is worked out from: today, the counted time per day and the other bundles. */
type PreviewContext = Pick<BundleDialogProps, 'today' | 'usage' | 'others'>;

/**
 * Works out what the balance becomes with a bundle.
 *
 * @param terms - The bundle: its minutes (`null` or `undefined` when there's no time yet) and days.
 * @param terms.minutes - The time bought, in minutes.
 * @param terms.startsOn - Its first day.
 * @param terms.endsOn - Its last day, or empty.
 * @param context - What the balance is worked out from.
 * @param context.today - Today.
 * @param context.usage - The counted time per day.
 * @param context.others - The other bundles.
 * @returns What the preview says.
 */
function previewOf(
  {
    minutes,
    startsOn,
    endsOn,
  }: { minutes: number | null | undefined; startsOn: string; endsOn: string },
  { today, usage, others }: PreviewContext,
): Preview {
  if (
    minutes === null ||
    minutes === undefined ||
    minutes > BUNDLE_MAX_MINUTES ||
    !isBundleDay(startsOn) ||
    (endsOn !== '' && !isBundleDay(endsOn))
  ) {
    return { kind: 'unsure' };
  }
  if (endsOn !== '' && endsOn < startsOn) {
    return { kind: 'ends' };
  }
  const balance = hoursBalance(
    [...others, { id: '', minutes, startsOn, endsOn: endsOn === '' ? null : endsOn }],
    usage,
    today,
  );
  if (!balance.started) {
    return { kind: 'none' };
  }
  return balance.left < 0
    ? { kind: 'over', minutes: -balance.left }
    : { kind: 'left', minutes: balance.left };
}

/**
 * Works out what the balance becomes with the bundle as the form holds it.
 *
 * @param form - The element that holds the dialog's fields.
 * @param context - What the balance is worked out from.
 * @returns What the preview says.
 */
function previewOfForm(form: HTMLElement, context: PreviewContext): Preview {
  /**
   * Reads one of the form's fields.
   *
   * @param name - Its name.
   * @returns What it holds, or empty.
   */
  const value = (name: string) =>
    form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value.trim() ?? '';
  return previewOf(
    {
      minutes: minutesFromFields(value('hours'), value('minutes'), BUNDLE_MAX_HOURS),
      startsOn: value('startsOn'),
      endsOn: value('endsOn'),
    },
    context,
  );
}

/**
 * The dialog's fields and, below them, what the balance becomes, which
 * follows the fields as they're typed. It mounts only while the dialog is
 * open, so each opening starts from the bundle as it is.
 *
 * @param props - Component props.
 * @param props.companyName - The company's name.
 * @param props.today - Today in Adiutor's default time zone.
 * @param props.usage - The company's counted time per day.
 * @param props.others - The company's other bundles that aren't removed.
 * @param props.values - What the bundle holds, when it's being changed.
 */
function BundleFields({
  companyName,
  today,
  usage,
  others,
  values,
}: PreviewContext & { companyName: string; values: BundleFieldValues | null }) {
  const t = useTranslations('companies.hours');
  const tDuration = useTranslations('common.duration');
  const [preview, setPreview] = useState<Preview>(() =>
    values
      ? previewOf(
          { minutes: values.minutes, startsOn: values.startsOn, endsOn: values.endsOn ?? '' },
          { today, usage, others },
        )
      : { kind: 'unsure' },
  );
  const time = 'minutes' in preview ? tDuration('text', hoursAndMinutes(preview.minutes)) : '';
  return (
    <div
      onChange={(event) => setPreview(previewOfForm(event.currentTarget, { today, usage, others }))}
      className="flex flex-col gap-4"
    >
      <DurationFields
        legend={t('hoursLabel')}
        hoursName="hours"
        minutesName="minutes"
        maxHours={BUNDLE_MAX_HOURS}
        minutes={values?.minutes ?? null}
      />
      <TextField
        label={t('startsLabel')}
        name="startsOn"
        type="date"
        min={TIME_EARLIEST_DAY}
        max={BUNDLE_LATEST_DAY}
        defaultValue={values?.startsOn ?? today}
        required
      />
      <TextField
        label={t('endsLabel')}
        name="endsOn"
        type="date"
        min={TIME_EARLIEST_DAY}
        max={BUNDLE_LATEST_DAY}
        defaultValue={values?.endsOn ?? ''}
        description={t('endsHint')}
      />
      <TextField
        label={t('referenceLabel')}
        name="reference"
        maxLength={BUNDLE_REFERENCE_MAX_LENGTH}
        defaultValue={values?.reference ?? ''}
        description={t('referenceHint')}
        autoComplete="off"
      />
      <TextField
        label={t('noteLabel')}
        name="note"
        maxLength={BUNDLE_NOTE_MAX_LENGTH}
        defaultValue={values?.note ?? ''}
        description={t('noteHint')}
        autoComplete="off"
      />
      <p aria-live="polite" className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
        {t('preview', { kind: preview.kind, company: companyName, time })}
      </p>
    </div>
  );
}

/**
 * A button that opens the dialog to add a bundle (the primary action of the
 * card) or change one: the hours and minutes bought, the first day (today
 * to begin with), the last day (none: the hours don't expire), the
 * reference and the note, and below them what the company's balance becomes
 * today, which follows the fields as they're typed. A success is a toast; a
 * refusal stays in the dialog with what was typed, and a bundle changed or
 * removed meanwhile refreshes the page.
 *
 * @param props - Component props.
 * @param props.company - The company's ID.
 * @param props.companyName - The company's name.
 * @param props.today - Today in Adiutor's default time zone.
 * @param props.usage - The company's counted time per day.
 * @param props.others - The company's other bundles that aren't removed.
 * @param props.bundle - The bundle to change; left out to add one.
 */
export default function BundleDialog({
  company,
  companyName,
  today,
  usage,
  others,
  bundle = null,
}: BundleDialogProps) {
  const t = useTranslations('companies.hours');
  return (
    <ActionDialog
      action={bundle ? changeBundleAction : addBundleAction}
      fields={
        bundle ? { company, bundle: bundle.id, version: String(bundle.version) } : { company }
      }
      triggerLabel={bundle ? t('change') : t('add')}
      triggerAriaLabel={bundle?.label}
      triggerVariant={bundle ? 'secondary' : 'primary'}
      title={bundle ? t('changeTitle') : t('addTitle')}
      description={bundle ? t('changeDescription') : t('addDescription', { company: companyName })}
      confirmLabel={bundle ? t('changeConfirm') : t('addConfirm')}
      tone="primary"
    >
      <BundleFields
        companyName={companyName}
        today={today}
        usage={usage}
        others={others}
        values={bundle?.values ?? null}
      />
    </ActionDialog>
  );
}
