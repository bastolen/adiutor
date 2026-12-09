# 0067. Which version runs: for staff Admins, and for everyone only when the operator chooses

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

Nothing in the app said which code it runs. To check whether a copy had been upgraded, an
operator had to compare Next.js's random build ID with the image they meant to deploy. Staff
Admins, who look after the installation, need to know. For a release its version says it all, but
a build of `main` between releases still carries the last release's version in `package.json`, so
there the version would name code that isn't running.

Telling everyone which version runs has a cost. Adiutor is open source, so a copy that says it runs
an older version points straight at the fixes it lacks. The health check (`/api/health`) is public
and so far said only whether the app is up.

## Decision

- **What:** a release by its version from `package.json` ("0.6.0"), and a development build (such
  as one of `main`) by the first 7 characters of its commit ("d1af0a4"), never both
  (`src/server/build-info.ts`, `src/lib/build-info.ts`).
- **Where the commit comes from:** the build variable `ADIUTOR_COMMIT` (the Dockerfile's build
  argument, or set for `pnpm build`), given only to a development build: the release images and
  the guide's installs from a release's tag leave it out.
  `next.config.ts` compiles it into the server's code (`compiler.defineServer`), so the running app
  never reads it from its environment, and a value that isn't a commit hash stops the build.
- **Who sees it:** staff Admins (`staff:manage`) whose session counts, as for any page
  (`maySeeBuildInfo`). They see it at the bottom of the sidebar, next to "Powered by Adiutor"
  (`PoweredBy`), and get it from the health check in a signed-in browser. Nobody else's browser
  gets it.
- **The health check for everyone:** only when the operator sets `HEALTH_SHOWS_VERSION=true`, for
  example for a monitor that checks an upgrade went out. The status never depends on the session:
  it's read only while the database answers, and a session that can't be read, or sign-in code that
  can't load, counts as none.

See "The health check" in the guide (https://docs.adiutor.dev/self-hosting/docker/#the-health-check)
and [Security measures](../security-measures.md#auth-endpoints).

## Consequences

- Whoever builds something other than a release passes the commit to see it; without it, the app
  shows `package.json`'s version, which then names the last release.
- `.git` stays out of the Docker build and the image, and the build never needs Git.
- A build with a changed commit compiles a different server, so the commit belongs to the build: a
  copy started from an older build shows that build's commit, which is the point.
- The README's and the website's pictures leave the line out (`hideBuildInfo` in
  `e2e/screenshots/shots.ts`), so they don't change with every build.

## Alternatives considered

- **The version and the commit together:** more to read for a release, whose version already names
  its tag, and the version is wrong for a development build.
- **Read the commit from `.git` during the build:** works without passing anything, but needs Git's
  files in the Docker build, and reads whatever is checked out, not what was meant to be built.
- **Set the commit in the image's environment and read it at run time:** a variable an operator can
  change, and one more in the schema for something the build already knows.
- **Always show the version in the public health check:** convenient for scripts, but it tells
  anyone which fixes a copy lacks. Operators who want that can turn it on.
- **A card on Settings → General:** Settings holds settings ([decision 0055](0055-four-settings-tabs.md)),
  and the sidebar shows the version from every page.
