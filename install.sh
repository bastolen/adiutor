#!/bin/sh
# @file Sets up Adiutor with Docker Compose in an empty folder. It writes compose.yaml, which runs
# this release's image with the background jobs and either PostgreSQL 18 in Docker or your own
# PostgreSQL, and .env, with secrets made on this computer. It never replaces a file or another
# Adiutor's data, and starts nothing: it ends with the two commands that create the tables and
# start Adiutor.
#
# In an empty folder:
#
#   curl -fsSL https://raw.githubusercontent.com/bastolen/adiutor/production/install.sh | sh
#
# It asks for Adiutor's address (Enter keeps http://localhost:3000) and which PostgreSQL to use
# (Enter keeps one in Docker). To answer ahead, set ADIUTOR_URL and, for your own PostgreSQL,
# ADIUTOR_DATABASE_URL: `curl -fsSL … | ADIUTOR_URL=https://adiutor.dev sh`. Runs in any POSIX
# shell (Linux, macOS, WSL). The guide explains both files:
# https://docs.adiutor.dev/self-hosting/quick-start/ and https://docs.adiutor.dev/self-hosting/docker/
#
# For developers: the `production` branch, which follows releases, serves this file, and Release
# Please sets its ADIUTOR_VERSION (release-please-config.json). The Compose file below is also the
# guide's: sites/docs/src/examples/compose.ts reads it from between the COMPOSE markers. Lines only
# for PostgreSQL in Docker end in `#@db`, and lines only for your own PostgreSQL in `#@own-db`.
# Why a script from the production branch:
# docs/decisions/0062-a-one-line-install-from-the-latest-release.md.
#
# Everything happens in `main`, called on the last line, so a download cut short runs nothing.

set -eu

# ASCII letters for a-z, and the same behaviour in every shell, whatever the language settings.
LC_ALL=C
export LC_ALL

# The release this script installs: Release Please keeps it at the release's version.
ADIUTOR_VERSION=0.7.0 # x-release-please-version

# The image compose.yaml runs.
IMAGE="bastolen/adiutor:$ADIUTOR_VERSION"

# The address when none is given: Adiutor on this computer, to try it.
DEFAULT_URL=http://localhost:3000

# The example a question or an error shows for your own PostgreSQL's address.
DATABASE_EXAMPLE=postgresql://adiutor:password@db.adiutor.dev:5432/adiutor

# Prints what went wrong to standard error and stops.
fail() {
  printf 'install.sh: %s\n' "$1" >&2
  exit 1
}

# Stops unless the tools the script and the next steps use are here, and Docker answers.
check_tools() {
  command -v docker >/dev/null 2>&1 ||
    fail "Docker isn't installed. See https://docs.docker.com/engine/install/"
  docker compose version >/dev/null 2>&1 ||
    fail "Docker Compose isn't installed. See https://docs.docker.com/compose/install/"
  for tool in od head base64 mktemp; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool isn't installed."
  done
  docker info >/dev/null 2>&1 ||
    fail "Docker isn't running, or you may not use it. Start it, or ask for access, then run this again."
}

# Stops unless this release's image is here or on Docker Hub: for a few minutes after a release
# comes out, the production branch already has its script while the image is still being pushed.
check_image() {
  docker image inspect "$IMAGE" >/dev/null 2>&1 ||
    docker manifest inspect "$IMAGE" >/dev/null 2>&1 ||
    fail "Docker can't find $IMAGE on Docker Hub. If that release just came out, it's still being published: try again in a few minutes. Otherwise, check that Docker can reach Docker Hub."
}

# Stops when the folder already holds either file, or when Docker already has the Compose project
# this folder would be. A new .env would lose what the old one keeps (its password still opens the
# database, its secret still decrypts the saved secrets), and Compose names the project, and so the
# containers and volumes, after the folder: another folder with the same name would share them.
check_folder() {
  # In a folder anyone may write to (such as /tmp), someone else could put a file, or a link to a
  # folder of theirs, where the script is about to write.
  if [ -n "$(find . -prune -perm -0002)" ]; then
    fail "anyone may write to this folder. Run the script in a folder of your own, such as one in your home folder."
  fi
  for file in compose.yaml .env; do
    if [ -e "$file" ] || [ -L "$file" ]; then
      fail "this folder already has $file. Run the script in an empty folder."
    fi
  done
  # The project name as Compose makes it: lowercase, only a-z, 0-9, _ and -, no - or _ first.
  # COMPOSE_PROJECT_NAME, when it's set, goes into .env too, so later commands use the name checked.
  project=${COMPOSE_PROJECT_NAME:-$(basename "$PWD")}
  project=$(printf '%s' "$project" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-' | sed 's/^[-_]*//')
  [ -n "$project" ] ||
    fail "Compose can't name a project after this folder. Use a folder whose name has letters or digits."
  taken=
  for volume in database attachments; do
    if docker volume inspect "${project}_$volume" >/dev/null 2>&1; then
      taken=yes
    fi
  done
  if [ -n "$(docker ps -aq --filter "label=com.docker.compose.project=$project")" ]; then
    taken=yes
  fi
  if [ -n "$taken" ]; then
    fail "Docker already has a Compose project called $project, with its own containers or volumes. A second folder with that name would share them, and so its database: run the script in a folder with another name."
  fi
}

# Whether a question can be asked on the terminal, which `curl … | sh` leaves free, since the
# script comes in on standard input.
can_ask() {
  (: </dev/tty) 2>/dev/null
}

# Sets `url`: ADIUTOR_URL when it's set, else the answer to a question, else the default.
read_url() {
  if [ -n "${ADIUTOR_URL:-}" ]; then
    url=$ADIUTOR_URL
  elif can_ask; then
    printf "Adiutor's address [%s]: " "$DEFAULT_URL" >/dev/tty
    read -r url </dev/tty || url=
    url=${url:-$DEFAULT_URL}
  else
    url=$DEFAULT_URL
    printf 'No terminal to ask on, so the address is %s (set ADIUTOR_URL for another).\n' "$url"
  fi
}

# Stops unless `host` is a name a browser opens: labels of letters, digits and hyphens, none empty
# or starting or ending with a hyphen, or an IPv6 address in brackets.
check_host() {
  case $host in
    \[*\])
      inside=${host#\[}
      inside=${inside%\]}
      case $inside in
        *[!0-9a-f:]* | *:::*) fail "the address needs a host name, such as https://adiutor.dev" ;;
        *:*[0-9a-f]* | *[0-9a-f]*:*) ;;
        *) fail "the address needs a host name, such as https://adiutor.dev" ;;
      esac
      return 0
      ;;
    '' | .* | *. | *..* | *[!a-z0-9.-]*)
      fail "the address needs a host name, such as https://adiutor.dev"
      ;;
  esac
  old_ifs=$IFS
  IFS=.
  for label in $host; do
    case $label in
      -* | *-) fail "the address needs a host name, such as https://adiutor.dev" ;;
    esac
  done
  IFS=$old_ifs
}

# Checks `url` against the rule Adiutor applies in production (isSecureOrLocalUrl in
# src/lib/local-host.ts), or a stricter one: https://, or http:// for this computer only, with
# its port. The address is a scheme, a host and maybe a port, nothing more, so .env reads it as
# written. Sets `scheme`, and `port`, the port Compose publishes the app on: the address's own on
# this computer, 3000 behind a reverse proxy (which listens on the address's port and passes
# requests on to 3000).
check_url() {
  url=$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')
  url=${url%/}
  case $url in
    *[!]a-z0-9.:/[-]*) fail "the address may only hold letters, digits and . : / [ ] -" ;;
  esac
  case $url in
    https://*) scheme=https ;;
    http://*) scheme=http ;;
    *) fail "the address must start with https:// and name a host, such as https://adiutor.dev" ;;
  esac
  authority=${url#"$scheme://"}
  case $authority in
    */*) fail "the address must be a host and maybe a port, without a path" ;;
  esac
  # The host: up to the first colon, or a bracketed IPv6 address such as [::1].
  case $authority in
    \[*\]*) host="${authority%%\]*}]" ;;
    \[*) fail "the address needs a host name, such as https://adiutor.dev" ;;
    *) host=${authority%%:*} ;;
  esac
  check_host
  url_port=${authority#"$host"}
  case $url_port in
    '') ;;
    : | :*[!0-9]*) fail "the port must be a number, such as http://localhost:3000" ;;
    :*)
      url_port=${url_port#:}
      [ "$url_port" -ge 1 ] && [ "$url_port" -le 65535 ] ||
        fail "the port must be between 1 and 65535"
      ;;
    *) fail "the address must be a host and maybe a port, without a path" ;;
  esac
  if [ "$scheme" = http ]; then
    case $host in
      localhost | 127.0.0.1 | ?*.localhost) ;;
      '[::1]') fail "Compose publishes the app on 127.0.0.1, which [::1] doesn't reach: use http://localhost with the port" ;;
      *) fail "use an https:// address, such as https://adiutor.dev: http:// is only for localhost" ;;
    esac
    [ -n "$url_port" ] ||
      fail "give an http:// address its port, such as http://localhost:3000"
    port=$url_port
  else
    port=3000
  fi
}

# Sets `database_url`: empty for PostgreSQL in Docker, or your own PostgreSQL's address, from
# ADIUTOR_DATABASE_URL when it's set, else from the answers to two questions. Without a terminal,
# PostgreSQL runs in Docker.
read_database() {
  database_url=
  if [ -n "${ADIUTOR_DATABASE_URL:-}" ]; then
    database_url=$ADIUTOR_DATABASE_URL
  elif can_ask; then
    printf '%s\n' \
      'Which PostgreSQL should Adiutor use?' \
      '  1) One in Docker, set up by compose.yaml' \
      '  2) Your own PostgreSQL 18, by its address' >/dev/tty
    printf 'Choose 1 or 2 [1]: ' >/dev/tty
    read -r choice </dev/tty || choice=
    case $choice in
      '' | 1) ;;
      2)
        printf 'Its address, such as %s: ' "$DATABASE_EXAMPLE" >/dev/tty
        read -r database_url </dev/tty || database_url=
        [ -n "$database_url" ] || fail "no address given for your own PostgreSQL."
        ;;
      *) fail "choose 1 or 2." ;;
    esac
  fi
}

# Stops unless your own PostgreSQL's address is one .env and the app can read: a postgresql://
# address with a host that isn't this computer (inside the app's container, localhost is the
# container itself), holding only the characters an address may have (anything else
# percent-encoded) and no single quote, since .env holds it in single quotes.
check_database_url() {
  [ -n "$database_url" ] || return 0
  case $database_url in
    postgresql://* | postgres://*) ;;
    *) fail "your PostgreSQL's address must start with postgresql://, such as $DATABASE_EXAMPLE" ;;
  esac
  # The characters an address may hold, as a bracket expression: `]` first and `-` last.
  allowed=']A-Za-z0-9._~:/?#@!$&()*+,;=%[-'
  case $database_url in
    *[!$allowed]*)
      fail "your PostgreSQL's address may only hold the characters of an address: percent-encode the others, as in %20 for a space"
      ;;
  esac
  authority=${database_url#*://}
  authority=${authority%%[/?#]*}
  host_port=${authority##*@}
  case $host_port in
    \[*\]*) database_host="${host_port%%\]*}]" ;;
    *) database_host=${host_port%%:*} ;;
  esac
  database_host=$(printf '%s' "$database_host" | tr '[:upper:]' '[:lower:]')
  case $database_host in
    '') fail "your PostgreSQL's address needs a host, such as $DATABASE_EXAMPLE" ;;
    localhost | 127.0.0.1 | '[::1]')
      fail "inside Adiutor's container, $database_host is the container itself. For a PostgreSQL on this computer, use host.docker.internal with Docker Desktop, or the computer's address on Docker's network on Linux: https://docs.adiutor.dev/self-hosting/docker/#a-database-on-the-host"
      ;;
  esac
}

# Prints a number of random bytes from /dev/urandom as hexadecimal digits.
random_hex() {
  od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'
}

# Prints a number of random bytes from /dev/urandom in base64.
random_base64() {
  head -c "$1" /dev/urandom | base64 | tr -d '\n'
}

# Sets `password`, `secret` and `key`, and stops unless each has the length it should.
make_secrets() {
  password=$(random_hex 24)
  secret=$(random_base64 32)
  key=$(random_base64 32)
  case $password in *[!0-9a-f]*) fail "couldn't make a password from /dev/urandom." ;; esac
  [ "${#password}" -eq 48 ] || fail "couldn't make a password from /dev/urandom."
  [ "${#secret}" -eq 44 ] || fail "couldn't make a secret from /dev/urandom."
  [ "${#key}" -eq 44 ] || fail "couldn't make a key from /dev/urandom."
}

# Writes the Compose file into the file named, for the database chosen: the lines marked for the
# other choice go, and the markers of this one.
write_compose() {
  if [ -n "$database_url" ]; then
    keep=own-db
    drop=db
  else
    keep=db
    drop=own-db
  fi
  sed -e "/#@$drop\$/d" -e "s/ *#@$keep\$//" -e "s|@IMAGE@|$IMAGE|" -e "s|@PORT@|$port|" \
    >"$1" <<'COMPOSE'
services:
  db: #@db
    image: postgres:18-alpine #@db
    restart: unless-stopped #@db
    environment: #@db
      POSTGRES_USER: adiutor #@db
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD} #@db
      POSTGRES_DB: adiutor #@db
    # No published port: only the other services reach the database, over Compose's own network. #@db
    volumes: #@db
      - database:/var/lib/postgresql #@db
    healthcheck: #@db
      test: ['CMD-SHELL', 'pg_isready -U adiutor -d adiutor'] #@db
      interval: 5s #@db
      timeout: 5s #@db
      retries: 10 #@db
#@db
  app:
    image: @IMAGE@
    restart: unless-stopped
    env_file: .env
    environment: &settings
      DATABASE_URL: postgresql://adiutor:${POSTGRES_PASSWORD}@db:5432/adiutor #@db
      # DATABASE_URL comes from .env: your own PostgreSQL 18. #@own-db
      # Keeps attached files in the volume below. Leave both lines out to choose a storage in Settings.
      ATTACHMENTS_STORAGE: local
      ATTACHMENTS_DIR: /data/attachments
    ports:
      # Only on the loopback address: for a reverse proxy on the same computer, never the network.
      - '127.0.0.1:@PORT@:3000'
    volumes:
      - attachments:/data/attachments
    depends_on: #@db
      db: #@db
        condition: service_healthy #@db

  jobs:
    image: @IMAGE@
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
    depends_on: #@db
      db: #@db
        condition: service_healthy #@db

volumes:
  database: #@db
  attachments:
COMPOSE
}

# Writes .env into the file named: the address, the database's password or address, the fresh
# secrets, and the mail server's settings to fill in or leave to Settings.
write_env() {
  {
    printf '%s\n' \
      "# Adiutor's settings, which compose.yaml reads. Written by install.sh for Adiutor $ADIUTOR_VERSION." \
      '# Keep this file private: it holds the secrets, and the database password.'
    if [ -n "$database_url" ]; then
      printf '%s\n' \
        '# Never change BETTER_AUTH_SECRET once Adiutor runs: it encrypts authenticator apps and the' \
        '# secrets saved in Settings. See https://docs.adiutor.dev/self-hosting/secrets-and-incidents/' \
        '' \
        '# Your own PostgreSQL 18 and the database Adiutor uses. In single quotes, so Compose reads it' \
        '# as written.' \
        "DATABASE_URL='$database_url'"
    else
      printf '%s\n' \
        '# Never change POSTGRES_PASSWORD or BETTER_AUTH_SECRET once Adiutor runs: the database keeps' \
        '# the password it was made with, and the secret encrypts authenticator apps and the secrets' \
        '# saved in Settings. See https://docs.adiutor.dev/self-hosting/secrets-and-incidents/' \
        '' \
        '# The database password, made of hexadecimal digits, so it fits in the database address.' \
        "POSTGRES_PASSWORD=$password"
    fi
    printf '%s\n' \
      '# Where people open Adiutor.' \
      "BETTER_AUTH_URL=$url" \
      '# Signs session cookies and encrypts the secrets Adiutor keeps.' \
      "BETTER_AUTH_SECRET=$secret" \
      "# Next.js's key for what pages and the server hand each other for actions:" \
      '# https://docs.adiutor.dev/self-hosting/docker/#the-server-functions-key' \
      "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$key"
    if [ -n "${COMPOSE_PROJECT_NAME:-}" ]; then
      printf '%s\n' \
        "# The name Compose gives this folder's containers and volumes, as it was set at install." \
        "COMPOSE_PROJECT_NAME=$project"
    fi
    if [ "$scheme" = https ]; then
      printf '%s\n' \
        "# The header your reverse proxy puts the visitor's address in, as the guide sets it up:" \
        '# https://docs.adiutor.dev/self-hosting/reverse-proxy/' \
        'CLIENT_IP_HEADERS=x-real-ip'
    fi
    printf '%s\n' \
      '' \
      '# The mail server: set both, or leave them out and set it up in Settings > Integrations.' \
      '# See https://docs.adiutor.dev/self-hosting/email/' \
      '#SMTP_URL=smtps://user:password@smtp.adiutor.dev:465' \
      '#EMAIL_FROM=Adiutor <no-reply@adiutor.dev>'
  } >"$1"
}

# Links the temporary file $1 into place as $2. A link is never made over an existing name: `ln`
# refuses a file, a link or a FIFO by that name, but puts the file inside a folder by that name, so
# that's checked afterwards (and the file taken out again).
link_into_place() {
  if [ -e "$2" ] || [ -L "$2" ]; then
    return 1
  fi
  ln "$1" "$2" 2>/dev/null || return 1
  # -ef is in every shell this runs in (dash, bash, ksh, BusyBox, zsh), though not in POSIX.
  # shellcheck disable=SC3013
  if [ -L "$2" ] || ! [ "$2" -ef "$1" ]; then
    rm -f "./$2/${1##*/}"
    return 1
  fi
}

# Removes the temporary files, and a compose.yaml this run linked when .env didn't follow, so the
# folder ends with both files or neither, also when the script is stopped between the two.
clean_up() {
  rm -f "$compose_file" "$env_file"
  if [ "$compose_linked" = yes ] && [ "$finished" != yes ]; then
    rm -f compose.yaml
  fi
}

# Writes both files next to where they go, then links them into place (`link_into_place`), so the
# folder gets both files or neither, and nothing that was there, or appeared since the checks, is
# ever replaced.
write_files() {
  compose_file=
  env_file=
  compose_linked=
  finished=
  trap clean_up EXIT
  trap 'exit 1' HUP INT TERM
  compose_file=$(mktemp ./.compose.yaml.XXXXXX)
  env_file=$(mktemp ./.env.XXXXXX)
  write_compose "$compose_file"
  # mktemp makes files only their owner reads; the Compose file holds no secrets.
  chmod 644 "$compose_file"
  write_env "$env_file"
  link_into_place "$compose_file" compose.yaml ||
    fail "couldn't create compose.yaml: something by that name appeared, or this folder can't hold links. Nothing was written."
  compose_linked=yes
  link_into_place "$env_file" .env ||
    fail "couldn't create .env: something by that name appeared, or this folder can't hold links. Nothing was written."
  finished=yes
}

# Says what was written and what comes next.
print_next_steps() {
  if [ -n "$database_url" ]; then
    database='your own PostgreSQL'
  else
    database='PostgreSQL in Docker'
  fi
  printf '%s\n' \
    "Wrote compose.yaml (Adiutor $ADIUTOR_VERSION, $database) and .env (readable only by you) for $url." \
    ''
  if [ -n "$database_url" ]; then
    printf '%s\n' "Your PostgreSQL 18 must have the database already: the first command creates its tables."
  fi
  printf '%s\n' \
    'Next, create the tables and start Adiutor:' \
    '  docker compose run --rm app pnpm db:migrate' \
    '  docker compose up -d' \
    ''
  if [ "$scheme" = https ]; then
    printf '%s\n' \
      'Then put a reverse proxy with HTTPS in front of it:' \
      '  https://docs.adiutor.dev/self-hosting/reverse-proxy/' \
      "and open $url/setup right away to create the first staff Admin."
  else
    printf '%s\n' "Then open $url and create the first staff Admin."
  fi
}

# Checks everything first, so nothing is written unless both files can be.
main() {
  check_tools
  check_image
  check_folder
  read_url
  check_url
  read_database
  check_database_url
  make_secrets
  write_files
  print_next_steps
}

main "$@"
