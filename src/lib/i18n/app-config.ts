/**
 * @file Tells next-intl which languages, messages and time formats exist, so
 * TypeScript checks every locale, every message key and every format's name:
 * a key that isn't in the English (US) catalogues fails `pnpm typecheck`.
 * @see https://next-intl.dev/docs/workflows/typescript
 */
import type { timeFormats } from '../format';
import type { Locale } from './locales';
import type { Messages } from './messages';

declare module 'next-intl' {
  /** next-intl's types for this app. */
  interface AppConfig {
    /** One of `LOCALES`. */
    Locale: Locale;
    /** Every message, in the shape of the English (US) catalogues. */
    Messages: Messages;
    /** The named formats `format.dateTime` takes (`timeFormats`). */
    Formats: { dateTime: ReturnType<typeof timeFormats> };
  }
}
