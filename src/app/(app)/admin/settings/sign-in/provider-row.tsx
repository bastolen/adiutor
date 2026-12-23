/**
 * @file A provider's row in Settings' "Sign-in providers" card
 * (decision 0096): whether its sign-in is on, with the dialog that sets it
 * up and Turn off, or, while the server's environment chooses its
 * credentials, the dialog that shows them. Its text comes from
 * `admin.settings.signInProviders`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import PROVIDER_ICONS from '@/components/brand/provider-icons';
import Badge from '@/components/ui/badge';
import CopyField from '@/components/ui/copy-field';
import { DescriptionList, DescriptionRow } from '@/components/ui/description-list';
import GuideLink from '@/components/ui/guide-link';
import RadioField from '@/components/ui/radio-field';
import RowAction from '@/components/ui/row-action';
import useSetByEnvironment from '@/components/ui/set-by-environment';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow from '@/components/ui/setting-row';
import { OnOffBadge } from '@/components/ui/setting-switch';
import SettingView from '@/components/ui/setting-view';
import TextField from '@/components/ui/text-field';
import { PROVIDER_FIELD_MAX_LENGTH } from '@/lib/input-rules';
import {
  DIRECTORY_ACCOUNTS,
  hasDirectories,
  isMfaProvider,
  PROVIDER_LABELS,
} from '@/lib/sign-in/oauth-providers';
import type { SignInProviderSettings } from '@/server/auth/provider-settings';

import { saveSignInProviderAction, turnOffSignInProviderAction } from './actions';

/**
 * Props for {@link ProviderRow} and its parts.
 */
interface ProviderProps {
  /** The provider as it's set up now, without its secret. */
  settings: SignInProviderSettings;
}

/**
 * The address to register at the provider, to copy.
 */
function CallbackAddress({ settings }: ProviderProps) {
  const t = useTranslations('admin.settings.signInProviders.callback');
  return (
    <CopyField
      label={t('label')}
      value={settings.callbackUrl}
      description={t(`hints.${settings.provider}`)}
    />
  );
}

/**
 * The directory the app belongs to, and whether accounts of any directory
 * may sign in or only that one's, for a provider that has them.
 */
function DirectoryFields({ settings }: ProviderProps) {
  const t = useTranslations('admin.settings.signInProviders.directory');
  const provider = PROVIDER_LABELS[settings.provider];
  const { directory } = settings;
  const chosen = directory?.only ? 'directory' : 'any';
  return (
    <>
      <TextField
        label={t('idLabel')}
        name="directoryId"
        autoComplete="off"
        spellCheck={false}
        maxLength={PROVIDER_FIELD_MAX_LENGTH}
        defaultValue={directory?.id}
        description={t('idHint', { provider })}
        className="font-mono"
        required
      />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('legend')}</legend>
        {DIRECTORY_ACCOUNTS.map((accounts) => (
          <RadioField
            key={accounts}
            name="accounts"
            value={accounts}
            label={t(accounts, { provider })}
            description={t(`${accounts}Hint`)}
            defaultChecked={accounts === chosen}
          />
        ))}
      </fieldset>
    </>
  );
}

/**
 * The dialog's fields, starting from the saved client ID. The secret is
 * never shown: a saved one is kept while its field is left empty and the
 * client ID stays the same, unless it can't be read any more.
 */
function ProviderFields({ settings }: ProviderProps) {
  const t = useTranslations('admin.settings.signInProviders');
  const provider = PROVIDER_LABELS[settings.provider];
  const keepsSecret = settings.clientId !== null && !settings.secretUnreadable;
  return (
    <>
      <input type="hidden" name="provider" value={settings.provider} />
      <CallbackAddress settings={settings} />
      <TextField
        label={t('clientId')}
        name="clientId"
        autoComplete="off"
        spellCheck={false}
        maxLength={PROVIDER_FIELD_MAX_LENGTH}
        defaultValue={settings.clientId ?? undefined}
        className="font-mono"
        required
      />
      <TextField
        label={t('clientSecret')}
        name="clientSecret"
        type="password"
        autoComplete="new-password"
        maxLength={PROVIDER_FIELD_MAX_LENGTH}
        description={keepsSecret ? t('secretSaved') : t('secretHint')}
        required={!keepsSecret}
      />
      {hasDirectories(settings.provider) && <DirectoryFields settings={settings} />}
      <p className="text-sm text-muted-foreground">
        {t('whoIsTold', { provider })} <GuideLink path="/self-hosting/sign-in-providers/" />
      </p>
    </>
  );
}

/**
 * The row of a provider whose credentials the server's environment chooses,
 * with View for its client ID and callback address.
 */
function EnvironmentRow({ settings }: ProviderProps) {
  const t = useTranslations('admin.settings.signInProviders');
  const setByEnvironment = useSetByEnvironment();
  const name = PROVIDER_LABELS[settings.provider];
  const Icon = PROVIDER_ICONS[settings.provider];
  const note = setByEnvironment(`${settings.provider.toUpperCase()}_CLIENT_ID`);
  return (
    <SettingRow name={name} icon={<Icon />} value={<OnOffBadge on />} note={note}>
      <SettingView name={name} title={t('dialogTitle', { provider: name })} description={note}>
        <div className="flex flex-col gap-5">
          <CallbackAddress settings={settings} />
          <DescriptionList>
            <DescriptionRow term={t('clientId')}>
              <span className="font-mono wrap-anywhere">{settings.clientId}</span>
            </DescriptionRow>
            {settings.directory && (
              <DescriptionRow term={t('directory.idLabel')}>
                <span className="font-mono wrap-anywhere">{settings.directory.id}</span>
              </DescriptionRow>
            )}
            {hasDirectories(settings.provider) && (
              <DescriptionRow term={t('directory.legend')}>
                {t(settings.directory?.only ? 'directory.directory' : 'directory.any', {
                  provider: name,
                })}
              </DescriptionRow>
            )}
          </DescriptionList>
        </div>
      </SettingView>
    </SettingRow>
  );
}

/**
 * The row. Saving tries the client ID and secret with the provider first.
 * Both buttons need a recent confirmation, which they ask for before
 * anything opens. Turning off a provider that proves MFA says that it stops
 * counting for everyone, and how many people lose the second step their
 * role requires; it can't be pressed by a staff Admin who would be
 * one of them, with the reason in the row.
 */
export default function ProviderRow({ settings }: ProviderProps) {
  const t = useTranslations('admin.settings.signInProviders');
  const tCommon = useTranslations('common.onOff');
  const reasonId = useId();
  if (settings.source === 'environment') {
    return <EnvironmentRow settings={settings} />;
  }
  const { clientId, secretUnreadable, keepsOwnMfa, losingMfa } = settings;
  const name = PROVIDER_LABELS[settings.provider];
  const Icon = PROVIDER_ICONS[settings.provider];
  return (
    <SettingRow
      name={name}
      icon={<Icon />}
      value={
        secretUnreadable ? (
          <Badge tone="warning">{t('needsSecret')}</Badge>
        ) : (
          <OnOffBadge on={clientId !== null} />
        )
      }
      note={
        clientId !== null && (
          <span className="flex flex-col gap-1">
            <span>{t('clientIdNote', { clientId })}</span>
            {secretUnreadable && <span>{t('secretUnreadable', { provider: name })}</span>}
            {keepsOwnMfa && <span id={reasonId}>{t('keepsOwnMfa', { provider: name })}</span>}
          </span>
        )
      }
    >
      <SettingDialog
        name={name}
        title={t('dialogTitle', { provider: name })}
        description={t('dialogDescription', { provider: name })}
        action={saveSignInProviderAction}
        saveLabel={clientId === null ? t('saveAndTurnOn') : t('save')}
        setUp={clientId === null}
        confirmFirst
      >
        <ProviderFields settings={settings} />
      </SettingDialog>
      {clientId !== null && (
        <RowAction
          action={turnOffSignInProviderAction}
          fields={{ provider: settings.provider }}
          label={t('turnOff.label')}
          ariaLabel={tCommon('turnOffNamed', { name })}
          variant="danger-subtle"
          disabled={keepsOwnMfa}
          focusableWhenDisabled
          describedBy={keepsOwnMfa ? reasonId : undefined}
          confirmFirst
          confirm={{
            title: t('turnOff.title', { provider: name }),
            description: t('turnOff.description', {
              provider: name,
              mfa: isMfaProvider(settings.provider) ? 'yes' : 'no',
              count: losingMfa,
            }),
            confirmLabel: t('turnOff.confirmLabel', { provider: name }),
          }}
        />
      )}
    </SettingRow>
  );
}
