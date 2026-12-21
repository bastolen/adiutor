/**
 * @file The General tab of Settings, served at `/admin/settings`: how people
 * see the staff and what they read in. The Basics card has the name the
 * staff shows users, Adiutor's languages, its default time zone and time
 * format, light and dark mode, and whether the staff run projects (decision 0088); the Email
 * card (`email/`) the mail server and the mailbox replies come in, high on
 * the first tab since nobody gets a sign-in link without a mail server; the
 * next card (`sign-in/`) signing in with GitHub and Google (decision 0096); the
 * Branding card (`appearance/`) the logo, the browser tab icon and the brand
 * colours. Each is a row with its value now and a dialog that changes it.
 * Platform Admins only (`staff:manage`). The heading and tabs come from the
 * Settings layout; decision 0083 says which settings go on this tab and how
 * they're shown.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import LanguageFlag from '@/components/language/language-flag';
import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextField from '@/components/ui/text-field';
import ClientMessages from '@/lib/i18n/client-messages';
import { LOCALE_NAMES, LOCALES } from '@/lib/i18n/locales';
import { timeZoneOptions } from '@/lib/i18n/time-zones';
import { NAME_MAX_LENGTH } from '@/lib/input-rules';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getForcedTheme } from '@/server/branding';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getStaffSettings } from '@/server/people/staff';
import { getProjectsEnabled } from '@/server/projects';

import renameStaffAction, { setProjectsEnabledAction } from './actions';
import BrandingCard from './appearance/branding-card';
import ThemeDialog from './appearance/theme-dialog';
import DefaultTimeFormatDialog from './default-time-format-dialog';
import DefaultTimeZoneDialog from './default-time-zone-dialog';
import EmailSettingsCard from './email/email-card';
import LanguagesDialog from './languages-dialog';
import SignInProvidersCard from './sign-in/sign-in-providers-card';

/**
 * Page metadata: "Settings · Adiutor" for those who may see the page
 * (`staff:manage`), and the 404 page's title for everyone else, who get the 404 page.
 */
// i18n-check t('admin.settings.title')
export const generateMetadata = globalPermissionMetadata('staff:manage', 'admin.settings.title');

/**
 * Loads and shows the general settings. Its text comes from
 * `admin.settings.general` and `admin.settings.appearance.theme`, which the
 * dialogs also get through `ClientMessages`.
 */
async function GeneralSettings() {
  const t = await getTranslations('admin.settings.general');
  const tTheme = await getTranslations('admin.settings.appearance.theme');
  const actor = await requireGlobalPermission('staff:manage');
  const [settings, forced, projectsOn] = await Promise.all([
    getStaffSettings(appContext, actor),
    getForcedTheme(appContext, actor),
    getProjectsEnabled(appContext, actor),
  ]);
  const zones = timeZoneOptions(new Date(), settings.defaultTimeZone);
  const zone = zones.find(({ value }) => value === settings.defaultTimeZone);
  return (
    <ClientMessages namespaces={['admin.settings.general', 'admin.settings.appearance.theme']}>
      <Card
        id="general-basics"
        title={t('basics.title')}
        description={t('basics.description', { staff: settings.name })}
        flush
      >
        <SettingList>
          <SettingRow name={t('name.title')} value={settings.name}>
            <SettingDialog
              name={t('name.title')}
              description={t('name.description')}
              action={renameStaffAction}
              saveLabel={t('name.save')}
            >
              <TextField
                label={t('name.label')}
                name="name"
                maxLength={NAME_MAX_LENGTH}
                defaultValue={settings.name}
                autoComplete="organization"
                description={t('name.example')}
                required
              />
            </SettingDialog>
          </SettingRow>
          <SettingRow
            name={t('languages.title')}
            value={
              <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {LOCALES.filter((locale) => settings.offeredLocales.includes(locale)).map(
                  (locale) => (
                    <span key={locale} className="inline-flex items-center gap-2">
                      <LanguageFlag locale={locale} />
                      <span lang={locale}>{LOCALE_NAMES[locale]}</span>
                      {locale === settings.defaultLocale && (
                        <Badge>{t('languages.isDefault')}</Badge>
                      )}
                    </span>
                  ),
                )}
              </span>
            }
          >
            <LanguagesDialog
              defaultLocale={settings.defaultLocale}
              offered={settings.offeredLocales}
            />
          </SettingRow>
          <SettingRow name={t('timeZone.title')} value={zone?.label ?? settings.defaultTimeZone}>
            <DefaultTimeZoneDialog defaultTimeZone={settings.defaultTimeZone} options={zones} />
          </SettingRow>
          <SettingRow
            name={t('timeFormat.title')}
            value={t(`timeFormat.${settings.defaultTimeFormat}.label`)}
          >
            <DefaultTimeFormatDialog saved={settings.defaultTimeFormat} />
          </SettingRow>
          <SettingRow
            name={tTheme('title')}
            value={forced ? tTheme(`${forced}.label`) : tTheme('eachChooses')}
          >
            <ThemeDialog saved={forced} />
          </SettingRow>
          <SettingRow
            name={t('projects.title')}
            value={<OnOffBadge on={projectsOn} />}
            note={t('projects.description')}
          >
            <SettingSwitch
              name={t('projects.title')}
              on={projectsOn}
              action={setProjectsEnabledAction}
              turnOff={{
                title: t('projects.turnOffTitle'),
                description: t('projects.turnOffDescription'),
              }}
            />
          </SettingRow>
        </SettingList>
      </Card>{' '}
      <EmailSettingsCard />
      <SignInProvidersCard />
      <BrandingCard actor={actor} forced={forced} staff={settings.name} />
    </ClientMessages>
  );
}

/**
 * The General tab of Settings.
 */
export default function GeneralSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <GeneralSettings />
    </Suspense>
  );
}
