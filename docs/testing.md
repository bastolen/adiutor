# Testing

The three kinds of tests, where they live and what they need. Back to the
[documentation](README.md).

Tests cover the application. Config, tooling, the scripts in `scripts/` and the test helpers in
`tests/` have no tests of their own. To stop at a breakpoint in a test, use the "current file"
configurations in VS Code, which turn the time limit off (see
[Debugging in VS Code](development.md#debugging-in-vs-code)).

- **Unit and component tests** use [Vitest](https://vitest.dev) and
  [Testing Library](https://testing-library.com), as `*.test.ts(x)` files next to the code in
  `src/` (`vitest.config.mts`). Run them with `pnpm test` (or `pnpm test:watch`). Checks on types use Vitest's `expectTypeOf` in such a
  file: `pnpm typecheck` enforces them, not the test run (e.g.
  `src/server/auth/hook-contexts.test.ts`, which checks that the parts of Better Auth's context the
  app's hooks read still fit Better Auth's types).
- **Waiting:** wait for the last thing a check needs, never for an earlier step: after a dialog's
  action, wait for the dialog to close (`await waitFor(() => expect(dialog).not.toBeInTheDocument())`),
  then check what the action was sent. `waitFor` gives React one timer tick after its check passes,
  so a change that comes later (the action's result, the effect that closes the dialog) may not
  have happened yet on a busy machine. Focus that an effect moves (an `Alert` with `focusOnShow`)
  arrives just after the element shows, so wait for the focus itself
  (`await waitFor(() => expect(alert).toHaveFocus())`), not only for the element. What a component
  shows once a promise settles (a copy button's "Copied", after the clipboard answers) comes a task
  after the click: find it (`findByRole`), never get it right after.
- **Speed:** a check of how fast something is measures the CPU time its work takes, with
  `cpuTimeOf` (`tests/cpu-time.ts`), never the wall clock (`performance.now()`): on a busy machine
  the wall clock also counts the time the test waits for a processor, which made the same work four
  to ten times as long, where its CPU time grew less than twice. It times only the code it guards,
  keeps its limit at least five times what that takes, and is checked to fail with the slow code
  put back. Vitest's 5-second time limit is wall time, so keep every test's work well under a
  second: give generated cases tests of their own (a test per tint in `palette.test.ts`, `inBatches`
  below), make an input only as large as the check needs, and load code that takes seconds to load
  (the whole auth config) with the file, not inside a test. Mock what the code under test only
  starts in the background (`instrumentation.test.ts` mocks the jobs that `register` starts
  ticking): `vi.dynamicImportSettled()` waits for every import it started, and the jobs alone took
  up to five seconds to load on CI.
- **Languages:** unit tests render in English (US) without a request or a provider:
  `vitest.setup.ts` stands in for next-intl (`tests/i18n/next-intl-mocks.ts`), so `useTranslations`,
  `getTranslations`, `getLocale` and `requestLocale()` give English. To check Dutch or Spanish text
  (word order, plurals), render with `renderInLocale(locale, ui)` from `tests/i18n/render.tsx`, or
  translate outside React with `translator(locale, namespace)`. End-to-end tests run in English
  (US) (`locale` in `playwright.config.ts`).
- **Time zones:** unit tests show times in UTC: `getTimeZone()`, `useTimeZone()`,
  `requestTimeZone()` and the reader's times (`useReaderTimes`, `getReaderTimes`) give `testTimeZone`, and `renderInLocale(locale, ui, timeZone)` renders in
  another zone. End-to-end browsers, every seeded account and Adiutor's default zone are in UTC too
  (`E2E_TIME_ZONE`, the browsers' `timezoneId`), so an account a spec creates saves the zone its page
  already shows and its first visit doesn't load the page again; a spec about zones sets its own
  (`test.use({ timezoneId })`).
- **Time formats:** unit tests write times on a 24-hour clock, the default (`testTimeFormat` in
  `tests/i18n/next-intl-mocks.ts`); `renderInLocale(locale, ui, timeZone, timeFormat)` renders with
  another. End-to-end tests run on the default too, so a spec that changes it puts it back
  (`setDefaultTimeFormat('24h')`), and one about someone's own choice makes its own account.
- **The Markdown editor** never loads in a unit test (`vitest.setup.ts` makes its module fail to
  load), so a Markdown field stays the plain text field it starts as and a test types into it as
  into any field. Typing in the editor needs a real browser: the end-to-end tests do that, waiting
  for the editor with `markdownEditor(page, label)` (`e2e/support/helpers.ts`). What the editor
  knows of Markdown is tested without a browser, on an editor without a page
  (`editor-extensions.test.ts`, `editor-formatting.test.ts`); a test of the editor component asks
  for the real module with `vi.importActual` (`editor.test.tsx`). The differential tests
  (`*.differential.test.tsx`) compare the editor with what the server shows over hundreds or
  thousands of texts generated from a seed, so they keep each test short enough for a busy machine:
  each generates its texts once and splits them into tests of their own (batches, with `inBatches`
  from `tests/ui/batches.ts`, or one per formatting the first text starts with), shares its
  editors, emptying one with a fresh state where a test types into it, and reads the server's text
  as the HTML it sends (`shownByServer`, `tests/ui/shown-by-server.tsx`), without a React root for
  each text.
- **Navigation:** `vitest.setup.ts` also gives component tests a router that does nothing
  (`useRouter` from `next/navigation`: `push`, `refresh`, `back` and `replace`; the rest of the
  module stays real). A test that checks navigation must mock `next/navigation` itself, which
  replaces that default.
- **Components and actions:** what several unit tests of components and server actions share lives
  in `tests/ui/`: `Page` (`page.tsx`, hides and shows its content in an `<Activity>` with a "Leave" /
  "Return" button, like Next.js keeping a page alive), `form` (`form.ts`, builds `FormData` from an
  object) and `ConfirmationWindow` (`confirmation-window.tsx`, provides a required confirmation
  window, open or run out, to a card or form).
- **Webhooks** are sent to a receiver of the test's own: `startWebhookReceiver()`
  (`tests/http/webhook-receiver.ts`) starts a small HTTP server on `127.0.0.1` that keeps every request
  it gets and answers as the test says (a status, a delay, a redirect, no answer). Loopback is
  inside Adiutor's own network, which webhooks never reach, so a unit test gives the send its rules
  (`addressRules(['127.0.0.1/32'])`) and the integration tests allow it in their environment
  (`WEBHOOK_ALLOWED_NETWORKS` in `vitest.config.mts`). `storeWebhook` (`tests/integration/helpers/`)
  stores a webhook to such a receiver, sealed as the service seals it.
- **A module split into a folder** (see "Modules that outgrow one file" in
  [Code style](code-style.md)) has a test file next to each of its files, and the helpers they
  share in the folder's `test-helpers.ts`. When the tests share a database test context, that file
  calls `setupTestContext()` once, and sets up the fixtures every test file needs in one
  `beforeEach` after it, exported as live bindings (`user-admin/`, `invitations/` and
  `invite-links/` do); every
  test file still declares its own `vi.mock` calls, since Vitest hoists those per file, and the
  hooks only it needs. The one mock every integration file needs, `@/db` pointing
  at the test database, is declared once in `tests/integration/setup.ts` (a `setupFiles` entry of
  the integration project), so no file copies it.
- **Integration tests** (`*.int.test.ts` next to the code they test, mostly in `src/server/`) run
  the services against a real PostgreSQL test database, `adiutor_test`. It's created and migrated
  automatically and emptied before each test by `tests/database/empty-database.ts` (which the
  end-to-end and development seeds use too): one statement deletes the rows of every table in the
  Drizzle schema, tables that reference others first, so a new table is emptied without being
  listed anywhere. It deletes rather than truncates: `TRUNCATE` gives every table and index new
  files and PostgreSQL removes the old ones only at the next checkpoint, so a full run piled up
  over a hundred thousand files, which the Docker bind mount of local development syncs and
  deletes slowly (dropping the database afterwards could hang); deleting is quicker too. Nothing
  needs restarting between tests, since no ID comes from a sequence.
  Because the tests empty it, its name must end in
  `_test` and it can't be the database in `DATABASE_URL` (same host, port and name, read as the
  driver reads them, so a `host` or `port` parameter counts); anything else is refused before a
  test runs (`tests/database/database-url.ts`). They cover the permission rules, the privacy rule,
  single-use links (including two people racing for one), invitations to one address at the same
  moment (`atTheSameMoment` in `tests/integration/helpers/`), whole sign-in flows through Better
  Auth (`src/server/auth/password-sign-in.int.test.ts`, and email links in
  `src/server/auth/email-link-chain.int.test.ts`) and the database rules (UUIDv7 IDs, indexed
  foreign keys, a check on every text column with a fixed set of values, no empty yes-or-no
  column). A test also fails when it, or its file's hooks, starts a query on a database connection
  that's still running another (`tests/database/one-query-at-a-time.ts`, installed by
  `tests/integration/setup.ts`), and the failure names where that query was started from: a
  transaction holds one connection, which runs one query at a time, so await its queries one after
  the other. pg 8 only queues them and warns once per process, from the third query; pg 9 refuses
  the second. Run them with `pnpm test:integration`. For the [background jobs](jobs.md),
  `tests/integration/helpers/` also runs the queue as the next tick would (`sendQueuedEmails`),
  stores a queued job directly (`storeQueuedJob`), gives a context whose mail server is down
  (`mailDown`) and a deadline no test reaches (`later`): use them rather than a copy.
- **End-to-end tests** use [Playwright](https://playwright.dev), in `e2e/` (`playwright.config.ts`).
  They build and start their own server on port 3100 (or the port `E2E_PORT` names) against the seeded test database, and read
  emails from `e2e/.outbox`; your dev server and database aren't touched. That server is a
  production build that writes its emails to the outbox (`EMAIL_OUTBOX_DIR`) instead of sending
  them, which production refuses unless `E2E_TESTS=1`; `playwright.config.ts` sets both, so leave
  them unset in development and production. In the same way, `EMAIL_INBOX_DIR` names a folder of
  `.eml` files the incoming mail job reads emailed replies from instead of a mailbox, while incoming
  mail is set up (`openActiveMailbox` in `src/server/incoming-mail/mailbox.ts`). A mail server or mailbox
  your `.env` names (`SMTP_URL`, `IMAP_URL`, `EMAIL_REPLY_ADDRESS`) is blanked for that server, and the
  mailbox for the integration tests too (`vitest.config.mts`), so no test sends through them or reads and
  moves a real mailbox's mails. Before reading, the email
  helpers (`e2e/support/outbox.ts`) start the [background jobs](jobs.md)' tick on that server
  (`/api/jobs`, with the test `CRON_SECRET`), so emails waiting in the queue go out first. They include the
  accessibility and keyboard checks described under
  [Design and accessibility](design.md#interaction-and-results).
  - **Running and build reuse:** install the browser once with
    `pnpm exec playwright install chromium`, then run them with `pnpm test:e2e`. Locally they reuse
    the last build when nothing it reads (`src/` apart from unit tests, `public/`, `drizzle/`,
    `next.config.ts`, `tsconfig.json`, `package.json`, the lockfile) changed since
    (`tests/build/build-state.ts`), so rerunning a spec after editing only specs starts at once;
    `E2E_REBUILD=1 pnpm test:e2e` builds anyway (e.g. after an edit saved while a build was
    running).
  - **Two checkouts at once:** the tests' server takes one port and empties one database, so a
    second checkout of the repository (a colleague's, or a git worktree) gives itself its own of
    both, in its `.env` or on the command line: `E2E_PORT` (a whole number from 1024 to 65535;
    3100 when it isn't set) and `DATABASE_URL_TEST` (a database whose name ends in `_test`). The
    tests' addresses and the email helper follow the port (`E2E_BASE_URL` in
    `e2e/support/fixtures.ts`), and a build isn't tied to it, so it's still reused. Playwright
    never uses a server that's already listening on the port: it stops and says so.
  - **Isolation:** every test gets its own client address (`X-Forwarded-For`, set in
    `e2e/support/test.ts`), so Better Auth's per-IP limits (3 sign-ins per 10 seconds, sign-in
    links, codes) don't carry over between tests; a test that signs in more often than that gives
    a page another address with `useOwnClientIp`. Better Auth's window only starts again after 10
    seconds without a request from an address, so `randomClientIp` draws from about 130,000 (in
    `198.18.0.0/15`, the block set aside for testing): tests close together practically never
    share one. The test server reads that header with the
    default settings: `playwright.config.ts` blanks `CLIENT_IP_HEADERS` and `TRUSTED_PROXIES`, so
    your `.env` can't change whose address a test has. A test that uses up state (locks, deletes or
    changes an account) has its own seeded account or a fresh account it makes, starts from a
    known state where it changes a seeded one (`resetMfaOf`, `restoreAuthenticatorOf`,
    `removePasskeysOf`, `reactivateAccount` ... in `e2e/support/db.ts`), and puts back what it
    changed (like `setMembershipRole`) with `putBack` (below), with what it counted towards a rate limit
    (`forgetLimitsOf`), so a failed, retried or repeated run leaves nothing behind (run a test
    twice with `--repeat-each=2 --retries=0` to check). A new seeded person's name mustn't push someone other specs look for off the first
    page of a list sorted by name (the users list, a company's members). The seed includes a
    company, "Adiutor Tests Paging", with more members, invite links and requests than fit on a
    page, used by the pagination tests (`e2e/tables.spec.ts`) and the accessibility and keyboard
    checks of paginated tables (`e2e/a11y.spec.ts`, `e2e/keyboard.spec.ts`); no test changes its
    data. The same goes for the seven seeded requests the pages are read with (`SEEDED_REQUESTS`
    in `e2e/support/fixtures.ts`): a test that changes a request raises its own. One of them is
    written in Markdown with every kind of formatting (`tests/database/formatted-request.ts`),
    and the first one's description is still plain text, as every text was before Markdown. One
    is an internal request, without a company (done and assigned to nobody, so it adds to no count
    of what's active or assigned). Two
    are assigned to the seeded Support member (one also to the seeded Admin), with the lines that
    say so in their history. Both seeds store their requests with
    `tests/database/store-requests.ts`.
  - **Putting things back:** a test registers how to undo a change other tests would see (a
    setting, a switch, a tag, field, SLA or webhook it added, someone's role or picture) with the
    `putBack` fixture (`e2e/support/test.ts`) before it makes the change, as in
    `putBack(() => setStaffName(STAFF_NAME))`. The steps run after the test, last first, also
    when it times out. A `finally` doesn't: Playwright abandons a test that times out, so the
    `finally` never runs and every test after it sees the change. A `finally` is still fine for
    closing a page or context the test opened.
  - **Other specs' data:** the specs run one after another on one database, and each leaves what
    it made: a second company called "Adiutor Tests Client", a closed request, the seeded Watcher
    as a Client of another company. So a test looks for its own rows instead of counting a list,
    picks nothing by a name another spec can also create, and takes an account of its own (a
    dedicated seeded one such as `REQUESTS_CLIENT`, or a fresh one from an invitation) when it
    matters what else that account may do. A spec that passes alone can still fail in the full
    run, so run the specs a change touches together.
  - **Signing in once:** specs, and the tests of a spec, that act as one account throughout (scans,
    keyboard checks, tables, most of `e2e/requests.spec.ts`) sign it in once
    (`signedInOnce(account)` in `e2e/support/stored-sign-in.ts`, or `storageStateFor(browser,
account)` where a spec needs the state itself) and open each test with those cookies, which
    keeps them clear of the sign-in limits. A test that signs out, ends sessions or switches
    person signs in with `signIn` instead: signing out ends the session the cookies belong to.
  - **Shared steps:** the steps more than one spec needs live in `e2e/support/`, not in the specs:
    `helpers.ts` (signing in, `createFreshAccount` for an account of a test's own, the invitation
    form, the board's `openBoard` and `boardLane`, `openWithEnter`, `pressUntilFocused` and
    `whenHydrated` for key presses and hydration), `db.ts` (`storeOwnRequest` for a request in the
    seeded company, `userIdOf` and `requestIdOf` on an open connection, and the reset helpers)
    and `sequence.ts` (`inOrder`, `repeatInOrder`: steps that run one after another, instead of a
    `no-await-in-loop` disable or a chain of promises).
  - **Pictures:** the seeded Support member has a Google account with a picture but shows
    initials (`avatarSource`), so no page asks the test server to fetch it from Google. The two
    tests about pictures choose it (`choosePictureOf`), answer `/avatars/*` in the browser
    (`answerPictures`, which intercepts the page's requests, so only they do it) and put initials
    back with `putBack`.
  - **A laptop that sleeps** stops the browser but not the clock: tests time out all over, and a
    run takes hours instead of minutes. Keep the lid open while they run.
  - **Tokens:** the invitation and invite-link pages are scanned with real tokens stored straight
    in the database (`storeInvitation`, `storeInviteLink` in `e2e/support/db.ts`), signed out and
    signed in. Those helpers, like the others in that file, open their own connection to the test
    database (`withTestDatabase`), so specs pass no URL.
  - **Emails:** emails to a seeded or reused address are counted with `countEmails` before the
    action and awaited with `waitForNewEmail` after it. `waitForEmail` returns an email that's
    already there, so it's only for a fresh address's first email.
  - **Waiting and negative checks:** tests wait for what they need (`expect.poll`,
    `waitForNewEmail`, a locator), never a fixed time: ESLint refuses `waitForTimeout` in `e2e/`,
    except where a helper waits out Better Auth's rate-limit window. A check that something
    doesn't happen (a second email) belongs in the integration tests, which can wait for the work
    done after a response.
  - **CI retries and traces:** in CI a failed test is retried twice and traced on its first retry,
    except in `e2e/security.spec.ts`: its tests use up state in order, so it doesn't retry and
    keeps a trace of its first failure instead (traces are in the `playwright-report` artifact).

`pnpm services:up` must be running for integration and end-to-end tests. The integration tests
also reach its S3-compatible server (SeaweedFS) and its SFTP server (OpenSSH), which the storage
drivers' tests use; CI starts them with `docker compose` too. The other integration tests keep
attached files in a temporary folder (the test context's `storage`), and store them with
`storeAttachment` (`tests/integration/helpers/requests.ts`), as an upload and a text would have.

The end-to-end tests keep attached files in `e2e/.attachments`, which the global setup empties
before every run; the seed chooses it as the storage and turns attaching on. A test that needs a
request with files stores its own with `storeAttachment` (`e2e/support/db.ts`), and one that
attaches files picks them with the file chooser, drops or pastes them (`e2e/attachments.spec.ts`).

## The upgrade test

`pnpm test:upgrade` upgrades the last release's data with this code, as an operator does, and checks
the app on the result
([decision 0098](decisions/0098-every-pull-request-upgrades-the-last-releases-data.md)). CI runs it
on every pull request; locally it needs `pnpm services:up` and takes about 40 seconds, and a minute
more when the app has to be built first.

`e2e/upgrade/prepare.ts` runs before the server starts, and the server doesn't start when it fails:

1. It finds the newest release this code builds on (`git fetch --tags` first when yours are old).
2. It unpacks that release in a temporary folder, installs it, and has it migrate and seed a database
   of its own, `adiutor_upgrade`.
3. It notes one request with a reply and a file, and how many rows every table has.
4. It runs this code's `pnpm db:migrate`, and fails when a table has fewer rows than before.

`e2e/upgrade/upgrade.spec.ts` then opens the staff's pages, the noted request and its file, replies to
it, signs in as someone at the company, runs the background jobs' tick until no work is left, and
fails when Adiutor recorded an error (`app_error`) or a failed job meanwhile. In CI, the traces of
failed tests are in the `upgrade-traces` artifact.

- **Nothing of yours is touched:** it has a database, a port (3300), a folder for files and an outbox
  of its own, and it refuses to run on a server, as the development seed does. The database stays for a look after a failure; the next run makes it anew.
- **One run at a time on a computer:** every checkout uses the same database, port and folder, so a
  second run stops and says so while the first is going.
- **A migration that removes or renames a table, or deletes rows, on purpose:** list the table in
  `MAY_LOSE_ROWS` in `prepare.ts`, with why, and take it out once a release has the migration.
- **A new feature:** give it sample data in the development seed. From the next release on, its
  upgrades are tested with that data. Add its page to the spec's list once a release has it.
- **The seeded sign-in values** (`scripts/seed-names.ts`) must stay the same from one release to the
  next: the test signs in with this code's values to accounts the last release made.
