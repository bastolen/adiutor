/**
 * @file How the time format cookie (`TIME_FORMAT_COOKIE`) is set: when
 * someone signs in and when they choose their time format. Server only: it
 * reads the app's address.
 */
import preferenceCookieOptions from './preference-cookie';

/**
 * The time format cookie's settings: a preference cookie's
 * (`preferenceCookieOptions`: every path, a year, `lax`, HTTPS when the app
 * uses it), readable in the browser (`httpOnly: false`) for the last-resort
 * error page. It holds nothing but a time format.
 *
 * @returns The cookie options, in the shape both Next.js and Better Auth take.
 */
export default function timeFormatCookieOptions() {
  return preferenceCookieOptions(false);
}
