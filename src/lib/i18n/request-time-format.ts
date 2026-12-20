/**
 * @file The current request's time format, for next-intl's request config
 * and the client providers (`next/headers`): the time format cookie, which
 * mirrors the signed-in account's own choice, else the platform's default.
 * Code outside a Next.js request (emails, jobs) takes the format as an
 * argument instead (`recipientTimeFormat`).
 */
import { cookies } from 'next/headers';
import { cache } from 'react';

import { db } from '@/db';

import loadDefaultTimeFormat from './default-time-format';
import { type DefaultTimeFormat, isTimeFormat, TIME_FORMAT_COOKIE } from './time-formats';

/**
 * The platform's default time format, read at most once per request. The
 * error pages render inside the root layout too, and the database may be
 * what's failing: then the page's language decides.
 */
const defaultTimeFormat = cache(() =>
  loadDefaultTimeFormat(db).catch((): DefaultTimeFormat => 'auto'),
);

/**
 * Works out the current request's time format: the cookie's, else the
 * platform's default, which is only read from the database when there's no
 * cookie.
 *
 * @returns How to write times.
 */
export default async function requestTimeFormat(): Promise<DefaultTimeFormat> {
  const chosen = (await cookies()).get(TIME_FORMAT_COOKIE)?.value;
  return isTimeFormat(chosen) ? chosen : defaultTimeFormat();
}
