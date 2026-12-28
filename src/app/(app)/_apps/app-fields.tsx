/**
 * @file The fields of an app's form, for adding one and for changing one: its
 * name, who it's for (the staff's own apps only), where it runs (only when
 * adding), what it may ask for and its redirect addresses. Their text comes
 * from `apps.fields`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import RadioField from '@/components/ui/radio-field';
import TextField from '@/components/ui/text-field';
import TextAreaField from '@/components/ui/textarea-field';
import type { ApiScope } from '@/lib/api-tokens';
import {
  MAX_OAUTH_APP_NAME_LENGTH,
  MAX_REDIRECT_URIS,
  OAUTH_APP_KINDS,
  type OAuthAudience,
  STAFF_APP_AUDIENCES,
} from '@/lib/oauth';

/** An app as its form starts from, when it's changed. */
export interface EditedApp {
  /** Its name. */
  name: string;
  /** Who it's for. */
  audience: OAuthAudience;
  /** What it may ask for. */
  scopes: readonly ApiScope[];
  /** Its redirect addresses. */
  redirectUris: readonly string[];
}

/** Props for {@link AppFields}. */
interface AppFieldsProps {
  /** The app to change; without one, the fields are for a new app, which also picks its kind. */
  app?: EditedApp;
  /** Whether it's a company's own app, which is always its company's and never works as staff. */
  forCompany: boolean;
}

/**
 * The fields, posted as `name`, `audience` (`everyone` or `staff`, not for a
 * company's app), `kind` (new apps only), `access` (`read` or
 * `write`, which includes reading) and `redirectUris` (one address per line).
 * An edit also posts `audienceFrom`, whom the app was for when the form
 * opened, so that saving never undoes a colleague's change unnoticed.
 */
export default function AppFields({ app = undefined, forCompany }: AppFieldsProps) {
  const t = useTranslations('apps.fields');
  // As the form opened with it, also when the page behind it is refreshed meanwhile.
  const [audienceFrom] = useState(app?.audience);
  const writes = app?.scopes.includes('write') ?? false;
  return (
    <>
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={MAX_OAUTH_APP_NAME_LENGTH}
        defaultValue={app?.name}
        description={t('nameHint')}
        autoComplete="off"
        required
      />
      {!forCompany && audienceFrom !== undefined && (
        <input type="hidden" name="audienceFrom" value={audienceFrom} />
      )}
      {!forCompany && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-foreground">
            {t('audienceLegend')}
          </legend>
          {STAFF_APP_AUDIENCES.map((audience) => (
            <RadioField
              key={audience}
              name="audience"
              value={audience}
              label={t(audience)}
              description={t(`${audience}Hint`)}
              defaultChecked={audience === (app?.audience ?? 'everyone')}
            />
          ))}
        </fieldset>
      )}
      {!app && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-foreground">{t('kindLegend')}</legend>
          {OAUTH_APP_KINDS.map((kind) => (
            <RadioField
              key={kind}
              name="kind"
              value={kind}
              label={t(kind)}
              description={t(`${kind}Hint`)}
              defaultChecked={kind === 'confidential'}
            />
          ))}
        </fieldset>
      )}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('accessLegend')}</legend>
        <RadioField
          name="access"
          value="read"
          label={t('accessRead')}
          description={t('accessReadHint')}
          defaultChecked={!writes}
        />
        <RadioField
          name="access"
          value="write"
          label={t('accessWrite')}
          description={t(forCompany ? 'accessWriteHintCompany' : 'accessWriteHint')}
          defaultChecked={writes}
        />
      </fieldset>
      <TextAreaField
        label={t('redirectLabel')}
        name="redirectUris"
        rows={4}
        defaultValue={app?.redirectUris.join('\n')}
        description={t('redirectHint', { max: MAX_REDIRECT_URIS })}
        autoComplete="off"
        spellCheck={false}
        required
      />
    </>
  );
}
