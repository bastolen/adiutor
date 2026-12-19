/**
 * @file The provider that gives client components their messages
 * (`useTranslations`). A client component of its own, because the error
 * handler can't be passed from the server. The root layout renders it with
 * the shared `common` messages, and `ClientMessages` with a page's own.
 */
'use client';

import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';

import { timeFormats } from '../format';
import type { Locale } from './locales';
import { onMessageError } from './message-errors';
import type { Messages } from './messages';
import type { DefaultTimeFormat } from './time-formats';

/** The formats of times, by time format: the same objects every time, so nothing renders again for them. */
const FORMATS = {
  auto: { dateTime: timeFormats('auto') },
  '12h': { dateTime: timeFormats('12h') },
  '24h': { dateTime: timeFormats('24h') },
} satisfies Record<DefaultTimeFormat, unknown>;

/** Props of {@link IntlClientProvider}. */
interface IntlClientProviderProps {
  /** The request's language. */
  locale: Locale;
  /** The namespaces the client components below use (`pickMessages`). */
  messages: Partial<Messages>;
  /** The request's time zone (`getTimeZone()`), for the times client components show. */
  timeZone: string;
  /** The request's time format (`requestTimeFormat()`), for the same times. */
  timeFormat: DefaultTimeFormat;
  /** The components that translate. */
  children: ReactNode;
}

/**
 * Provides a language, its messages, the time zone and how times are written
 * to the client components below. An inner provider replaces the messages of
 * an outer one, so each passes `common` along with its own namespaces.
 */
export default function IntlClientProvider({
  locale,
  messages,
  timeZone,
  timeFormat,
  children,
}: IntlClientProviderProps) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={timeZone}
      formats={FORMATS[timeFormat]}
      onError={onMessageError}
    >
      {children}
    </NextIntlClientProvider>
  );
}
