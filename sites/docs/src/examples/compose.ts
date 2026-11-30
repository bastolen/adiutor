/**
 * @file The Compose file the guide gives for running Adiutor with Docker (Self-hosting › Docker,
 * and the quick start, which uses the same file on a computer of your own).
 *
 * It lives here, not in the pages, because Prettier formats an MDX page's `export` only up to its
 * first blank line and would flatten the YAML after it. It names this release's image
 * (`DOCKER_IMAGE`), so a guide built from a release's tag shows that release.
 */
import { DOCKER_IMAGE } from '@adiutor-sites/shared/version';

/**
 * `compose.yaml`: PostgreSQL 18, the app on the loopback address and a service that runs the
 * background jobs' tick every 5 minutes, with the attached files in a volume both share. The
 * database password comes from `.env` through Compose's `${POSTGRES_PASSWORD}`.
 */
export const COMPOSE_FILE = `services:
  db:
    image: postgres:18-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: adiutor
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_DB: adiutor
    # No published port: only the other services reach the database, over Compose's own network.
    volumes:
      - database:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U adiutor -d adiutor']
      interval: 5s
      timeout: 5s
      retries: 10

  app:
    image: ${DOCKER_IMAGE}
    restart: unless-stopped
    env_file: .env
    environment: &settings
      DATABASE_URL: postgresql://adiutor:\${POSTGRES_PASSWORD}@db:5432/adiutor
      # Keeps attached files in the volume below. Leave both lines out to choose a storage in Settings.
      ATTACHMENTS_STORAGE: local
      ATTACHMENTS_DIR: /data/attachments
    ports:
      # Only on the loopback address: for a reverse proxy on the same computer, never the network.
      - '127.0.0.1:3000:3000'
    volumes:
      - attachments:/data/attachments
    depends_on:
      db:
        condition: service_healthy

  jobs:
    image: ${DOCKER_IMAGE}
    restart: unless-stopped
    env_file: .env
    environment: *settings
    volumes:
      - attachments:/data/attachments
    # The background jobs' tick: a run, then 5 minutes' pause.
    command: ['sh', '-c', 'while true; do pnpm jobs:run; sleep 300; done']
    # The image's health check asks the web server, which this container doesn't run.
    healthcheck:
      disable: true
    depends_on:
      db:
        condition: service_healthy

volumes:
  database:
  attachments:
`;
