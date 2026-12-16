/**
 * @file The consent page's form (decision 0086): how long the app stays
 * connected, **Allow**, and **Cancel**, which goes straight back to the app.
 * Allowing answers with the app's address, which the page then opens itself
 * (the Content Security Policy keeps forms to Adiutor), staying busy until it
 * has.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import {
  ConfirmFirstNote,
  ReturnToField,
  useRecentConfirmation,
} from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import {
  CONNECTION_IDLE_DAYS,
  CONNECTION_LIFETIMES,
  DEFAULT_CONNECTION_LIFETIME,
} from '@/lib/oauth';

import { allowAppAction } from './actions';
import openApp from './open-app';

/** Props for {@link ConsentForm}. */
export interface ConsentFormProps {
  /** The request's parameters, as `[name, value]`, sent back as hidden fields. */
  fields: [string, string][];
  /** The app's address that tells it the person didn't allow it. */
  denyUrl: string;
  /** Whether the person may allow it: not while a staff member is signed in as them. */
  mayAllow: boolean;
}

/**
 * The lifetime choice and the buttons. A refusal (a fresh sign-in needed,
 * too many connections) is shown inline; when the change needs a recent
 * confirmation, the note to confirm takes the button's place.
 *
 * @param props - Component props, {@link ConsentFormProps}.
 * @param props.fields - The request's parameters.
 * @param props.denyUrl - Where **Cancel** goes.
 * @param props.mayAllow - Whether **Allow** is offered.
 */
export default function ConsentForm({ fields, denyUrl, mayAllow }: ConsentFormProps) {
  const t = useTranslations('auth.appConsent');
  const { askToConfirm, mustConfirm } = useRecentConfirmation();
  const [result, formAction, pending, onSubmit] = useTransientActionState(allowAppAction, null, {
    resetOnSuccess: false,
  });
  const url = result?.ok ? result.data?.url : undefined;

  useEffect(() => {
    if (url !== undefined) {
      openApp(url);
    }
  }, [url]);

  const cancel = (
    <Button variant="secondary" fullWidth asChild>
      <a href={denyUrl}>{t('cancel')}</a>
    </Button>
  );
  if (!mayAllow) {
    return cancel;
  }
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (askToConfirm()) {
          event.preventDefault();
          return;
        }
        onSubmit(event);
      }}
      className="flex flex-col gap-5"
    >
      {fields.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ReturnToField />
      <ResultAlert result={result} errorsOnly />
      <SelectField
        label={t('lifetimeLabel')}
        name="lifetime"
        description={t('lifetimeHint', { days: CONNECTION_IDLE_DAYS })}
        options={CONNECTION_LIFETIMES.map((lifetime) => ({
          value: lifetime,
          label:
            lifetime === 'none' ? t('lifetimeNone') : t('lifetime', { days: Number(lifetime) }),
        }))}
        defaultValue={DEFAULT_CONNECTION_LIFETIME}
      />
      {mustConfirm ? (
        <ConfirmFirstNote>{t('confirmFirst')}</ConfirmFirstNote>
      ) : (
        <Button type="submit" fullWidth loading={pending || url !== undefined}>
          {t('allow')}
        </Button>
      )}
      {cancel}
    </form>
  );
}
