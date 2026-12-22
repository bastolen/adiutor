/**
 * @file The "Delete company" card at the end of a deactivated company's
 * Settings, for staff Admins (decision 0104): what goes, what stays, that it
 * waits first, whether the accounts of the people who are only there go too,
 * and the company's name to type before it's planned. Once it's planned, the
 * notice under the company's header says so and cancels it, so the card isn't
 * shown.
 */
'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Card from '@/components/ui/card';
import CheckboxField from '@/components/ui/checkbox-field';
import TextField from '@/components/ui/text-field';
import TextLink from '@/components/ui/text-link';
import { DELETION_WAIT_DAYS } from '@/lib/deletion';
import { NAME_MAX_LENGTH } from '@/lib/input-rules';

import { planDeletionAction } from './actions';

/**
 * Props for {@link DeleteCard}.
 */
interface DeleteCardProps {
  /** The company. */
  company: {
    /** Its ID, sent with the form. */
    id: string;
    /** Its URL name, for the link to its Data tab. */
    slug: string;
    /** Its name, which they type to confirm. */
    name: string;
  };
  /** How many people are at this company only, whose accounts could go with it. */
  onlyHere: number;
}

/**
 * The link tag of the sentence about making a copy first.
 *
 * @param slug - The company's URL name.
 * @returns What renders the tag's text as a link to the company's Data tab.
 */
function dataLink(slug: string) {
  return function DataLink(chunks: ReactNode) {
    return <TextLink href={`/companies/${slug}/data`}>{chunks}</TextLink>;
  };
}

/**
 * The card with its dialog, which sends a staff Admin who hasn't lately to
 * confirm it's them first. Its text comes from `companies.settings.deletion`.
 */
export default function DeleteCard({ company, onlyHere }: DeleteCardProps) {
  const t = useTranslations('companies.settings.deletion');
  const { id, slug, name } = company;
  return (
    <Card
      id="delete-company"
      title={t('title')}
      tone="danger"
      description={t('description', { days: DELETION_WAIT_DAYS })}
    >
      <div>
        <ActionDialog
          action={planDeletionAction}
          fields={{ company: id }}
          triggerLabel={t('open')}
          triggerVariant="danger"
          title={t('dialogTitle', { name })}
          description={t('dialogDescription', { days: DELETION_WAIT_DAYS })}
          confirmLabel={t('confirm')}
          confirmFirst
        >
          <div className="flex flex-col gap-2 text-sm text-muted-foreground">
            <p>{t('stays')}</p>
            <p>{t('told')}</p>
            <p>{t.rich('copy', { link: dataLink(slug) })}</p>
            {onlyHere === 0 && <p>{t('noAccounts')}</p>}
          </div>
          {onlyHere > 0 && (
            <CheckboxField name="deleteAccounts" label={t('accounts', { count: onlyHere })} />
          )}
          <TextField
            label={t('nameLabel')}
            name="confirmName"
            maxLength={NAME_MAX_LENGTH}
            description={t('nameHint', { name })}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </ActionDialog>
      </div>
    </Card>
  );
}
