/**
 * @file Which build of Adiutor runs (decision 0067), as data the server and
 * the browser share: a release by its version in `package.json`, a
 * development build (such as one of `main`) by the short commit hash it was
 * given as `ADIUTOR_COMMIT` (`next.config.ts`), never both. Reading them is
 * `src/server/build-info.ts`'s work; this file holds only the shape and the
 * rules for a commit hash, so `next.config.ts` and client components can use
 * them.
 */

/** A commit hash as a build may be given it: 7 to 40 hexadecimal characters. */
export const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;

/** How many characters of a commit hash are shown, as Git and GitHub shorten them. */
export const SHORT_COMMIT_LENGTH = 7;

/** A release, named by its version. */
export interface ReleaseBuild {
  /** The version in `package.json`, such as `0.6.0`. */
  version: string;
}

/** A development build, named by the commit it was built from. */
export interface DevelopmentBuild {
  /** The commit, shortened to {@link SHORT_COMMIT_LENGTH} characters, such as `d1af0a4`. */
  commit: string;
}

/**
 * Which build runs, as staff Admins see it: a release by its version, a
 * development build by its commit. Tell them apart with `'commit' in build`.
 */
export type BuildInfo = ReleaseBuild | DevelopmentBuild;

/**
 * The short form of a commit hash a build was given.
 *
 * @param value - The hash, as the build has it (`''` or nothing when unknown).
 * @returns Its first {@link SHORT_COMMIT_LENGTH} characters in lower case, or
 *   `null` when it isn't a commit hash.
 */
export function shortCommit(value: unknown): string | null {
  if (typeof value !== 'string' || !COMMIT_PATTERN.test(value)) {
    return null;
  }
  return value.slice(0, SHORT_COMMIT_LENGTH).toLowerCase();
}
