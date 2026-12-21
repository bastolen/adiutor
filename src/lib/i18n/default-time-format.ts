/**
 * @file The platform's default time format (the `staff.default_time_format`
 * setting, changeable on Settings), for signed-out pages, for everyone who
 * hasn't chosen one, and for emails to them. Takes the database as an
 * argument, like the services. See docs/i18n.md, "Time format".
 */
import type { DatabaseOrTransaction } from '@/db';
import { readSettings } from '@/server/settings';

import type { DefaultTimeFormat } from './time-formats';

/**
 * Loads the default time format.
 *
 * @param db - Database client or transaction.
 * @returns The format; 24-hour until a staff Admin chooses another.
 */
export default async function loadDefaultTimeFormat(
  db: DatabaseOrTransaction,
): Promise<DefaultTimeFormat> {
  const settings = await readSettings(db, ['staff.default_time_format']);
  return settings['staff.default_time_format'];
}
