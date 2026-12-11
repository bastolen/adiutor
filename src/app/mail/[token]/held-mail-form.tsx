/**
 * @file The button on a held mail's page that confirms the mail (decision
 * 0075): it raises it as a request, with the choice of company when its
 * person may raise requests in more than one, or adds it as a reply to the
 * request its subject names.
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

/** What the form confirms the mail as: a new request, with where it can be raised, or a reply. */
export type HeldMailFormProps =
  | {
      /** The link's token. */
      token: string;
      /** A new request. */
      kind: 'request';
      /** Where the mail can be raised; a choice only with more than one. */
      companies: readonly HeldMailFormCompany[];
    }
  | {
      /** The link's token. */
      token: string;
      /** A reply to the request the page names. */
      kind: 'reply';
    };

/**
 * Confirms the mail through the link. A new request with one company sends
 * it along, so the mail is raised where the page said; with more, the
 * person chooses one first (the service refuses none, and the page says so
 * inline). A reply sends the token alone: the request it's added to is the
 * one the link was made for. Once it's confirmed, the page shows what it
 * became instead; a refusal (no company, too many tries) is shown inline,
 * without a toast, as on every signed-out page.
 *
 * @param props - Component props, {@link HeldMailFormProps}.
 * @param props.token - The link's token.
 */
export default function HeldMailForm({ token, ...confirmAs }: HeldMailFormProps) {
  const t = useTranslations('requests.heldMail');
  const tCommon = useTranslations('common');
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    confirmHeldMailAction,
    null,
  );
  const companies = confirmAs.kind === 'request' ? confirmAs.companies : [];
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
        {confirmAs.kind === 'reply' ? t('add') : t('raise')}
      </Button>
    </form>
  );
}
