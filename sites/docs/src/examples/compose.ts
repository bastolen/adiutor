/**
 * @file The Compose file the guide gives for running Adiutor with Docker (Self-hosting › Docker,
 * and the quick start, which uses the same file on a computer of your own).
 *
 * The file itself lives in the one-line install, `install.sh` at the repository's root, which
 * writes it into an empty folder (decision 0062): read from there, between its `COMPOSE` markers,
 * so the guide shows exactly what the script writes. The guide shows it as written for PostgreSQL
 * in Docker: the lines marked `#@own-db` (for your own PostgreSQL) go, and the `#@db` markers.
 * It fills in this release's image (`DOCKER_IMAGE`) and the app's usual port, as the script does
 * for an address behind a reverse proxy. The build fails when the markers or the placeholders are
 * gone, or when the script would install another release than the guide describes.
 */
import { DOCKER_IMAGE, VERSION } from '@adiutor-sites/shared/version';

// eslint-disable-next-line import-x/no-relative-packages -- the script is the app's, at the repository's root
import installScript from '../../../../install.sh?raw';

/** The Compose file in the script: the lines of its `<<'COMPOSE'` heredoc. */
const template = /<<'COMPOSE'\n([\s\S]*?\n)COMPOSE\n/.exec(installScript)?.[1];
if (template === undefined) {
  throw new Error("install.sh has no <<'COMPOSE' … COMPOSE heredoc for the guide to show.");
}
const missing = ['@IMAGE@', '@PORT@', '#@db', '#@own-db'].filter(
  (mark) => !template.includes(mark),
);
if (missing.length > 0) {
  throw new Error(`The Compose file in install.sh lost ${missing.join(', ')}.`);
}
if (!installScript.includes(`\nADIUTOR_VERSION=${VERSION} `)) {
  throw new Error(`install.sh doesn't install ${VERSION}, the release the guide describes.`);
}

/**
 * `compose.yaml`: PostgreSQL 18, the app on the loopback address and a service that runs the
 * background jobs' tick every 5 minutes, with the attached files in a volume both share. The
 * database password comes from `.env` through Compose's `${POSTGRES_PASSWORD}`.
 */
export const COMPOSE_FILE = template
  .split('\n')
  .filter((line) => !line.endsWith('#@own-db'))
  .map((line) => line.replace(/ *#@db$/, ''))
  .join('\n')
  .replaceAll('@IMAGE@', DOCKER_IMAGE)
  .replaceAll('@PORT@', '3000');
