/**
 * @file The button on a held mail's page that raises the mail as a request
 * (decision 0075), with the choice of company when its person may raise
 * requests in more than one.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { companyChoiceLabels } from '@/lib/company-choices';

import { confirmHeldMailAction } from './actions';

/** A company the mail can be raised in. */
export interface HeldMailFormCompany {
  /** Its ID, which the form sends. */
  id: string;
  /** Its name. */
  name: string;
  /** Its URL name, shown after the name of a company whose name another shares. */
  slug: string;
}

/**
 * Raises the mail through the link. With one company, the form sends it
 * along, so the mail is raised where the page said; with more, the person
 * chooses one first (the service refuses none, and the page says so
 * inline). Once it's raised, the page shows what it became instead; a
 * refusal (no company, too many tries) is shown inline, without a toast, as
 * on every signed-out page.
 *
 * @param props - Component props.
 * @param props.token - The link's token.
 * @param props.companies - Where the mail can be raised; a choice only with more than one.
 */
export default function HeldMailForm({
  token,
  companies,
}: {
  token: string;
  companies: readonly HeldMailFormCompany[];
}) {
  const t = useTranslations('requests.heldMail');
  const tCommon = useTranslations('common');
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    confirmHeldMailAction,
    null,
  );
  const [only] = companies.length === 1 ? companies : [];

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      {only && <input type="hidden" name="company" value={only.id} />}
      <ResultAlert result={result} errorsOnly />
      {companies.length > 1 && (
        <SelectField
          label={t('company')}
          name="company"
          options={companyChoiceLabels(companies, ({ name, slug }) =>
            tCommon('companyWithUrlName', { name, urlName: slug }),
          ).map(({ id, label }) => ({ value: id, label }))}
          defaultValue=""
          placeholder={t('companyPlaceholder')}
        />
      )}
      <Button type="submit" fullWidth loading={pending}>
        {t('raise')}
      </Button>
    </form>
  );
}
