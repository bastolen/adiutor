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

/** The release's major and minor version, e.g. `0.5`, for short labels. */
export const SHORT_VERSION = VERSION.split('.').slice(0, 2).join('.');
