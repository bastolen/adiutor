/**
 * @file OAuth for registered apps (decision 0086): the apps staff Admins and
 * companies' Admins (decision 0106) register, who is connected to a company's, the consent page's checks and answers, the token and revocation
 * endpoints, the server's metadata, and people's connections. The module's
 * public API.
 */
export { type AppConnection, disconnectFromApp, listAppConnections } from './app-connections';
export {
  addApp,
  type AppChanges,
  type AppView,
  editApp,
  getApp,
  listApps,
  type NewApp,
  removeApp,
  renewAppSecret,
  showsCompanyApps,
} from './apps';
export {
  approveApp,
  type AuthorizeCheck,
  type AuthorizeParams,
  type AuthorizeRefusal,
  type AuthorizeRequest,
  checkAuthorizeRequest,
  denyApp,
} from './authorize';
export {
  type ConnectionEndReason,
  type ConnectionView,
  disconnect,
  endConnections,
  endUnexchangedConnections,
  listOwnConnections,
  listUserConnections,
} from './connections';
export { default as oauthServerMetadata } from './metadata';
export { default as answerRevokeRequest } from './revoke';
export { answerTokenRequest, type OAuthAnswer, oauthError } from './token';
