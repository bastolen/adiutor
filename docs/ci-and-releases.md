# CI, releases and dependencies

What CI checks, how `main` is protected, what `vercel.json` does, what the `production` branch is for,
how security advisories and actions are handled, how releases are published and how dependencies are
kept up to date. Back to the [documentation](README.md).

## CI

CI (`.github/workflows/ci.yml`) runs every job on every pull request and push to `main`, at the
same time, with test-only auth settings. Nothing is skipped for code that passed before: the
repository is public, so GitHub's standard runners cost nothing
([decision 0043](decisions/0043-every-ci-job-runs-every-time.md)). Its token is read-only, and
checkout doesn't keep it in `.git`. Each job starts with the same setup, a local action
(`.github/actions/setup/action.yml`, which the PR title check uses too): pnpm, Node from `.nvmrc`
with pnpm's store cached, and `pnpm install --frozen-lockfile`. The Sites job is the exception: it
sets up pnpm and Node the same way, but installs only the sites' workspace (`sites/`), never the
app's.

| Job                           | What it runs                                                                                                                                                                                                 | Database   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Static checks                 | the schema checks below, `pnpm audit --prod`, lint, format check, type-check and `pnpm sites:check-reference` (below)                                                                                        | none       |
| Unit tests                    | `pnpm test`                                                                                                                                                                                                  | none       |
| Integration tests             | `pnpm test:integration`, then the migrations applied to a fresh database                                                                                                                                     | PostgreSQL |
| End-to-end tests (three jobs) | a production build, then the accessibility specs or half of the others (below), with a report per job                                                                                                        | PostgreSQL |
| Upgrade from the last release | a production build, then `pnpm test:upgrade`: the last release's data, upgraded by this code (below)                                                                                                         | PostgreSQL |
| Sites                         | in `sites/`: `pnpm audit --prod`, lint, format check, type-check, both builds with their CSP checks, and `pnpm check` (axe and the CSP on every page, light and dark; [sites/README.md](../sites/README.md)) | none       |
| CI passed                     | passes only when every other job passed; fails when any failed, was cancelled or was skipped                                                                                                                 | none       |

**Locally:** `pnpm ci:local` runs every job's checks one after another, in this order, and stops at
the first failure: `pnpm check:schema` (the schema checks below), `pnpm audit --prod`, lint, format
check, type-check, `pnpm sites:check-reference`, the unit, integration and end-to-end tests, the
upgrade test, and then the Sites job's checks (`pnpm --dir sites ci:local`, after installing the
sites' workspace). Run it on a committed tree with `pnpm services:up` running; it takes about 25 to 30 minutes. Only
the PR title check stays on GitHub. When a job in `ci.yml` changes, change the script in
`package.json` too.

**CI passed** is the one check protecting `main` requires (see [Protecting main](#protecting-main)),
so jobs and shards can change without touching the rules. Each job has its own time limit (15 to 30
minutes; Release Please's is 5), so a hung step can't hold a runner for GitHub's default of 6 hours.

The end-to-end specs run in three jobs, split by spec file, so a file whose tests build on each other
(like `e2e/security.spec.ts`) stays together. Playwright's own split (`--shard`) goes by number of
tests, whatever they take, and the accessibility specs (`*a11y.spec.ts`) hold more than half of them,
each far quicker than the others. So those get a job of their own, and Playwright halves the rest
(`--grep-invert=a11y.spec.ts --shard=1/2`): a new spec lands in one of the jobs by itself. When one
job takes much longer than the others again, change the split in the job's `matrix`.

Each job has its own PostgreSQL service, which the Playwright global setup migrates and seeds, and
makes its own production build. That build starts warm from Next's build cache (`.next/cache`),
following [Next's CI guide](https://nextjs.org/docs/app/guides/ci-build-caching): keyed on the
lockfile and the app's own files (`src/`, `public/`, `next.config.ts`, `tsconfig.json`). Every job
restores it, and the accessibility one saves a new entry when the source changed. Pull requests start
from `main`'s cache and only write their own. Each job then downloads only Playwright's Chromium,
without `--with-deps`: the runner image ships Google Chrome, so the libraries Chromium needs are
already installed, and installing them again with `apt-get` would fail whenever Ubuntu's package
servers can't be reached.

**The upgrade job** does what an operator does with a new release
([decision 0098](decisions/0098-every-pull-request-upgrades-the-last-releases-data.md)). It checks
out every commit and tag, finds the newest release this code builds on, fills a database with that
release's own code and seed, runs this code's `pnpm db:migrate` on it, and opens the app on the
result. It follows the releases by itself: once a release is out, the next pull request that has it
in its history upgrades from that one. On a release pull request that's still the release before it.
What it checks, and what to do when a migration removes data on purpose, is in
[Testing](testing.md#the-upgrade-test).

**PR titles** (`.github/workflows/pr-title.yml`): a squash merge lands on `main` with the pull
request's title, and Release Please reads it, but the commit-msg hook never sees it. So every pull
request's title is checked with the same commitlint rules (`commitlint.config.mjs`) when it's
opened or reopened, on every edit and on every new commit. An edit that leaves the title alone (a
new description, which Renovate writes on every update) checks it again too: GitHub counts a
skipped job as passed, so skipping it would let a description edit hide a title that failed
([decision 0056](decisions/0056-the-pr-title-check-runs-every-time.md)). A newer check of a pull
request cancels an older one that's still running. Renovate's and Release Please's titles
(`chore(deps): …`, `fix(deps): …`, `chore(main): release …`) already pass. Dependabot's
(`ci(deps): bump …`) are skipped: Dependabot doesn't let us choose them, its group wording ("… in the
github-actions group across 1 directory") can run past the 100-character limit, and their `ci` type
keeps them out of the release notes anyway. Its check, **Conventional Commits title**, is the other
one protecting `main` requires.

The static checks start by checking that the database schema and the committed migrations agree:
`pnpm auth:schema` must leave `src/db/schema/auth.ts` unchanged (Better Auth's tables match its
config), and `pnpm db:generate` must write nothing in `drizzle/` (the migrations match
`src/db/schema/`). Otherwise a schema-only unique index, constraint, default or `onDelete` change
would pass CI and never reach the database. If either fails, run the same commands locally
(`pnpm auth:schema` first after changing Better Auth's config, then `pnpm db:generate`) and
commit what they change. drizzle-kit asks about ambiguous renames, which CI can't answer, so
generate such a migration locally.

They end with `pnpm sites:check-reference` (`scripts/check-reference.ts`), which keeps three of the
guide's reference pages (`sites/docs/src/content/docs/reference/`) naming exactly what the code
has:

- **Environment variables:** every variable in `src/lib/env-schema.ts` and `.env.example`, plus
  `PORT` and `DATABASE_URL_UNPOOLED`, which only Next.js and Vercel's build read, in tables headed
  "Variable". The four only for development and tests stay in `docs/testing.md`.
- **Webhook events:** every event in `WEBHOOK_EVENTS`, in the table headed "Event".
- **Emails:** every template in `src/emails/`, with each kind of security notice as an email of its
  own, keyed by an `<!-- email: … -->` comment at the start of its row.

A new, renamed or removed variable, event or email fails it until its page says so; the pages'
format is in `sites/docs/README.md`. Like the other static checks, it needs no database.

## Protecting main

`.github/rulesets/main.json` holds the rules for `main`, and the ruleset on GitHub is made from it.
The file is strict JSON (no comments) in the format GitHub's ruleset import and API
take, so this section explains it:

- `main` (the default branch, `~DEFAULT_BRANCH`) can't be deleted or force-pushed, and its history
  stays linear.
- Changes arrive through a pull request, merged by squashing only, with every conversation
  resolved. No approval is required: GitHub doesn't let you approve your own pull request, so with
  one maintainer a required approval would block every merge.
- **CI passed** and **Conventional Commits title** must pass, and both must come from GitHub Actions
  (`integration_id` 15368, the app that reports this repository's checks). A branch doesn't have
  to be up to date with `main` first, so Renovate's pull requests don't need a rebase and a second
  run before merging.
- Repository admins can bypass the rules (`actor_id` 5 is the admin role). That's for emergencies,
  and for the empty `Release-As` commit in [Versions](#versions), which goes straight to `main`.

To create the ruleset (once, or again in a new repository), either import the file in the
repository's Settings → Rules → Rulesets → New ruleset → Import a ruleset, check it and click
Create, or run:

```bash
gh api --method POST repos/bastolen/adiutor/rulesets --input .github/rulesets/main.json
```

If the import doesn't recognise the bypass entry, add **Repository admin** to the bypass list in
the form before creating it. After changing the file, update the ruleset on GitHub to match: find
its ID with `gh api repos/bastolen/adiutor/rulesets`, then run
`gh api --method PUT repos/bastolen/adiutor/rulesets/<id> --input .github/rulesets/main.json`.
When a job in CI is renamed, the rules don't change; only renaming **CI passed** or the PR title
check means updating the file and the ruleset.

## vercel.json

`vercel.json` sets how Vercel builds and runs a copy of Adiutor, for whoever deploys one there. It's
strict JSON, so it can't carry comments; this section explains it instead. Setting up such a copy (its
databases, settings and background jobs) is in the guide:
[Vercel](https://docs.adiutor.dev/self-hosting/vercel/).

- **What's built** (`ignoreCommand`): Vercel builds a commit when the command exits with 1. It does
  for every commit on `main` except one that changes only the website and the guide (`sites/`,
  which Vercel doesn't serve): `git diff` against the last commit Vercel deployed from `main`
  (`VERCEL_GIT_PREVIOUS_SHA`, else the commit before), so an app change in an earlier commit that
  wasn't built yet still is; when that commit isn't in Vercel's shallow clone, the diff fails and the
  commit is built. For `production` it builds only when the branch points at a release commit
  (one whose first line starts with `chore(main): release `), so a stray push to `production` is never
  deployed. Every other branch is skipped.
- **Each build migrates first** (`buildCommand`): for `main` and `production`, `pnpm db:migrate`
  runs before `pnpm build`, through `DATABASE_URL_UNPOOLED` or else `DATABASE_URL`: migrations should
  use a direct connection, not a pooled one. When migrating fails, the build fails and the previous
  deployment stays live, so new code never runs against the old schema.
- **A tick every 15 minutes** (`schedules`): a Vercel schedule (`jobs-tick`, Vercel Schedules, in
  beta) calls `/api/jobs` for the background jobs, as the fallback for an external cron service that
  calls it every 5 minutes. 15 minutes is the most often the Hobby plan allows. `requestMethod` makes
  it a `GET`, since Schedules send `POST` by default.

Vercel refuses a `vercel.json` whose `ignoreCommand` or `buildCommand` is longer than 256 characters,
failing the deployment before it starts, so keep both short (`:^sites` is git's short form of
`':(exclude)sites'`).

## The production branch

The `production` branch always points at the latest release. The one-line install reads `install.sh`
from it, so it gives people the latest release's script ([Versions](#versions)).

When Release Please publishes a release, `.github/workflows/production-branch.yml` moves `production`
to the release's commit. It does so as Release Please's app, the one account besides repository admins
that [Protecting production](#protecting-production) allows. The branch only moves forward (a
fast-forward), so an older release can't replace a newer one: to undo a release, publish a new one
that fixes it. It moves only to a published release, never a draft or a pre-release, and only to the
commit of that release's tag, looked up as a tag (`refs/tags/…`), never a branch of the same name. To
move the branch to an existing release, such as after a failed run, run the workflow by hand (Actions
→ Production branch → Run workflow, with a tag such as `v0.2.0`).

## Protecting production

Whoever can move [the `production` branch](#the-production-branch) decides what the one-line install
runs on people's servers. `.github/rulesets/production.json` holds the rules for it, and the ruleset on
GitHub is made from that file. It's strict JSON in the same format as `main.json`, so this section
explains it:

- Nobody can create, update, delete or force-push `production` (`creation`, `update`, `deletion`
  and `non_fast_forward`), except the two accounts allowed through:
  - repository admins (`actor_id` 5, as in `main.json`): you, for emergencies;
  - Release Please's app, `adiutor-releases` (`Integration` 5542327, the app's ID), which
    `.github/workflows/production-branch.yml` uses to move `production` to each published release.
- So only a release, or you, can move the branch. Pull requests, Renovate, Dependabot and the built-in
  token of any workflow can't.

To create the ruleset, import the file as above, or run:

```bash
gh api --method POST repos/bastolen/adiutor/rulesets --input .github/rulesets/production.json
```

If the import doesn't recognise the bypass entries, add **Repository admin** and the
**adiutor-releases** app to the bypass list in the form before creating it. After changing the
file, update the ruleset with `PUT`, as for `main`.

## Security advisories

`pnpm audit --prod` in CI fails the build on a new advisory in a
production dependency (`pnpm audit` locally checks the development ones too, and
`pnpm --dir sites audit` the sites' own workspace). To fix one, first refresh the package in the
lockfile (`pnpm update --no-save <package>`), or update the package that brings it in. Only when
that package's latest release still holds the fixed version back does it get an entry under
`overrides` in `pnpm-workspace.yaml` (`sites/pnpm-workspace.yaml` for the sites), for that one
package. An advisory that has no fix to install, and that was checked and can't be reached from the
app, is listed under `auditConfig.ignoreGhsas` in the same file. Both kinds of entry say why they're
there and when they go away; remove one once the fix lands.

## Pinned actions

Every action is pinned to a full commit SHA with its version in a comment
(`uses: actions/checkout@<commit SHA> # vX.Y.Z`), and the container images (the Dockerfile's base image and the PostgreSQL image) to their digests, so a moved
or hijacked tag can't change what runs. Pin new actions the same way, also inside the local actions
in `.github/actions/`, which Dependabot updates along with the workflows.

## Releases

Releases (`.github/workflows/release-please.yml`): Release Please keeps a release pull request
open that bumps the version and updates `CHANGELOG.md` from the commit messages. It opens it as a
draft (`draft-pull-request` in `release-please-config.json`), which GitHub won't merge, so nothing
is released by accident. CI runs every job on it after each update, like on any pull request. To
release, mark it ready for review (`gh pr ready <number>`) and merge it once **CI passed** is
green; that publishes a GitHub release, and `.github/workflows/production-branch.yml` moves the
`production` branch to it (see [The production branch](#the-production-branch)).
It works as a small GitHub App instead of the workflow's own token (which gets no access at all),
so the repository doesn't have to let GitHub Actions create and approve pull requests, and CI runs
on the release pull request. To set it up once:

1. Create a GitHub App (your settings → Developer settings → GitHub Apps → New GitHub App), e.g.
   "Adiutor releases": no webhook; repository permissions **Contents**, **Pull requests** and
   **Issues**, each **Read and write** (Issues for the release pull request's labels); installable
   only on your account.
2. Install it on this repository only.
3. In the repository's Settings → Secrets and variables → Actions, add the variable
   `RELEASE_APP_CLIENT_ID` (the app's Client ID) and the secret `RELEASE_APP_PRIVATE_KEY` (a
   private key generated on the app's page: the whole `.pem` file).
4. In Settings → Actions → General, turn off "Allow GitHub Actions to create and approve pull
   requests", and set the default workflow permissions to read-only.

Until then, the workflow is skipped.

### Versions

`release-please-config.json` sets how the version moves, and `.release-please-manifest.json` holds
the last released version (Release Please updates it with every release; it starts empty). Both are
strict JSON, so they can't carry comments; this section explains them instead.

A commit that changes only the website and the guide (`sites/`, `exclude-paths`) neither moves the
version nor shows in the changelog: they're published apart from the app (`sites/README.md`). A
commit that also changes the app counts as usual.

From 1.0.0 on, the commits since the last release decide the next version:

| Change on `main`                                | Next version (from 1.2.3) |
| ----------------------------------------------- | ------------------------- |
| A feature (`feat:`)                             | 1.3.0                     |
| A fix (`fix:`, including `fix(deps):`)          | 1.2.4                     |
| A breaking change (`feat!:`, `BREAKING CHANGE`) | 2.0.0                     |

The first release was 0.1.0 (`initial-version`), and below 1.0.0 a breaking change only moved the minor
version (`bump-minor-pre-major`), so 1.0.0 was chosen on purpose. Neither option does anything any more.

To choose a version yourself, give a pull request's description this block before merging it. Release
Please reads it instead of the merge commit's message, which holds only the pull request's title:

```text
BEGIN_COMMIT_OVERRIDE
docs: the pull request's title

Release-As: 1.0.0
END_COMMIT_OVERRIDE
```

The pull request has to change a file outside `sites/`. An empty commit with a `Release-As` footer doesn't
work here: Release Please leaves out a commit without files, as it leaves out one that only changes `sites/`.

Tags are `v1.0.0`, `v1.1.0` and so on, without the package name (`include-component-in-tag`). The
workflow leaves out the action's `release-type` input on purpose: with it set, the action ignores
both files.

The release pull request also sets the version in `install.sh`, the one-line install
(`extra-files`): its `ADIUTOR_VERSION` line ends in `# x-release-please-version`, so the release's
copy names the release's image. Keep that comment on the line. The install takes the script from
the `production` branch, which moves to each release
(`https://raw.githubusercontent.com/bastolen/adiutor/production/install.sh`, decision 0062): a
release asset can't be used, since releases are immutable once published. For the few minutes
while a new release's image is still being pushed, the script says so and stops.

### Docker image

Every release also publishes the Docker image (`.github/workflows/docker.yml`, built from the
`Dockerfile`; see [Docker](https://docs.adiutor.dev/self-hosting/docker/) in the guide) to Docker Hub as `bastolen/adiutor` and to GitHub's
container registry as `ghcr.io/bastolen/adiutor`. Release Please publishes releases with its app's
token, so they start this workflow (events made with the built-in token don't start workflows).
It builds only a published release (not a draft or a pre-release), from the commit of its tag
(`refs/tags/…`), also when it's run by hand.

- **Platforms:** `linux/amd64` and `linux/arm64`, each built natively and at the same time on a
  runner of its own (`ubuntu-latest`, and GitHub's Arm runner `ubuntu-24.04-arm`, free for public
  repositories), with a build cache each. Each is pushed to both registries by its digest only, so
  there's nothing to pull until both are done. A last job then joins the two into one
  multi-platform image in each registry and tags it (`docker buildx imagetools create`). If either
  platform fails, nothing is tagged.
- **Tags:** the version (`1.2.3`), its minor line (`1.2`, which moves to `1.2.4` when that's out), its
  major line (`1`, which moves to every new 1.x release, new features included) and `latest`. Whoever
  pulls `1` still has to migrate the database with each release: the image never does it by itself.
- **Build cache:** kept in GitHub's registry, as a tag per platform of `ghcr.io/bastolen/adiutor`
  (`buildcache-amd64`, `buildcache-arm64`), not in GitHub Actions' cache, which a release run on a
  tag can only read from its own tag. So each release starts from the layers the last one built. It's a cache, not a release: nothing
  pulls it.
- **What's attached:** build provenance and an SBOM (the list of what's in the image), and the
  standard labels (source, version, commit).
- **What staff Admins see:** the release's version (decision
  [0067](decisions/0067-the-version-for-staff-admins.md)). The image is built without
  `ADIUTOR_COMMIT`, which only a build that isn't a release is given, to show its commit instead.
- **Pull requests** don't build the image; build it locally after changing the `Dockerfile`, the
  dependencies or the build.

To set it up once, before the first release:

1. On Docker Hub, create an access token (Account settings → Personal access tokens) with **Read &
   Write** access to `bastolen/adiutor`.
2. In this repository's Settings → Secrets and variables → Actions, add the variable
   `DOCKERHUB_USERNAME` (your Docker Hub username) and the secret `DOCKERHUB_TOKEN` (the token).

Without them the workflow fails, rather than finishing a release without an image. GitHub's registry
needs no setup: the workflow pushes with its own token.

To publish a release again (after a failed push, say), run the workflow by hand: Actions → Docker
image → Run workflow, with the release's tag (`v1.2.3`). That doesn't move `1` or `latest`.

**Visibility:** both images are public. The Docker Hub repository's visibility is set on Docker
Hub. GitHub's package is linked to this repository (through the image's source label), but its
visibility is a separate setting that GitHub doesn't keep in step with the repository's: it's
changed in the package's settings → Change visibility.

## Dependency updates

Weekly on Monday morning, a few days after a release at the earliest:

- Renovate (`renovate.json5`, needs the Renovate GitHub app installed on the repository) updates
  the npm packages, the container images (in the workflows, `compose.yaml` and the `Dockerfile`), `.nvmrc` and the
  pnpm version in `packageManager`. It uses pnpm like local development: the lockfile, that pnpm
  version and the settings in `pnpm-workspace.yaml`.
- Renovate waits 3 days after a release before proposing it (`minimumReleaseAge`), in case the
  release is pulled or compromised, and shows the wait on each pull request as the
  `renovate/stability-days` check. Image digest updates and lockfile refreshes carry no release
  date that check can read, so `renovate.json5` lets it pass for them instead of leaving it pending
  forever. Digest pull requests still wait: Renovate opens or updates them only 3 days after Docker
  Hub pushed the image. If the check stays pending on another kind of update, Renovate's job log
  (developer.mend.io) says why. pnpm waits the same 3 days (`minimumReleaseAge` in
  `pnpm-workspace.yaml`) for everything it installs, both a local `pnpm add` or `pnpm update` and
  Renovate's lockfile refreshes; a security fix that can't wait goes under
  `minimumReleaseAgeExclude` until it's old enough.
- Renovate's pull requests come in groups: all other minor and patch updates together, and
  Next.js, React and their types together, in a pull request of their own for every kind of
  update (decision 0043). The website's and the guide's packages (`sites/`, a pnpm workspace
  with its own lockfile) come in a group of their own, so they never ride along with the app's.
- Each other major update arrives in a pull request of its own. A major often waits on the tools
  around it (typescript-eslint for TypeScript, plugins for ESLint): its pull request stays open,
  and runs CI again on each update, until they're ready. Closing a pull request makes Renovate
  skip that version; the repository's Renovate page at developer.mend.io lists every update, with a
  box to open a closed one again or to retry one (there's no Dependency Dashboard issue, since the
  repository is public).
- Dependabot (`.github/dependabot.yml`, built into GitHub) updates the GitHub Actions, SHA and
  version comment together, in one pull request. Leave the repository's "Dependabot security
  updates" off, or it opens npm pull requests next to Renovate's.
