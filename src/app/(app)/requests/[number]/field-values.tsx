/**
 * @file A request's custom fields on its page (decision 0078): the value of
 * one field as its reader reads it, for a row of the Details card, and the
 * Fields card below Details with the fields placed there. Only the fields
 * the service gives the reader reach this file: a field the staff fill in
 * never reaches someone at the company. Its text comes from
 * `requests.fields`.
 */
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import DetailRow, { type DetailLayout, detailList } from '@/components/ui/detail-row';
import { formatCalendarDay, formatFieldNumber, formatList } from '@/lib/format';
import type { RequestFieldValueView } from '@/server/requests';

/**
 * One field's value as its reader reads it: "Not filled in" when it has
 * none, a long text with its line breaks, a number and a day as the
 * reader's language writes them, the chosen options by their names, and
 * yes or no in their words.
 *
 * @param props - Component props.
 * @param props.field - The field, with the request's value.
 */
export function FieldValueText({ field }: { field: RequestFieldValueView }) {
  const t = useTranslations('requests.fields');
  const locale = useLocale();
  const { value } = field;
  if (value === null) {
    return <span className="text-muted-foreground">{t('notFilled')}</span>;
  }
  switch (value.kind) {
    case 'long_text':
      return <span className="whitespace-pre-line">{value.value}</span>;
    case 'number':
      return <span>{formatFieldNumber(value.value as `${number}`, locale)}</span>;
    case 'date':
      return <time dateTime={value.value}>{formatCalendarDay(value.value, locale)}</time>;
    case 'choice':
      return (
        <span>
          {formatList(
            field.chosen.map(({ name }) => name),
            locale,
          )}
        </span>
      );
    case 'yes_no':
      return <span>{value.value ? t('yes') : t('no')}</span>;
    default:
      return <span>{value.value}</span>;
  }
}

/** The longest short text that stands beside its field's name; a longer one goes below it. */
const MAX_BESIDE_LENGTH = 40;

/**
 * Where a field's value stands in its row: one short value beside the name; a
 * long text, a longer short one and a choice of several options below it.
 *
 * @param field - The field, with the request's value.
 * @returns Where its value stands.
 */
export function fieldLayout(field: RequestFieldValueView): DetailLayout {
  const { value, multiple } = field;
  switch (value?.kind) {
    case 'long_text':
      return 'below';
    case 'short_text':
      return value.value.length > MAX_BESIDE_LENGTH ? 'below' : 'beside';
    case 'choice':
      return multiple ? 'below' : 'beside';
    default:
      return 'beside';
  }
}

/**
 * The Fields card below a request's Details: every field the reader sees
 * that's placed in the card, in order, with its value or "Not filled in".
 * Nothing when no field is placed there.
 *
 * @param props - Component props.
 * @param props.fields - The request's fields as the reader gets them.
 * @param props.editFields - The button that changes them, when the reader may change one that's
 *   placed in the card.
 */
export default function FieldsCard({
  fields,
  editFields = null,
}: {
  fields: readonly RequestFieldValueView[];
  editFields?: ReactNode;
}) {
  const t = useTranslations('requests.fields');
  const placed = fields.filter(({ placement }) => placement === 'card');
  if (placed.length === 0) {
    return null;
  }
  return (
    <Card title={t('card')} actions={editFields && <div className="-mr-3">{editFields}</div>}>
      <dl className={detailList}>
        {placed.map((field) => (
          <DetailRow key={field.key} term={field.name} layout={fieldLayout(field)}>
            <FieldValueText field={field} />
          </DetailRow>
        ))}
      </dl>
    </Card>
  );
}
