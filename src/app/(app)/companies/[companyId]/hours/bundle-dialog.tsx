/**
 * @file The dialog that adds a bundle of reserved hours to a company or
 * changes one, on its Hours tab (decision 0068): the hours reserved, the first
 * and last day, a reference and a note, and, as they're typed, what the
 * company's balance becomes today, worked out in the browser from the
 * counted time per day the page passes (`hoursBalance`), and how many more
 * entries of time the company sees when the bundle moves the first day of
 * its reserved hours earlier (decision 0069, `entriesNewlySeen`). Its text
 * comes from `companies.hours`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import DurationFields from '@/components/ui/duration-fields';
import TextField from '@/components/ui/text-field';
import { hoursAndMinutes, minutesFromFields } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import {
  BUNDLE_LATEST_DAY,
  BUNDLE_MAX_HOURS,
  BUNDLE_MAX_MINUTES,
  type BundleTerms,
  type DayEntries,
  type DayUsage,
  entriesNewlySeen,
  firstHoursDay,
  hoursBalance,
  isBundleDay,
  TIME_EARLIEST_DAY,
} from '@/lib/hours';
import { BUNDLE_NOTE_MAX_LENGTH, BUNDLE_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { addBundleAction, changeBundleAction } from './actions';

/** What a bundle holds, as its form shows it. */
export interface BundleFieldValues {
  /** The time reserved, in minutes. */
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
  /**
   * Its version, which the change sends back so a change made meanwhile isn't lost: the one the
   * dialog opened with, however the page behind it changes.
   */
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
  /** The entries per day the company would see once its reserved hours cover them. */
  seenEntries: readonly DayEntries[];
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

/**
 * What the preview is worked out from: today, the counted time per day, the
 * other bundles, the entries per day the company would see, and the first
 * day of the bundle being changed as it's saved (`null` for a new one).
 */
type PreviewContext = Pick<BundleDialogProps, 'today' | 'usage' | 'others' | 'seenEntries'> & {
  savedStartsOn: string | null;
};

/** What the dialog says below the fields: what the balance becomes, and what the company sees. */
interface Outlook {
  /** What the balance becomes. */
  preview: Preview;
  /** How many more entries of time the company sees with the bundle as it's typed. */
  seen: number;
  /** The first day as it's typed, from which they were logged. */
  from: string;
}

/**
 * Works out what the balance becomes with a bundle.
 *
 * @param terms - The bundle: its minutes (`null` or `undefined` when there's no time yet) and days.
 * @param terms.minutes - The time reserved, in minutes.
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
 * Works out how many more entries of time the company sees when a bundle
 * starts on a day: those from that day up to the first day of its reserved
 * hours until now, which counts the bundle being changed as it's saved.
 *
 * @param startsOn - The bundle's first day, as typed.
 * @param context - What it's worked out from.
 * @param context.others - The other bundles.
 * @param context.seenEntries - The entries per day the company would see.
 * @param context.savedStartsOn - The first day of the bundle being changed, as it's saved.
 * @returns How many; none for a day that isn't one.
 */
function newlySeenOf(
  startsOn: string,
  { others, seenEntries, savedStartsOn }: PreviewContext,
): number {
  if (!isBundleDay(startsOn)) {
    return 0;
  }
  const otherDays = others.map(({ startsOn: day }) => day);
  const before = firstHoursDay(savedStartsOn === null ? otherDays : [...otherDays, savedStartsOn]);
  const from = firstHoursDay([...otherDays, startsOn]);
  return from === null ? 0 : entriesNewlySeen(seenEntries, from, before);
}

/**
 * Works out what the dialog says with a bundle.
 *
 * @param terms - The bundle, as {@link previewOf} takes it.
 * @param context - What it's worked out from.
 * @returns What the dialog says.
 */
function outlookOf(terms: Parameters<typeof previewOf>[0], context: PreviewContext): Outlook {
  return {
    preview: previewOf(terms, context),
    seen: newlySeenOf(terms.startsOn, context),
    from: terms.startsOn,
  };
}

/**
 * Works out what the dialog says with the bundle as the form holds it.
 *
 * @param form - The element that holds the dialog's fields.
 * @param context - What it's worked out from.
 * @returns What the dialog says.
 */
function outlookOfForm(form: HTMLElement, context: PreviewContext): Outlook {
  /**
   * Reads one of the form's fields.
   *
   * @param name - Its name.
   * @returns What it holds, or empty.
   */
  const value = (name: string) =>
    form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value.trim() ?? '';
  return outlookOf(
    {
      minutes: minutesFromFields(value('hours'), value('minutes'), BUNDLE_MAX_HOURS),
      startsOn: value('startsOn'),
      endsOn: value('endsOn'),
    },
    context,
  );
}

/**
 * The dialog's fields and, below them, what the balance becomes and how many
 * more entries the company sees, which follow the fields as they're typed.
 * It mounts only while the dialog is open, so each opening starts from the
 * bundle as it is.
 *
 * @param props - Component props.
 * @param props.companyName - The company's name.
 * @param props.today - Today in Adiutor's default time zone.
 * @param props.usage - The company's counted time per day.
 * @param props.others - The company's other bundles that aren't removed.
 * @param props.seenEntries - The entries per day the company would see.
 * @param props.values - What the bundle holds, when it's being changed.
 */
function BundleFields({
  companyName,
  today,
  usage,
  others,
  seenEntries,
  values,
}: Omit<PreviewContext, 'savedStartsOn'> & {
  companyName: string;
  values: BundleFieldValues | null;
}) {
  const t = useTranslations('companies.hours');
  const tDuration = useTranslations('common.duration');
  const locale = useLocale();
  const context: PreviewContext = {
    today,
    usage,
    others,
    seenEntries,
    savedStartsOn: values?.startsOn ?? null,
  };
  const [{ preview, seen, from }, setOutlook] = useState<Outlook>(() =>
    values
      ? outlookOf(
          { minutes: values.minutes, startsOn: values.startsOn, endsOn: values.endsOn ?? '' },
          context,
        )
      : { preview: { kind: 'unsure' }, seen: 0, from: '' },
  );
  const time = 'minutes' in preview ? tDuration('text', hoursAndMinutes(preview.minutes)) : '';
  return (
    <div
      onChange={(event) => setOutlook(outlookOfForm(event.currentTarget, context))}
      className="flex flex-col gap-4"
    >
      <DurationFields
        legend={t('hoursLabel')}
        hoursName="hours"
        minutesName="minutes"
        maxHours={BUNDLE_MAX_HOURS}
        minutes={values?.minutes ?? null}
      />
      <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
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
      </div>
      <TextField
        label={t('referenceLabel')}
        name="reference"
        maxLength={BUNDLE_REFERENCE_MAX_LENGTH}
        defaultValue={values?.reference ?? ''}
        description={t('referenceHint', { company: companyName })}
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
      <div
        aria-live="polite"
        className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2 text-sm text-foreground"
      >
        <p>{t('preview', { kind: preview.kind, company: companyName, time })}</p>
        {seen > 0 && (
          <p>
            {t('previewSeen', {
              count: seen,
              company: companyName,
              day: formatCalendarDay(from, locale),
            })}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * A button that opens the dialog to add a bundle (the primary action of the
 * card) or change one: the hours and minutes reserved, the first day (today
 * to begin with), the last day (none: the hours don't expire), the
 * reference and the note, and below them what the company's balance becomes
 * today and how many more entries of time it sees, which follow the fields
 * as they're typed. A success is a toast; a
 * refusal stays in the dialog with what was typed, and a bundle changed or
 * removed meanwhile refreshes the page; the dialog sends the version it
 * opened with, so a second Save is refused too until it's closed.
 *
 * @param props - Component props.
 * @param props.company - The company's ID.
 * @param props.companyName - The company's name.
 * @param props.today - Today in Adiutor's default time zone.
 * @param props.usage - The company's counted time per day.
 * @param props.others - The company's other bundles that aren't removed.
 * @param props.seenEntries - The entries per day the company would see.
 * @param props.bundle - The bundle to change; left out to add one.
 */
export default function BundleDialog({
  company,
  companyName,
  today,
  usage,
  others,
  seenEntries,
  bundle = null,
}: BundleDialogProps) {
  const t = useTranslations('companies.hours');
  return (
    <ActionDialog
      action={bundle ? changeBundleAction : addBundleAction}
      fields={bundle ? { company, bundle: bundle.id } : { company }}
      keptFields={bundle ? { version: String(bundle.version) } : undefined}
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
        seenEntries={seenEntries}
        values={bundle?.values ?? null}
      />
    </ActionDialog>
  );
}
