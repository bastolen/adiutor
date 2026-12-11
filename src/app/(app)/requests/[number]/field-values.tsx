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

/**
 * One field in the Fields card: its name above its value, like a row of
 * the Details card.
 *
 * @param props - Component props.
 * @param props.term - The field's name.
 * @param props.children - Its value.
 */
function FieldRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-sm wrap-anywhere text-foreground">{children}</dd>
    </div>
  );
}

/**
 * The Fields card below a request's Details: every field the reader sees
 * that's placed in the card, in order, with its value or "Not filled in".
 * Nothing when no field is placed there.
 *
 * @param props - Component props.
 * @param props.fields - The request's fields as the reader gets them.
 */
export default function FieldsCard({ fields }: { fields: readonly RequestFieldValueView[] }) {
  const t = useTranslations('requests.fields');
  const placed = fields.filter(({ placement }) => placement === 'card');
  if (placed.length === 0) {
    return null;
  }
  return (
    <Card title={t('card')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-1">
        {placed.map((field) => (
          <FieldRow key={field.key} term={field.name}>
            <FieldValueText field={field} />
          </FieldRow>
        ))}
      </dl>
    </Card>
  );
}
