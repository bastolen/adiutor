/**
 * @file Values `next.config.ts` puts into the server's code when it builds
 * (`compiler.defineServer`). They exist only in a Next.js build: Vitest and
 * the scripts tsx runs don't have them, so code checks their type before it
 * reads them (`typeof ADIUTOR_BUILD_COMMIT === 'string'`).
 */

/**
 * The commit hash a development build was made from (`ADIUTOR_COMMIT`,
 * decision 0067), or `''` for a release, which wasn't given one. Read it
 * through `src/server/build-info.ts`.
 */
declare const ADIUTOR_BUILD_COMMIT: string | undefined;
