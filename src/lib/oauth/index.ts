/**
 * @file OAuth for registered apps (decision 0086), the parts free of server
 * code: the kinds of app, who one is for (decision 0106), lifetimes and
 * limits, the rules for redirect addresses and the scopes an app asks for. The module's public API.
 */
export {
  type AppAudience,
  isAppFor,
  OAUTH_AUDIENCES,
  type OAuthAudience,
  STAFF_APP_AUDIENCES,
  type StaffAppAudience,
} from './audience';
export {
  matchesAnyRedirectUri,
  redirectUriMatches,
  redirectUriProblem,
  type RedirectUriProblem,
} from './redirect-uris';
export { DEFAULT_OAUTH_SCOPES, parseScopeParam, scopeParam, scopesWithin } from './scopes';
export {
  CONNECTION_IDLE_DAYS,
  CONNECTION_LIFETIMES,
  type ConnectionLifetime,
  connectionEnd,
  DEFAULT_CONNECTION_LIFETIME,
  isConnectionLifetime,
  isOAuthAppKind,
  MAX_COMPANY_OAUTH_APPS,
  MAX_CONNECTIONS_PER_USER,
  MAX_OAUTH_APP_NAME_LENGTH,
  MAX_OAUTH_APPS,
  MAX_REDIRECT_URI_LENGTH,
  MAX_REDIRECT_URIS,
  OAUTH_ACCESS_TOKEN_SECONDS,
  OAUTH_APP_KINDS,
  OAUTH_CLIENT_SECRET_PREFIX,
  OAUTH_CODE_SECONDS,
  OAUTH_REFRESH_TOKEN_PREFIX,
  OAUTH_SECRET_START_LENGTH,
  type OAuthAppKind,
} from './values';
