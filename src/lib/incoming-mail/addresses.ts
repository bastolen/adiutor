/**
 * @file Reply addresses: the address each email about a request is given
 * while incoming mail is set up, the saved reply address with a token after
 * a plus (`support+<token>@adiutor.dev`). The token is 32 lowercase hex
 * characters (128 random bits), lowercase because some mail servers lower-case
 * an address on its way. Pure, so client components may import it.
 */

/**
 * How long a reply address works after its email: 30 days. It ends sooner
 * when its person signs out everywhere or changes how they sign in
 * (`forgetSecondStepSkips`), or incoming mail is turned off.
 */
export const REPLY_ADDRESS_DAYS = 30;

/**
 * How long a reply address is kept after it stops working: 30 days, so a
 * late reply to it is still answered with why it wasn't added.
 */
export const EXPIRED_REPLY_ADDRESS_DAYS = 30;

/** A reply address's token: 32 lowercase hex characters. */
export const REPLY_TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/**
 * The reply address for one email: the saved reply address with the token
 * after a plus in its local part.
 *
 * @param replyAddress - The saved reply address, e.g. `support@adiutor.dev`.
 * @param token - The token ({@link REPLY_TOKEN_PATTERN}).
 * @returns E.g. `support+0123…cdef@adiutor.dev`.
 */
export function replyAddressFor(replyAddress: string, token: string): string {
  const at = replyAddress.lastIndexOf('@');
  return `${replyAddress.slice(0, at)}+${token}${replyAddress.slice(at)}`;
}
