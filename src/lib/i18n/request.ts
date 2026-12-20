/**
 * @file next-intl's configuration for each request (loaded through the
 * plugin in `next.config.ts`): the request's language, its messages, the
 * time zone dates are shown in (`requestTimeZone`) and the formats of times
 * (`timeFormats`, in the request's time format, `requestTimeFormat`).
 *
 * Reading the language reads the request's cookies. That costs nothing
 * extra: every page already renders per request for the Content Security
 * Policy's nonce (docs/decisions/0006). Text in a route's static shell
 * (outside its `<Suspense>`) still comes from client components that read
 * the root provider, so Partial Prefetching can prefetch the shell
 * (docs/i18n.md, "Server and client components").
 * @see https://next-intl.dev/docs/usage/configuration
 */
import { getRequestConfig } from 'next-intl/server';

import { timeFormats } from '../format';
import { isLocale } from './locales';
import { onMessageError } from './message-errors';
import { messagesFor } from './messages';
import requestLocale from './request-locale';
import requestTimeFormat from './request-time-format';
import requestTimeZone from './request-time-zone';

export default getRequestConfig(async ({ locale: asked }) => {
  // `getTranslations({ locale })` asks for a language explicitly; otherwise the request's.
  const [locale, timeZone, timeFormat] = await Promise.all([
    isLocale(asked) ? asked : requestLocale(),
    requestTimeZone(),
    requestTimeFormat(),
  ]);
  return {
    locale,
    messages: messagesFor(locale),
    timeZone,
    formats: { dateTime: timeFormats(timeFormat) },
    onError: onMessageError,
  };
});
