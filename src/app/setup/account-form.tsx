/**
 * @file The setup's first form: the first Admin's account, with the browser's
 * time zone, which becomes the Admin's own and Adiutor's default until the
 * Basics step says otherwise.
 */
'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import Alert from '@/components/ui/alert';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import ResultAlert from '@/components/ui/result-alert';
import StepActions from '@/components/ui/step-actions';
import TextField from '@/components/ui/text-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import useBrowserTimeZone from '@/lib/i18n/use-browser-time-zone';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, NAME_MAX_LENGTH } from '@/lib/input-rules';

import setupAction from './actions';

/**
 * Name, email and password, with a button that makes the account and signs
 * in. The browser's zone goes along unseen; before the page has hydrated it's
 * empty, and Adiutor starts in UTC. When someone else made the account in
 * the meantime, the form makes place for that news and the way to sign in,
 * since it can't work any more.
 */
export default function AccountForm() {
  const t = useTranslations('setup.account');
  const tFields = useTranslations('auth.fields');
  const [result, formAction, pending, onSubmit] = useTransientActionState(setupAction, null);
  const timeZone = useBrowserTimeZone();

  if (result?.ok && result.data?.taken) {
    return (
      <Card>
        <div className="flex max-w-2xl flex-col items-start gap-4">
          <Alert tone="error" focusOnShow>
            {t('taken')}
          </Alert>
          <Button asChild>
            <Link href="/auth">{t('signIn')}</Link>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-8">
      <Card>
        <div className="flex max-w-2xl flex-col gap-4">
          <ResultAlert result={result} errorsOnly />
          <input type="hidden" name="timeZone" value={timeZone ?? ''} />
          <TextField
            label={tFields('yourName')}
            name="name"
            autoComplete="name"
            required
            maxLength={NAME_MAX_LENGTH}
          />
          <TextField
            label={tFields('email')}
            type="email"
            name="email"
            autoComplete="email"
            placeholder={tFields('emailPlaceholder')}
            required
          />
          <TextField
            label={tFields('password')}
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={MAX_PASSWORD_LENGTH}
            description={tFields('passwordHint', { min: MIN_PASSWORD_LENGTH })}
            required
          />
        </div>
      </Card>
      <StepActions forwardLabel={t('submit')} loading={pending} />
    </form>
  );
}
