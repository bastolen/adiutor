/**
 * @file Which build of Adiutor runs (decision 0067), and who may see it. A
 * development build was given its commit as `ADIUTOR_COMMIT` (`next.config.ts`
 * compiles it in) and is named by that commit; a release wasn't, and is
 * named by the version in `package.json`. Never both. Staff Admins see it at
 * the bottom of the sidebar (`PoweredBy`) and at `/api/health`, which shows
 * it to everyone only when the operator sets `HEALTH_SHOWS_VERSION=true`.
 */
import 'server-only';

import { mustFinishSignIn } from '@/lib/authz/mfa';
import { getGlobalPermissions } from '@/lib/authz/permissions';
import { type BuildInfo, shortCommit } from '@/lib/build-info';

import packageJson from '../../package.json';
import type { Actor } from './actor';

/**
 * Which build of Adiutor this is.
 *
 * @returns The short commit for a development build, the version for a release.
 */
export function buildInfo(): BuildInfo {
  // Only a Next.js build has the value (`src/build-globals.d.ts`).
  const commit = shortCommit(
    typeof ADIUTOR_BUILD_COMMIT === 'string' ? ADIUTOR_BUILD_COMMIT : null,
  );
  return commit === null ? { version: packageJson.version } : { commit };
}

/**
 * Whether someone may see which build runs: a staff Admin (`staff:manage`)
 * whose session counts, as for any page (`mustFinishSignIn`: no
 * confirmation or MFA setup outstanding). Signed in as a user, it's the user
 * who counts.
 *
 * @param actor - The signed-in user.
 * @returns Whether they may see it.
 */
export function maySeeBuildInfo(actor: Actor): boolean {
  return getGlobalPermissions(actor).has('staff:manage') && !mustFinishSignIn(actor);
}

/**
 * Which build runs, for someone who may see it.
 *
 * @param actor - The signed-in user, or `null` when signed out.
 * @returns The version or commit, or `null` for anyone who may not see them.
 */
export function buildInfoFor(actor: Actor | null): BuildInfo | null {
  return actor !== null && maySeeBuildInfo(actor) ? buildInfo() : null;
}
