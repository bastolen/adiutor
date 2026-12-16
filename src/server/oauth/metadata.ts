/**
 * @file The authorization server's metadata (RFC 8414), served at
 * `/.well-known/oauth-authorization-server` while the API is on: where an
 * app sends people and calls, and what Adiutor's OAuth supports (decision
 * 0086), so an OAuth library can set itself up from Adiutor's address alone.
 */
import { API_SCOPES } from '@/lib/api-tokens';

/**
 * The metadata document.
 *
 * @param baseUrl - Adiutor's public address, the issuer (no trailing slash).
 * @returns The document.
 */
export default function oauthServerMetadata(baseUrl: string): Record<string, unknown> {
  return {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/api/oauth/token`,
    revocation_endpoint: `${baseUrl}/api/oauth/revoke`,
    scopes_supported: [...API_SCOPES],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
    revocation_endpoint_auth_methods_supported: [
      'client_secret_basic',
      'client_secret_post',
      'none',
    ],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${baseUrl}/api/v1/openapi.json`,
  };
}
