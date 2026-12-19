/**
 * @file Which time format an email's times are written in: the recipient's
 * own choice, else the platform's default. The choice of whoever caused the
 * email doesn't count, like their language and zone. See "Which time format"
 * in docs/email.md.
 */
import loadDefaultTimeFormat from '@/lib/i18n/default-time-format';
import { type DefaultTimeFormat, isTimeFormat } from '@/lib/i18n/time-formats';

import type { ServiceContext } from './context';

/**
 * Works out the time format of an email to someone.
 *
 * @param ctx - Service context; its database holds the platform's default.
 * @param saved - The recipient's own choice (`user.time_format`), if any.
 * @returns Their choice, else the platform's default.
 */
export default async function recipientTimeFormat(
  ctx: Pick<ServiceContext, 'db'>,
  saved: string | null | undefined,
): Promise<DefaultTimeFormat> {
  return isTimeFormat(saved) ? saved : loadDefaultTimeFormat(ctx.db);
}
