/**
 * @file The shape of every answer of the API (decision 0081), as zod schemas:
 * the routes' tests check their answers against them, and the OpenAPI
 * description is built from them, so the two can't drift apart.
 */
import { z } from 'zod';

import { API_SCOPES } from '@/lib/api-tokens';
import { COMPANY_ROLES, PLATFORM_ROLES } from '@/lib/authz/roles';
import { REQUEST_PRIORITIES } from '@/lib/requests';

/** A moment, as an ISO 8601 string in UTC. */
export const momentJson = z.iso.datetime().meta({ description: 'A moment in UTC (ISO 8601).' });

/** The caller: the token's owner and the token. */
export const meSchema = z
  .object({
    data: z.object({
      user: z.object({
        id: z.uuid(),
        name: z.string(),
        staffRole: z.enum(PLATFORM_ROLES).nullable().meta({
          description: 'Their role on the staff, or null for someone at a company.',
        }),
        companies: z.array(
          z.object({ id: z.uuid(), name: z.string(), role: z.enum(COMPANY_ROLES) }),
        ),
      }),
      token: z.object({ scopes: z.array(z.enum(API_SCOPES)), expiresAt: momentJson }),
    }),
  })
  .meta({ id: 'Me' });

/** A request type. */
export const requestTypeJson = z
  .object({
    key: z.string().meta({ description: 'What a request holds; never changes.' }),
    name: z.string(),
    description: z.string(),
    archived: z.boolean(),
    startingPriority: z
      .enum(REQUEST_PRIORITIES)
      .optional()
      .meta({ description: 'Only for the staff.' }),
  })
  .meta({ id: 'RequestType' });

/** Every request type, archived ones too, in order. */
export const requestTypesSchema = z.object({ data: z.array(requestTypeJson) });
