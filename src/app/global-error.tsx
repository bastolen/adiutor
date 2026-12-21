/**
 * @file The last-resort error page, for errors in the root layout itself.
 * It replaces the whole document, so it brings its own `<html>`, `<body>`,
 * `<title>`, the global styles and the shared messages, and shows the root
 * error page in them.
 *
 * The root layout's inline theme script isn't there (and the Content
 * Security Policy wouldn't let an inline script without the request's nonce
 * run), so the saved light or dark theme is applied in an effect instead.
 * Nor is the request's language: the page renders in English (US), as the
 * server can't tell, then switches after mount to the language cookie's, or
 * else the browser's, so hydration matches (docs/i18n.md).
 */
'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useSyncExternalStore } from 'react';

import { ADIUTOR_NAME } from '@/lib/branding';
import fontVariables from '@/lib/fonts';
import IntlClientProvider from '@/lib/i18n/intl-client-provider';
import {
  DEFAULT_LOCALE,
  isLocale,
  languageCookieValue,
  type Locale,
  localeForLanguages,
} from '@/lib/i18n/locales';
import { type DefaultTimeFormat, timeFormatCookieValue } from '@/lib/i18n/time-formats';
import { browserTimeZone, DEFAULT_TIME_ZONE } from '@/lib/i18n/time-zones';
import { noSubscription } from '@/lib/in-browser';
import { applyStoredTheme, THEME_STORAGE_KEY } from '@/lib/theme';
import enUsCommon from '@/messages/en-US/common.json';
import esEsCommon from '@/messages/es-ES/common.json';
import nlNlCommon from '@/messages/nl-NL/common.json';

import RootError, { type ErrorPageProps } from './error';

import './globals.css';

/**
 * The shared messages in every language, bundled with this page alone: it
 * can't ask the server for them.
 */
const COMMON_MESSAGES: Record<Locale, typeof enUsCommon> = {
  'en-US': enUsCommon,
  'nl-NL': nlNlCommon,
  'es-ES': esEsCommon,
};

/**
 * The browser's language: its choice in the language cookie, else the first
 * of the languages it's set to that we speak, as the server would choose.
 *
 * @returns The locale, or the default when neither gives one.
 */
function savedLocale(): Locale {
  const value = languageCookieValue(document.cookie);
  if (isLocale(value)) {
    return value;
  }
  return localeForLanguages(navigator.languages) ?? DEFAULT_LOCALE;
}

/**
 * The language on the server, which can't read the cookie here.
 */
function serverLocale(): Locale {
  return DEFAULT_LOCALE;
}

/**
 * The time zone on the server, which knows nobody's zone here.
 */
function serverTimeZone(): string {
  return DEFAULT_TIME_ZONE;
}

/**
 * The browser's own time zone: the root layout, which knows the account's,
 * is what failed.
 *
 * @returns The browser's zone, or the default one.
 */
function savedTimeZone(): string {
  return browserTimeZone() ?? DEFAULT_TIME_ZONE;
}

/**
 * The time format on the server, which knows nobody's choice here: the
 * language decides.
 */
function serverTimeFormat(): DefaultTimeFormat {
  return 'auto';
}

/**
 * The browser's time format: its person's choice in the time format cookie,
 * else the language decides, since the platform's default can't be read here.
 *
 * @returns How times are written.
 */
function savedTimeFormat(): DefaultTimeFormat {
  return timeFormatCookieValue(document.cookie) ?? 'auto';
}

/**
 * The document's title, inside the provider. It names Adiutor, not the
 * staff's name every other title ends with: this page replaces the root
 * layout, which reads that name, and can't reach the database itself (it
 * may well be what failed).
 *
 * @returns The `<title>` element.
 */
function ErrorTitle() {
  const t = useTranslations('common');
  return <title>{t('documentTitle', { page: t('error.title'), staff: ADIUTOR_NAME })}</title>;
}

/**
 * The document with the root error page in it.
 */
export default function GlobalError({ error, retry }: ErrorPageProps) {
  // English while hydrating (what the server rendered), then the cookie's language (which doesn't
  // change while this page is shown).
  const locale = useSyncExternalStore(noSubscription, savedLocale, serverLocale);
  // UTC while hydrating, then the browser's own zone.
  const timeZone = useSyncExternalStore(noSubscription, savedTimeZone, serverTimeZone);

  // The language's clock while hydrating, then the cookie's.
  const timeFormat = useSyncExternalStore(noSubscription, savedTimeFormat, serverTimeFormat);

  useEffect(() => {
    applyStoredTheme(THEME_STORAGE_KEY);
  }, []);

  return (
    <html lang={locale} className={fontVariables}>
      <body className="bg-background text-foreground antialiased">
        <IntlClientProvider
          locale={locale}
          messages={COMMON_MESSAGES[locale]}
          timeZone={timeZone}
          timeFormat={timeFormat}
        >
          <ErrorTitle />
          <RootError error={error} retry={retry} />
        </IntlClientProvider>
      </body>
    </html>
  );
}
