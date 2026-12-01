# 0062. A one-line install from the latest release

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Running Adiutor with Docker Compose took two manual steps: copy the guide's Compose file, then
write a `.env` with a database password and two secrets made with `openssl`. Anyone trying
Adiutor, or setting up a server, should be able to do both in one step. The secrets must be made
on their own computer, and an existing `.env`, or the database volume it belongs to, must never be
replaced. A new `BETTER_AUTH_SECRET` loses the encrypted secrets, and a new `POSTGRES_PASSWORD` no
longer opens the database.

## Decision

- **A shell script, `install.sh` at the repository's root, from the `production` branch:**
  `curl -fsSL https://raw.githubusercontent.com/bastolen/adiutor/production/install.sh | sh`, in an
  empty folder. `production` moves to each published release, so this is always the latest
  release's script.
  - It asks for the address (Enter keeps `http://localhost:3000`), and whether PostgreSQL runs in
    Docker or is the operator's own, by its address. `ADIUTOR_URL` and `ADIUTOR_DATABASE_URL` answer
    ahead.
  - It writes `compose.yaml` and `.env`, then prints the migrate and start commands. It starts
    nothing.
- **Release Please sets its `ADIUTOR_VERSION`** (`extra-files`), so a release's copy names that
  release's image. While that image is still being pushed, the script says so and stops.
- **It is safe to pipe into `sh`:**
  - all of it runs in one function called on the last line, so a cut-off download runs nothing;
  - it checks everything before writing anything;
  - it refuses a folder that anyone may write to, that already has either file, or whose Compose
    project (named after the folder) already has volumes or containers;
  - both files are written aside and linked into place, which never replaces anything, and the
    folder ends with both or neither;
  - `.env` is readable only by its owner, with values from `/dev/urandom`;
  - the address must pass a rule at least as strict as the app's (`isSecureOrLocalUrl`).
- **The Compose file lives in the script**, between its `COMPOSE` markers, with the lines for each
  database choice marked. The guide reads it from there (`sites/docs/src/examples/compose.ts`), so
  there's one copy.

How it's released: [Versions](../ci-and-releases.md#versions).

## Consequences

- People pipe a script into their shell. It's short, has no `sudo`, writes only two files in the
  current folder, and can be read first on GitHub, and the guide shows how to download it, read
  it and then run it.
- The `production` branch must keep following releases, even if Vercel goes. Whoever can move it
  changes what people run: its ruleset leaves that to admins and the release app, whose key the
  workflow that moves it holds, so it's as safe as what Vercel deploys from it.
- It needs a POSIX shell (Linux, macOS, WSL), not PowerShell.
- A change to the Compose file is a change to `install.sh`, and reaches people with the next
  release.

## Alternatives considered

- **A file attached to each release** (`releases/latest/download/install.sh`): it can't be
  replaced afterwards, but releases here are immutable once published, so a job can't attach it
  then. Making releases drafts first would restructure the release flow.
- **A command in the image** writing both files into a mounted folder: there's no script to pipe,
  but the line is longer (`-u "$(id -u):$(id -g)" -v "$PWD:/setup"`), files end up owned by the
  wrong user under rootless Docker, and the Compose file would sit inside the app's image.
- **The guide publishing `/compose.yaml`, with a heredoc or `printf` for `.env`:** no script, but a
  long line that's hard to read.
- **The script from `main`:** simplest, but `main` runs ahead of the latest release.
