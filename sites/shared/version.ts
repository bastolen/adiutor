/**
 * @file Adiutor's version, read from the app's `package.json` when a site is built.
 *
 * The sites are built from a release's tag (sites/README.md), so this is the release they
 * describe: the guide names it and pins its Docker examples to it.
 */
// eslint-disable-next-line import-x/no-relative-packages -- the version is the app's, in its package.json
import appPackage from '../../package.json' with { type: 'json' };

/** The release, e.g. `0.5.0`. */
export const VERSION: string = appPackage.version;

/** The pnpm version the release names (`packageManager`), e.g. `12.22.0`, for installing it. */
export const PNPM_VERSION: string = appPackage.packageManager.split('@').at(-1) ?? '';

/** The release's major and minor version, e.g. `0.5`, for short labels. */
export const SHORT_VERSION = VERSION.split('.').slice(0, 2).join('.');

/**
 * The release's Docker image on Docker Hub, e.g. `bastolen/adiutor:0.5.0`, which the guide's
 * commands and Compose files name: always this release's tag, never `latest`, and never GitHub's
 * registry, which carries the same image under a longer address.
 */
export const DOCKER_IMAGE = `bastolen/adiutor:${VERSION}`;
