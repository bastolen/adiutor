/**
 * @file The rules for an app's redirect addresses (decision 0086), where
 * Adiutor sends a person back with the authorization code: which addresses
 * an app may register, and whether the address an app asks for matches one
 * it registered. Pure, so the Add app dialog and the services share them.
 *
 * An address is `https`, or `http` on a loopback address (`127.0.0.1` or
 * `[::1]`, RFC 8252 §7.3), whose port may differ when it's asked for, since
 * a native app listens on whichever port is free. A public app may also use
 * a private-use scheme with a dot, its reverse domain name
 * (`dev.adiutor.sync:/callback`, RFC 8252 §7.1). Never a fragment or a name
 * and password. Otherwise an address matches only exactly as registered.
 */
import { MAX_REDIRECT_URI_LENGTH, type OAuthAppKind } from './values';

/** Why an address can't be registered. */
export type RedirectUriProblem =
  /** It isn't an absolute address, or it's too long. */
  | 'invalid'
  /** It has a `#` fragment. */
  | 'fragment'
  /** It has a name or a password before its host. */
  | 'credentials'
  /** It's `http` on a host that isn't a loopback address. */
  | 'insecure'
  /** Its scheme isn't one the app may use. */
  | 'scheme';

/** The loopback hosts `http` may use, as `URL` writes them. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]']);

/** A private-use scheme: a reverse domain name, so it holds a dot. */
const PRIVATE_SCHEME = /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+:$/;

/** A loopback address's start: its host, and its port as written (if any). */
const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|\[::1\])(:\d+)?/;

/**
 * Parses an address, if it is one.
 *
 * @param value - The address.
 * @returns It, parsed, or `null`.
 */
function parse(value: string): URL | null {
  if (value.length === 0 || value.length > MAX_REDIRECT_URI_LENGTH || /\s/.test(value)) {
    return null;
  }
  return URL.canParse(value) ? new URL(value) : null;
}

/**
 * Whether an address is `http` on a loopback address.
 *
 * @param url - The address, parsed.
 * @returns Whether it is.
 */
function isLoopback(url: URL): boolean {
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

/**
 * Says what's wrong with an address an app would register, if anything.
 *
 * @param value - The address, as typed (trimmed).
 * @param kind - The app's kind: only a public app may use a private-use scheme.
 * @returns The problem, or `null` when it may be registered.
 */
export function redirectUriProblem(value: string, kind: OAuthAppKind): RedirectUriProblem | null {
  const url = parse(value);
  if (!url) {
    return 'invalid';
  }
  if (value.includes('#')) {
    return 'fragment';
  }
  if (url.username !== '' || url.password !== '') {
    return 'credentials';
  }
  if (url.protocol === 'https:') {
    return url.hostname === '' ? 'invalid' : null;
  }
  if (url.protocol === 'http:') {
    return isLoopback(url) ? null : 'insecure';
  }
  return kind === 'public' && PRIVATE_SCHEME.test(url.protocol) ? null : 'scheme';
}

/**
 * Whether the address an app asks for matches one it registered: exactly,
 * or, for a loopback address, in all but the port.
 *
 * @param registered - The registered address.
 * @param asked - The address the app asked for.
 * @returns Whether it matches.
 */
export function redirectUriMatches(registered: string, asked: string): boolean {
  if (registered === asked) {
    return true;
  }
  const want = parse(registered);
  const got = parse(asked);
  if (!want || !got || !isLoopback(want) || !isLoopback(got) || asked.includes('#')) {
    return false;
  }
  if (got.username !== '' || got.password !== '') {
    return false;
  }
  return (
    want.hostname === got.hostname &&
    want.pathname === got.pathname &&
    want.search === got.search &&
    // The port may differ, but nothing else: the asked address, with the registered port as
    // written, must be the registered one as written (so `URL`'s cleaning up, which drops a
    // default port, can't make two addresses match, or keep two from matching).
    asked.replace(LOOPBACK_ORIGIN, `http://$1${LOOPBACK_ORIGIN.exec(registered)?.[2] ?? ''}`) ===
      registered
  );
}

/**
 * Finds the registered address an asked one matches.
 *
 * @param registered - The app's addresses.
 * @param asked - The address asked for.
 * @returns Whether any matches.
 */
export function matchesAnyRedirectUri(registered: readonly string[], asked: string): boolean {
  return registered.some((uri) => redirectUriMatches(uri, asked));
}
