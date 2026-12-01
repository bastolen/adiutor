/**
 * @file The menu that narrows an SLA report down to one request type, as
 * links (`FilterMenu`), on the company's SLA tab and the staff's Reports
 * page. Its text comes from `slas.report`.
 */
import { getTranslations } from 'next-intl/server';

import FilterMenu from '@/components/ui/filter-menu';

/** A request type as the menu offers it. */
interface MenuType {
  /** Its key, the `type` parameter. */
  key: string;
  /** Its name. */
  name: string;
}

/**
 * The report's type menu: every type first, then each request type, each a
 * link to the report narrowed to it.
 *
 * @param props - Component props.
 * @param props.types - The request types, in their order (archived ones too: their past counts).
 * @param props.chosen - The type the report is narrowed to, if any.
 * @param props.hrefFor - The address of the report for a type, or for every type.
 */
export default async function ReportTypeMenu({
  types,
  chosen,
  hrefFor,
}: {
  types: readonly MenuType[];
  chosen: string | null;
  hrefFor: (type: string | undefined) => string;
}) {
  const t = await getTranslations('slas.report');
  return (
    <FilterMenu
      label={t('typeFilter')}
      menuLabel={t('typeMenu')}
      options={[
        { value: '', label: t('allTypes'), href: hrefFor(undefined), current: chosen === null },
        ...types.map(({ key, name }) => ({
          value: key,
          label: name,
          href: hrefFor(key),
          current: key === chosen,
        })),
      ]}
    />
  );
}
