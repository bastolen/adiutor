/**
 * @file The refusals of the API by code (decision 0081), and the one a
 * route throws for the API's own reasons. Kept apart from the handler so
 * code that only reads a body loads no server context.
 */
import type { ErrorMessageKey, ServiceErrorCode } from '@/server/errors';

/** A refusal's `code`: the services' codes and the API's own. */
export type ProblemCode =
  | Exclude<ServiceErrorCode, 'signed_in_as' | 'confirmation_required'>
  | 'unauthorized'
  | 'insufficient_scope'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'idempotency_key_reused';

/**
 * A refusal a route throws for the API's own reasons (a body that isn't
 * JSON, or is too large), answered as its problem details.
 */
export class ApiProblem extends Error {
  /**
   * Makes the refusal.
   *
   * @param code - What went wrong.
   * @param key - Its message, in the `errors` catalogue.
   * @param values - The message's arguments.
   */
  constructor(
    readonly code: ProblemCode,
    readonly key: ErrorMessageKey,
    readonly values: Record<string, number> = {},
  ) {
    super(key);
    this.name = 'ApiProblem';
  }
}
