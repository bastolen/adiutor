/**
 * @file Saving the staff's settings for a test.
 */
import type { Database } from '@/db';
import { type Locale, LOCALES } from '@/lib/i18n/locales';
import { addSetting, type SettingChange, writeSettings } from '@/server/settings';

/**
 * Saves the staff's settings and marks Adiutor as set up, as setup does.
 *
 * @param db - Test database.
 * @param name - The name shown to users; defaults to "Adiutor Tests".
 * @param defaultLocale - Adiutor's default language; defaults to English (US).
 * @param offeredLocales - The languages it offers; every language by default.
 */
export async function createStaffSettings(
  db: Database,
  name = 'Adiutor Tests',
  defaultLocale: Locale = 'en-US',
  offeredLocales: Locale[] = [...LOCALES],
): Promise<void> {
  await db.transaction(async (tx) => {
    await addSetting(tx, 'setup.completed_at', new Date());
    await writeSettings(tx, {
      'staff.name': name,
      'staff.default_locale': defaultLocale,
      'staff.offered_locales': offeredLocales,
    });
  });
}

/**
 * Saves settings directly (through `writeSettings`, so they're checked as
 * the services check them), e.g. Adiutor's default language for a test.
 *
 * @param db - Test database.
 * @param change - The values to write, by key.
 */
export async function saveSettings(db: Database, change: SettingChange): Promise<void> {
  await db.transaction((tx) => writeSettings(tx, change));
}

/** The reply address {@link setUpIncomingMail} saves. */
export const TEST_REPLY_ADDRESS = 'support@adiutor.test';

/**
 * Sets incoming mail up as a staff Admin would in Settings, so emails about
 * requests get reply addresses. Its password isn't encrypted: nothing that
 * reads the reply address opens it.
 *
 * @param db - Test database.
 * @param replyAddress - The reply address; {@link TEST_REPLY_ADDRESS} by default.
 */
export async function setUpIncomingMail(
  db: Database,
  replyAddress = TEST_REPLY_ADDRESS,
): Promise<void> {
  await saveSettings(db, {
    'email.imap': {
      host: 'imap.adiutor.test',
      port: 993,
      security: 'tls',
      username: 'replies@adiutor.test',
      password: 'not-encrypted',
      replyAddress,
    },
  });
}
