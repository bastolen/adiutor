/**
 * @file "How this is counted": the rules behind a report card's numbers, at
 * the top of the card and closed until the reader opens it, so the card's
 * description stays one sentence. What a reader needs to read the numbers
 * right (the period, the time zone, that a time is a median) belongs in the
 * description, never only here. Used by the staff's reports and by the cards
 * on a company's SLA and Hours tabs.
 */
import { useTranslations } from 'next-intl';

import Disclosure from '@/components/ui/disclosure';

/**
 * The line that opens the rules, against the same edge as the card's header, which it follows.
 *
 * @param props - Component props.
 * @param props.rules - The rules, each a sentence of its own.
 */
export default function HowCounted({ rules }: { rules: readonly string[] }) {
  const t = useTranslations('common');
  return (
    <div className="px-6">
      <Disclosure summary={t('howCounted')}>
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}
