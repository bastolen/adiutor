# Email

The email templates, which language each email is written in, how to preview them and see what
was sent, and how emails leave the app. Back to the [documentation](README.md).

Emails are built with [React Email](https://react.email) and sent as HTML with a plain-text version.

## Templates

One file per email in `src/emails/`:

- `magic-link.tsx`, `reset-password.tsx`, `verify-email.tsx`, `two-factor-code.tsx`,
  `account-created.tsx` and `security-notice.tsx` for accounts
- `staff-admin-added.tsx` for the staff Admins when someone else becomes one (given the role, by
  an invitation or invite link, or by the reactivation of an account that kept the role), naming
  the new Admin and who made it happen, without a device
  or IP address (`notifyStaffAdminAdded` in `src/server/people/staff-admin-notice.ts` queues one
  `staff-admin-added` job per Admin; see [Background jobs](jobs.md#queued-jobs))
- `webhook-turned-off.tsx` for the staff Admins when Adiutor turned a webhook off (its deliveries
  failed for days, its receiver is gone, or its address or secret can't be read), naming the
  webhook and why, never its address, with a link to it (one `webhook-turned-off` job per Admin;
  see [Retries and turning off](webhooks.md#retries-and-turning-off))
- `job-failing.tsx` for the staff Admins when a background job keeps failing, with the error's
  reference and a link to it under Logs → Errors, at most once a day per job (`alertStaffAdmins` in
  `src/server/jobs/alerts.ts`, see [Background jobs](jobs.md#failures))
- `invitation.tsx`, `invitation-reminder.tsx`, `invite-link-confirmation.tsx`,
  `already-member.tsx` and `already-invited.tsx` for companies (`already-invited.tsx` goes to
  someone who claimed an invite link while their address already has an open invitation there that
  someone sent, which the claim keeps: it points to the earlier invitation email and links to the
  sign-in page)
- `request-update.tsx` for the people on a request when someone replies to it or changes its
  status, for the staff on it when someone writes an internal note (marked as one, and never for
  anyone at the company), and for someone who is put on one (assigned, mentioned, subscribed
  by someone else, or having it raised for them by a staff member, with its description), for
  the staff who chose emails about new requests when someone else raises one (`new`), and for
  whoever raised one at a company themselves, as a confirmation (`received`), and for the people
  on a duplicate the staff merged into another request, where the conversation goes on (`merged`,
  decision 0077), and for the staff on a request that the company rated (`rated`, with the stars
  and the comment as text, decision 0079; the email that says a request is done asks the people
  at the company who may rate it for a rating, with a link per number of stars that opens the
  rating dialog with them chosen, `rateLinks`): one
  email per person and request with everything that happened, each reply in full
  (`EmailMarkdown`) with the names and sizes of its files (never attached or linked), the statuses
  in the reader's words, the request's number as its first link
  (opening the request at the first news the email tells of, with its `#entry-<ID>` anchor)
  and a subject without words of its own, the request's number and title, and a footer that links
  to the account's setting that turns them off (the `request-update` jobs, batched; see
  [Emails](requests.md#emails)). Its links are the reader's own, which sign them in for 14 days
  (see [Links in emails about requests](authentication.md#links-in-emails-about-requests)), and a
  note says not to forward it. When it tells an Admin or Client of a solution they may answer,
  Approve (the main button) and Deny (`EmailButton`'s `secondary` variant) take the place of
  "Open request": links of their own that answer once without signing in, made by the job as it
  sends the email ([Solutions](requests.md#solutions),
  [decision 0033](decisions/0033-solutions-the-company-approves.md))
- `hours-notice.tsx` for a company's Admins and the staff who chose it, about the company's
  reserved hours: one template with a wording per kind (`HOURS_NOTICE_KINDS`: running low, used up,
  a bundle about to expire, hours added), naming the company so the same sentences work for its
  Admins and the staff, with what it has left and the bundle's hours, days and reference, a link to
  the company's Hours tab, and a footer that says why they get it and links to the account's choice
  (the `hours-notice` jobs the hourly `reserved-hours` job queues; see
  [Emails about reserved hours](hours.md#emails-about-reserved-hours))
- `deletion-planned.tsx` for the other staff Admins when one of them plans to delete a project
  ([decision 0100](decisions/0100-deleting-a-project-waits-14-days.md)) or a company
  ([decision 0104](decisions/0104-deleting-a-company.md)) for good: the project's name and key, or
  the company's name, who planned it by name, when it's due in the recipient's own time zone, what
  goes with it, how to cancel it, and a link to its Settings, where any staff Admin can.
  Nobody else is emailed, it can't be paused, and it's read again when it's sent: nothing for
  someone who is no longer an active staff Admin, or once the deletion was cancelled or has started
  (the `deletion-planned` jobs, queued in the transaction that plans it; see
  [Deleting a project](projects.md#deleting-a-project) and
  [Deleting a company](companies-and-roles.md#deleting-a-company))
- `company-copy-finished.tsx` for whoever asked for a copy of a company's data
  ([decision 0102](decisions/0102-a-copy-is-read-as-the-company.md)): that it's ready and until when it
  can be downloaded, in the recipient's own time zone and clock, or that it couldn't be made (the staff's
  copy has its own subject and a warning not to pass it on), and a link
  to the company's Data tab, never to the file. It's read again when it's sent: nothing once the copy
  is gone, or for someone who is deactivated or may no longer take a copy (the `company-copy-finished`
  job, queued in the transaction that finishes the copy; see [A copy of a company's data](company-copy.md))
- `task-update.tsx` for the people on a task (decision 0091): when someone comments on it or
  changes its status (everyone on it but whoever did it, a mention in a comment told as a mention),
  when someone else assigns or subscribes them, when a text mentions them, and as a reminder the day
  before its due date and once it's overdue: one email per person and task with everything the
  tick found, a comment in full (`EmailMarkdown`) with the names and sizes of its files (never
  attached or linked), the task's number and project as its first link (opening the task at the
  first comment the email tells of), a subject of the number and title, and a footer that links to
  the account's **Emails about tasks** setting (the `task-update` jobs, batched; reminders come from
  the hourly `task-reminders` job; see [Emails about tasks](projects.md#emails-about-tasks)). Its
  links sign the reader in like a request's ([Links in emails about tasks](authentication.md#links-in-emails-about-tasks)),
  a note says not to forward it, and it has no reply address: it says replies aren't read. Each
  email is read again when it's sent, and goes to nobody who turned the setting off or no longer
  reads the task
- `added-to-company.tsx` for someone staff added to a company with a role (`addMember` queues an
  `added-to-company` job in the transaction that adds them, so it goes out at the next tick; see
  [Background jobs](jobs.md#queued-jobs))

Each exports the template, example `PreviewProps` and a builder that returns the email to send.

Every template's props extend `EmailBaseProps` (`appUrl`, `locale`, `logoSrc`) from
`src/emails/base-props.ts`, and its `PreviewProps` start with `...PREVIEW_BASE` (the Adiutor app URL,
English (US) and the preview logo). Every builder takes the recipient's `locale` with the props:
the text, the subject (from the same messages), dates (`formatDateTime` with the locale) and
the document's `lang` follow it. A template that shows a time also takes the recipient's
`timeZone`, names the zone ([Which time zone](#which-time-zone)), and takes their `timeFormat`
([Which time format](#which-time-format)). The text lives in the `emails` catalogue, one group per template
(`emails.invitation.subject`, `.heading`, ...), and templates read it with
`translator(locale, 'emails.<name>')`, so they render outside Next.js too (scripts, background jobs);
see [Emails](i18n.md#emails). Templates share the frame and building blocks in
`src/components/email/`:

- `EmailLayout`: the logo, the white card and a footer that says why the email was sent and who
  sent it (`emails.layout.sentBy`, "Sent by" and the staff's name, linked to the app), with
  `<html lang>` set to the locale. Once the staff have a name of their own (`poweredByShown`), a
  last small line says "Powered by Adiutor" (`emails.layout.poweredBy`), without a link, in the
  plain text too
- `EmailButton`, `EmailHeading`, `EmailParagraph`, `EmailNote`, `EmailCode` (a one-time code in
  a monospace box) and `LinkFallback`
- `RoleSummary`, which names the role and what it can do from the `roles` catalogue
- `EmailMarkdown`, which shows a request's description or reply formatted, from the tree the
  request's page renders, so the rules for what someone else wrote hold in an email too (see
  [Text people write](security-measures.md#text-people-write)): headings below the email's own,
  lists, tables (in columns in the email's plain text), quotes and code without colours, images
  as links, the people it mentions by name, every space as written (no-break spaces from the
  tree, and `white-space: pre-wrap` on code in a sentence; see
  [Requests](requests.md#text)), and the plain text for a text stored as plain text or too costly
  to format. Given the email's `appUrl`, it shows a link to one of the staff's pages as
  its text, as the page does, also in such a plain text (`staffLinksAsLabels`); an internal note,
  for the staff only, gets none and keeps them
- the fonts in `theme.ts` (`fontFamily`, `monoFontFamily`): the device's own, not the Inter and
  JetBrains Mono the app ships, because many email clients block or strip web fonts
- the colours, which are the brand colours a staff Admin chose (decision 0049). `theme.ts` has
  `EmailColours`, `DEFAULT_EMAIL_COLOURS` (the app's light theme, which is what an email has when
  nothing was chosen) and `emailColoursOf` (the light palette of `derivePalette`; emails have no
  dark mode). A template works its colours out once, `const colours = emailColours(brand)`
  (`theme.ts`), and passes them to every block as the required `colours` prop (`EmailButton`,
  `EmailCode`, `EmailHeading`, `EmailMarkdown`, ...); `EmailLayout` takes `brand` itself. Nothing in
  an email is a fixed colour, and the styles that use colours are functions of them
  (`paragraph(colours)`, `small(colours)`). There is no React context or hook: emails are bundled
  into server code (the jobs and the instrumentation), where React has none, and ESLint refuses
  them in `src/emails` and `src/components/email`

Every send passes `brand` in the template's props (`EmailBaseProps.brand`, an `EmailBrand`: the
colours, `name`, the staff's name, which the email's text shows instead of "Adiutor", decision
0050, and `logo`, the logo a staff Admin uploaded, decision 0052): `loadEmailBrand(db)` in
`src/server/branding/email-brand.ts` reads the saved colours, the staff's name and the logo when
the email is built and falls back to Adiutor's own when they can't be read, so a mail still goes
out. A job that sends several emails
in a run loads it once. The Better Auth callbacks in `src/lib/auth.ts` import it next to their
template, inside the callback. An invitation's `renderEmail(brand)` takes it, so it's rendered after
the transaction commits. The template preview has no `brand`, so it shows the defaults.

### The staff's name

No email names Adiutor in its text ([decision 0050](decisions/0050-the-staffs-name-instead-of-adiutor.md)): every message that names the service takes the staff's name as
its `{staff}` argument, from `emailName(brand)` (`theme.ts`; Adiutor's own without a brand, as in
the preview and before setup names the staff), in the template and in its builder's subject. The
logo's alt text is the name too. The one exception is the footer's "Powered by Adiutor", shown
only once the name isn't Adiutor's own: with the name left as "Adiutor", an email reads as it
always did, without that line. A template never takes the name as a prop of its own (the welcome
email and the security notices once did): `brand` is the one source.

The name may be a team's ("Acme Support", "The Service Desk"), so the messages are written to read
right with any name, in every language:

- nothing right before the name: no article and no possessive. "Your account on {staff}", never
  "your {staff} account" or "an {staff} account"; in Dutch "je account bij {staff}", never "je
  {staff}-account"; in Spanish "tu cuenta en {staff}", never "tu cuenta de {staff}"
- the name is never part of a compound ("{staff} staff", "{staff}-wachtwoord") or a possessive
  ("{staff}’s"), and is never translated or declined
- it appears once in a sentence: a staff member who signed in as someone is "{name} from {staff}"
  and "signed in as you", without "to {staff}" after it
- what the software does itself has no name as the one who did it: a webhook "was turned off
  automatically", not "{staff} turned it off", which would read as if someone on the staff had

An invitation can be to the staff itself, whose name is then the company's as well, so the
invitation emails (`invitation`, `invitationReminder`, `inviteLinkConfirmation`, `alreadyMember`,
`alreadyInvited`) take a `target` prop (`InviteTarget`: `company` or `staff`) and their messages
choose a sentence with `{target, select, staff {…} other {…}}`: "join Acme Support as Manager"
for the staff, "join Beta on Acme Support as Client" for a company, never "join Acme Support on
Acme Support". `createInvitationRecord` passes `staff` for an invitation without a company, and
so does the reminder job (`invitation-reminders`), which names the staff by the brand's name where
it needs the staff's name for a company's.

The staff's name never stands in for a person either. When whoever sent an invitation or added
someone to a company has no account any more by the time the email goes out, the reminder
(`inviterName`) and the "added to a company" email (`adderName`) get `null`, and their messages
choose a sentence that names nobody (`{by, select, none {…} other {…}}`): "You're invited to join
Acme Support as Manager", "You were added to Beta on Acme Support as Client".

`security-notice.tsx` is one template with a wording per kind (`SECURITY_NOTICE_KINDS`): a changed or
added password, two-step verification, backup codes, passkeys and connected GitHub, Google or Microsoft accounts,
an MFA reset, signing out everywhere, deactivating, reactivating and deleting an account, staff role
changes, a changed company role and a removal from a company, the pauses after too many wrong
passwords (`password_sign_in_paused`) or codes (`two_factor_locked`), a staff member signing in
as the recipient (`impersonation_started`), and an access token made, or one revoked by a staff Admin
(`api_token_created`, `api_token_revoked`, see [API](api.md)), and an app connected, or disconnected by a
staff Admin, by an Admin of the company it belongs to, or because a token of it was used twice
(`app_connected`, `app_disconnected`, `app_disconnected_by_company`, `app_token_reused`). Each kind's subject, heading
and text are ICU messages in `emails.securityNotice.<kind>`, and the footer and the advice for when
it wasn't them are `select`s on the kind (`reason`, `ifNotYou`). The advice follows who can have
made the change: one the recipient can make themself ends with what to do if it wasn't them (reset
the password), one only an administrator makes (deactivating or reactivating the account, signing
it out everywhere, a staff or company role, a removal from a company) says to contact the
administrator if it wasn't expected, and a reset of two-step verification says to do so right away
and to change the password. Most are queued (the
`security-notice` job, see [Security emails](authentication.md#security-emails)), and the job reads
the names when it sends them, from the IDs it was queued with: `{provider}` from the provider ID,
`{role}` (named in the recipient's language), `{company}` from the company and `{name}` from the staff
member; `{staff}` is the brand's name, as in every email. The notice to a deleted account,
sent straight away (`sendAccountDeletedNotice`), names none of them. Each has a stand-in ("A provider", "a new role",
"your company", "A staff member") when it's missing, and `{minutes}` is how long signing
in as someone lasts (`IMPERSONATION_MINUTES`). Both build the email the same way
(`buildSecurityNotice` in `src/server/auth/security-notice-email.ts`). The email names the device
and IP address only for changes the recipient made themselves (see
[Security emails](authentication.md#security-emails)). Every kind
links to the Security page except `account_deactivated` and `account_deleted`, whose recipients
can't use it. `impersonation_started` links to its Sign-in card (`#sign-in`,
`NOTICE_SECTIONS`), where the user can turn it off, as the email says, and the access tokens'
kinds to the "Access tokens" card (`#access-tokens`).

## Which language

An email is written in its recipient's language: the one they saved (`user.locale`) while Adiutor
offers it; for someone on Default (none saved), someone whose language is turned off, or someone
without an account, Adiutor's default language (the `staff.default_locale` setting); failing that
(before setup), English (US). A language that's turned off counts as none everywhere below, an
invitation's too ([Offered languages](i18n.md#offered-languages)). `recipientLocale`
(`src/server/recipient-locale.ts`) is that rule. The language of whoever caused the email doesn't
count: a staff Admin browsing in Dutch doesn't send a user on Default a Dutch notice. Only emails
someone asks for themselves follow the language their browser shows: an invite link's confirmation
(`requesterLocale`, which reads `ServiceContext.requestLocale`), and, for an account on Default,
the sign-in link, password reset and verification (`emailLocale` in `src/lib/auth.ts`: the language
cookie, else Adiutor's default).

| Email                                                                                        | Language                                                                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in link, password reset, verification, code                                             | The user's, else the request's (`emailLocale` in `src/lib/auth.ts`; the sign-in link works it out before the lookup that runs after the response) |
| Security notices                                                                             | The recipient's, looked up by ID or address; a deleted account's is read before the deletion and passed in (`locale`)                             |
| Invitation, its resends and its reminder                                                     | The invitation's (`invitation.locale`), or the invitee's own when they have an account with a saved language                                      |
| Invite-link confirmation, "already invited"                                                  | The language of whoever opened the link, which the invitation it turns into keeps                                                                 |
| "Already a member", added to a company, staff Admin, job keeps failing, news about a request | Each recipient's own                                                                                                                              |
| Welcome (Add user)                                                                           | The language given for the new user, which is saved as theirs; for Default, Adiutor's default language                                            |

`invitation.locale` (NOT NULL, `en-US` by default) is chosen when the invitation is sent: the
invitation services (`inviteByEmail`, `inviteManyByEmail`, `registerCompany`, `createSentInvitation`)
take an optional `locale` (one that's offered: they refuse another), by default Adiutor's default
language, and a resend keeps the invitation's language. `registerUser` takes an optional `locale` too; without one the new account
is on Default. The forms ask for it (**Email language**): Add user and Add company
start on Default (no `locale`), the invite dialog on the sender's language.
Scripts and background jobs have no request: their emails use the recipient's or the invitation's
language, else Adiutor's default language (`pnpm db:seed` sends its invitations in English (US)).

## Which time zone

An email that shows a time (a security notice's "When", an invitation reminder's expiry) shows it in
its recipient's zone and names the zone ("Oct 23, 2026, 16:05 CEST"), since the reader may be
elsewhere by then: the zone they saved (`user.time_zone`); for an invitation to someone without one,
the zone of whoever sent it (`invitation.time_zone`, the sender's zone when it was sent, or the link
creator's for an invite link); else Adiutor's default zone (the `staff.default_time_zone` setting, UTC
until it's chosen). `recipientTimeZone` (`src/server/recipient-time-zone.ts`) is that rule; an
invitation nobody sent (setup, the seeds) has no zone of its own.

| Email               | Time zone                                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| Security notices    | The recipient's, looked up by ID; a deleted account's is read before the deletion and passed in             |
| Invitation reminder | The invitee's own when they have an account with a zone, else the invitation's (its sender's), else default |

## Which time format

The same emails, and the one about a held mail, write their times on the recipient's clock: the one
they chose (`user.time_format`), else the default time format (the `staff.default_time_format`
setting, 24-hour until it's changed; Automatic follows the language the email is in).
`recipientTimeFormat` (`src/server/recipient-time-format.ts`) is that rule. The choice of whoever
caused the email never counts, so an invitation to someone without an account uses the default. A
deleted account's choice is read before the deletion and passed in, like its zone.

## Logo

Emails link the logo instead of attaching it (`emailLogo` in `EmailLayout`): the one a staff
Admin uploaded at `{app URL}/branding/logo?v=<id>`, a PNG Adiutor drew, shown 32 pixels high and
at most 200 wide ([decision 0052](decisions/0052-the-staffs-logo-and-the-icon-made-from-it.md)),
or Adiutor's `{app URL}/brand/logo.png` in its 140×32 box. The address is public, as mail clients
fetch it without a session, and changes with every upload. Clients that block remote images show
the alt text, the staff's name (`emails.layout.logoAlt`), instead. `src/emails/static/logo.png` is
a copy of Adiutor's for the template preview.

## Previewing and seeing sent emails

- **Preview templates:** `pnpm email:dev` opens React Email's preview at <http://localhost:3001>.
  It lists every template with its example data and reloads as you edit.
- **See sent emails:** `pnpm services:up` also starts [Mailpit](https://mailpit.axllent.org). It
  catches everything sent to `SMTP_URL=smtp://localhost:1025` (the default in `.env.example`) and shows
  it at <http://localhost:8025>: HTML, plain text, source, links and an HTML compatibility check.
  Nothing is delivered to real inboxes. Mailpit is a development tool only; the app has no special
  code for it.

## How emails leave the app

In `src/lib/email.ts`, in order:

- `EMAIL_OUTBOX_DIR` set: written there as JSON (the end-to-end tests read them)
- `SMTP_URL` set: sent through the mail server the server's environment names (Mailpit in
  development, your provider in production), which the Mail server row of Settings then only
  shows
- otherwise the mail server saved as the Mail server on Settings › General
  (`email.smtp`, its password encrypted with the auth secret and decrypted here; see
  [Email](https://docs.adiutor.dev/self-hosting/email/) in the guide). It's read on each send, and its transport is kept
  while the setting stays the same, so a save takes effect at once, also in the background jobs.
  Only this case loads the settings (through `import()`), so `SMTP_URL` alone works as before

Over SMTP the sender is `EMAIL_FROM` when it's set, else the one saved with the mail server, else
`Adiutor <no-reply@adiutor.dev>` (`DEFAULT_EMAIL_FROM` in `src/lib/smtp.ts`). A whole send takes
at most 15 seconds (`SEND_TIMEOUT_MS` in
`src/lib/email-limits.ts`, counted from the call, so waiting for a free connection counts): after
that it fails like any other send,
so a mail server that hangs fails one email (which a queued job tries again) instead of holding a
request or the background jobs' tick until the platform stops it; the tick's own deadline is
worked out from it (see [the limits](jobs.md#failures)). The mail server may still accept an
email after its send was given up, so a job that tries again can send it twice. Each step also has
a limit (`SMTP_TIMEOUTS`: 10 seconds to connect, 10 for the greeting, 20 of silence, instead of
nodemailer's minutes), which closes the connection of a send that was given up; settings in
`SMTP_URL` still win. Without any mail server:

- with `NODE_ENV` set to `development` or `test`: the plain text is printed to the server console
- anywhere else (production, or a script without `NODE_ENV`): sending fails, so links
  never end up in logs. A production server in that state says so in its log when it starts
  (`src/server/email-check.ts`, run by `register` in `src/instrumentation.ts`), so it isn't found
  out only when someone's sign-in link doesn't arrive
- `EMAIL_OUTBOX_DIR` is refused in production unless `E2E_TESTS=1` (the end-to-end tests)

`sendThrough` sends one email through a given mail server rather than the one in use, on a
connection of its own that it closes afterwards, with the same time limits: the Mail server's dialog tries a
mail server with it before saving, and tells every staff Admin of a change through the server
it replaced (see [Email](https://docs.adiutor.dev/self-hosting/email/) in the guide). With an outbox, it writes there too.

An email can name its own `Message-ID` (`Email.messageId`) and the thread it belongs to
(`Email.thread`), which goes out as its `In-Reply-To` and `References`, so mail apps show the emails
of one thread together. Every email about a request does both (`newMessageId` and
`requestThreadId` in `src/lib/email-ids.ts`): a new ID for each email, and one thread per request,
`<request.<id>@host>` on the app's host, made from IDs only. An email with a reply address (below)
names its token as its ID instead (`replyMessageId`), so a reply to the plain reply address is still
found by the message it answers. An email about a request is also marked as sent by a machine
(`Email.automatic`: `Auto-Submitted: auto-generated` and Exchange's `X-Auto-Response-Suppress: OOF,
AutoReply`), so an out-of-office reply doesn't answer it, which would reach the request as the
person's reply; delivery reports still come. The outbox's JSON carries all of these, and the reply
address (`replyTo`).

A failed send is logged with `sendFailureOf` (also in `src/lib/email.ts`): only nodemailer's error code
and the SMTP reply code, never the error itself, because a mail server's refusal can quote the
address.

## Incoming mail

People can answer the emails about requests by replying to them, and raise a request by writing to
the support address, once they confirm it ([raising by email](#raising-by-email)). The mails are
read from one mailbox over IMAP, which a staff Admin sets as Incoming mail on Settings › General
(`email.imap`, `src/server/incoming-mail/settings.ts`), unless the server's environment names it:
`IMAP_URL` (`imaps://user:password@host:993`, or `imap://…?requireTLS=true` for STARTTLS) together
with `EMAIL_REPLY_ADDRESS`, the address the replies go to. Either one alone is refused when the
server starts, and so is an `IMAP_URL` without a user and password; in production it must use TLS,
except to a server on this computer (`isProductionImapUrl` in `src/lib/env-schema.ts`).

It works like the mail server: staff Admins only, with their second step from the last
15 minutes, the password sealed (`sealSecret`) and kept only for the server, port, security and
username it was saved for (`secretToSave`), and a test before saving (`tryImapMailbox` in
`src/server/incoming-mail/imap-mailbox.ts`, through `checkBeforeSaving`): a login that also creates
the `Processed` folder read mails move to, within 20 seconds, its failure named by its kind only
(`imapFailureOf` in `src/lib/incoming-mail/`). The tries are limited per staff Admin
(`imapTestsPerUser`). **Turn off** removes the saved mailbox. Saving and turning off are in the audit
log (`incoming_mail_changed`, with the host and port, the reply address and whether it changed;
`incoming_mail_removed`) and queue the email `incoming-mail-changed` to every active staff Admin, the
one who made the change too, in the change's transaction: it goes through the mail server in use,
which the change doesn't touch. It names the address replies go to and says so when it changed, so a
change of only the reply address, which keeps the saved password, can't pass for none. Whether it
changed is decided against the mailbox as it was under the setting's lock (what `writeSettings`
returns), and the email reads both from the change's audit event when it's sent (the job holds only
the event's ID, `auditEventId`), so two quick changes each name their own address.

While incoming mail is set up (`activeReplyAddress`), each email about a request that its reader
may answer gets a reply address of its own: the reply address with a token after a plus
(`support+<token>@adiutor.dev`, `replyAddressFor` in `src/lib/incoming-mail/`), as its `Reply-To`
(`Email.replyTo`). The token is 128 random bits as 32 lowercase hex characters, since some mail
servers lower-case an address; only its SHA-256 hash is stored, in `request_reply_address`, with
the person, the request and whether a reply becomes an internal note, for 30 days
(`createReplyAddress` in `src/server/requests/reply-addresses.ts`; the hourly
`expired-sign-in-data` job deletes it 30 days after). It ends sooner, refused as expired from then,
whenever the person's request links do (`forgetSecondStepSkips`: signing out everywhere or one
device, a password change or reset, an MFA change, a staff Admin's sign-out, MFA reset or
deactivation), and every reply address ends when incoming mail is turned off
(`endAllReplyAddresses`), so turning it on again brings none back. That's turning it off in Settings: removing `IMAP_URL` from the environment ends none, and the addresses younger than 30 days
work again once it's back. What a reply becomes is `emailReplyAs` in
`src/lib/requests/rules.ts`: a reply for whoever may contribute, or, for an email that shows an
internal note (or a mention in one), a note for the staff who write notes, and nothing (no reply
address) for anyone else. Such an email opens with the marker line
(`##- Reply above this line to answer -##`, `replyMarkerLine`), above the logo so it's the first line
of the plain text, its ends the same in every language, and says what a reply becomes instead of
that replies aren't read.

The mailbox is opened with `openActiveMailbox` (`src/server/incoming-mail/mailbox.ts`), only while
incoming mail is set up: the folder of `.eml` files `EMAIL_INBOX_DIR` names in the automated tests
(refused in production unless `E2E_TESTS=1`, as the outbox is), else the environment's or the saved
mailbox over IMAP (`openImapMailbox`: it signs in, makes sure `Processed` exists, also on a server
that refuses to create an existing folder without saying so, and opens the inbox; each step has 15
seconds, `IMAP_STEP_TIMEOUT_MS`, never past the end the job gives it, and signing out 2). The 20
oldest mails are listed (`MAILS_PER_RUN`). Of each, its first 64 KB is read first (`MAIL_HEAD_BYTES`),
and only a mail that no machine sent whose headers there name a reply address that exists, or,
naming none, whose one sender is an account that may raise by email (`needsWholeMail`), or whose headers run past those 64 KB (`headerEndsWithin`: long trace headers
can push the address further), is read whole, up to 25 MB (`MAIL_MAX_BYTES`; of a larger one only
those 64 KB): any other mail to the plain address, spam included, never costs more than its start. Every mail is then
moved to `Processed`. Each try at a mail is counted before it's read (`incoming_mail_attempt`, by a
hash of the server, user, UIDVALIDITY and UID, `mail-attempts.ts`) and forgotten once it's moved; a
mail tried 3 times without being moved (`MAX_MAIL_ATTEMPTS`: its download runs out of time, or taking
it fails every time) is moved to `Processed` unread at the next try, counted as `unreadable` in the
run's summary, so it never holds up the mails behind it. Three tries take about 3 minutes, so a mail
server or database that fails for longer sets aside a real reply unread, without a notice to its
person: accepted, so one mail never stops the rest for long (decision 0072). The daily `retention`
job deletes counts left for a mail someone took out of the mailbox after 7 days. `readMail` parses a mail with mailparser, which skips image links in
the HTML, parsing attached mails (they stay files) and checksums, and turns no HTML of over 2,000,000
characters into text: the email it answers
directly (its `In-Reply-To`, else the newest of its `References`, never older ones, which a forwarded
or copied mail carries along), its sender when it has one `From` line naming one address, the
addresses it went to, the headers that say a machine sent it (`isAutomaticMail` in
`src/lib/incoming-mail/`: an auto-reply, a bounce, a list's mail or a report) its text, the
plain-text part or the HTML as text, and its files, the first 50 (`MAX_MAIL_FILES`; `isReplyFile` in
`mail-files.ts`): every part with a name, an attached file or an image the HTML shows above the
marker line (a photo, a pasted screenshot), but never an image the HTML first shows only below it,
in the quoted email (Outlook copies the email's images into a reply), or in a signature the mail
app marks (Gmail's and Thunderbird's class, Outlook's `id` or bookmark; Apple Mail marks none), a
part that signs or encrypts the mail (S/MIME, PGP), or a part without a name. Where the HTML shows
each image is read in one pass over it (`mailHtmlImages`), however many parts the mail has. The reply address it answers is the token in an address it went
to, or in the `Message-ID` it answers (`replyTokenOf`). `cutReply` keeps what stands above the marker,
without the line the mail app wrote above its quote ("On … wrote:" in English, Dutch, Spanish, German
and French; Outlook's block of headers, known by its own field names, with the line it draws above it; or,
right above a quote, a short paragraph that ends in a colon and names its author's address in angle
brackets and a date or time) and a signature, or, when nothing stands
above a quoted marker, the lines outside the quote. A mail without a marker or a quote is kept whole.
It looks at the last lines above each quote only, once each, and never matches a line of over 1,000
characters (`HEADER_LINE_MAX`) against its patterns, so cutting stays linear in the mail's length;
a text of over 1,000,000 characters isn't cut at all (`MAIL_TEXT_MAX_LENGTH` in `mail-text.ts`). `literalMarkdown` writes it as Markdown that shows it as written: a backslash
before each ASCII punctuation mark, its line breaks kept, the spaces a line starts with left out,
and whole `http` and `https` addresses linked as `<https://…>`, so nothing in a mail becomes
formatting, HTML or a mention.

The `incoming-mail` job (`readIncomingMail` in `src/server/incoming-mail/read-incoming-mail.ts`)
does this at every tick, at most once a minute, last of the scheduled jobs, starting no mail past its
deadline and done with the mailbox one step's limit after it at most (a mail taken with less than a
second of that left is moved by the next run, which finds it taken before); a mail it couldn't take for a
fault of Adiutor's stays in the inbox for the next run, and a failure of the mailbox is named by its
kind only. Each mail goes through `takeMail` (`take-mail.ts`; why in
[decision 0072](decisions/0072-replies-by-email-act-as-their-person.md)). It's **set aside** without
a word, and moved, when a machine sent it, it has no working token and isn't held to raise a
request (below), it was taken before (a row in
`incoming_mail` for the hash of its reply address and its `Message-ID`, or the whole mail), or the
account is deactivated or gone. It's **refused** when its one `From` address isn't the account's
(compared without case), the reply address expired (expired ones are kept 30 days more for this,
`EXPIRED_REPLY_ADDRESS_DAYS`), it's over 25 MB (only its first 64 KB is read then,
`MAIL_HEAD_BYTES`, for its headers), nothing stands above the marker
(`onlyFiles` when the mail has files: a reply needs text, as on the page), the text is longer than a
reply may be (or too long to look through), the reply holds the email's links that sign its reader
in or answer a solution (`holdsEmailLinks`: a mail app that doesn't quote can leave the email in the
reply, which everyone on the request would see; it finds them written out, percent-encoded or as
Proofpoint's older link checker rewrites them, never a link a mail gateway turned into an ID of its
own), the person's role needs MFA they haven't set up,
they may no longer reply or the request's company is deactivated, or they replied too often (the
reply rate limit). Else it's
**added** as the person, without a session, with `replyToRequest`, or `addNote` for a note address,
marked `via: 'email'`, with its files. They're uploaded only once the service's own checks pass
(who may write it and the reply limit, through its `uploadFiles` step), so a refused reply uploads
nothing: one after another, as the person with `uploadAttachment`, so every check of an upload on
the page holds (attaching on, the name and type, empty, the size, the bytes, the hourly and daily
limits), up to the 10 a text may have; one it refuses is left out and the reply added without it,
while `forbidden` (they may write on no request) refuses the mail. The uploads are claimed in the
reply's transaction (`claimAttachments`); when the reply isn't stored after them (a refusal inside
its transaction, a fault, or another run that added it meanwhile), they're discarded
(`discardUploads`): their files, previews and rows. The hits they counted against the hourly limit
stay, as for an upload the page never sent, so a mail that keeps failing can't upload without
limit; only another run's reply gives them back, as it counted its own (the `attachment-files` job
purges what a failed discard leaves). The placeholders a
mail app writes in the text for the images it took (`[image: …]`, `[cid:…]`, U+FFFC) are taken out
of it (`withoutImagePlaceholders`); the services' `onStored` writes the `incoming_mail` row in the same
transaction, so a mail read twice is added once. When files were left out of it, the row keeps
their names and why (`left_out`: the first 20, `MAX_LEFT_OUT_NAMES`, and how many more, `leftOutFiles`)
and the same transaction queues the `reply-notice` email that names them, its payload holding the
row's ID, never a name; the job clears them once the email is sent, and keeps none past the hourly
limit of notices. A refusal writes its row and queues the
`reply-notice` email (`queueReplyNotice` in `reply-notices.ts`) in one transaction: to the account's
own address only, never the address the mail came from, at most ten an hour per person
(`replyNoticesPerUser`, past which it's left out), naming the request by its number and why, with a
link to the request unless they may no longer reply or its company is deactivated
(`refusalLinksToRequest`), never quoting the mail, and marked `Auto-Submitted: auto-replied` (with
Exchange's `X-Auto-Response-Suppress`, `Email.autoReplied`), so an out-of-office reply doesn't
answer it. It's read again when it's sent
(`readReplyNotice`): nothing for a deactivated or deleted account, a deleted request, or names of
files that were cleared (the email went already). The
`retention` job deletes `incoming_mail` rows after 60 days (`INCOMING_MAIL_RETENTION_DAYS`: as long
as a mail to its reply address is read at all, so one sent again is still known).

### Raising by email

A mail without a working token is **held** instead of set aside when no machine sent it and its one
`From` address is an active account's own (compared without case) that may raise requests in an
active company: an Admin or Client, never the staff (`mailHolder` in `hold-mail.ts`; why in
[decision 0075](decisions/0075-requests-raised-by-email-wait-for-a-click.md)). Nothing is raised
yet. At most ten are held an hour per person (`heldMailsPerUser`; past that a mail is set aside).
`holdMail` keeps it in three steps, as an upload is stored, so no file is ever in the storage
without a row. A first transaction writes its `held_mail` row, unfinished (`held_at` empty): the
person, the title (`heldTitle`: its subject cleaned, else its text's first line, at most 150
characters), its text read as a reply's (`mailTextOf` in `mail-text.ts`) or, when it can't be a
request as it is, why (`problem`: `tooBig`, `empty`, `tooLong` or `holdsEmail`, and then no files),
the files left out, and 7 days to confirm it (`HELD_MAIL_DAYS`). Its files aren't uploads yet: each
that passes the checks that need no reading (attaching on, its type, not empty, its size, at most 10) gets a `held_mail_file` row (its name, size and place), no more bytes of a person's held files
in 24 hours than they may upload (`DAILY_UPLOAD_BYTES`; the rest are left out as `limit`). Then the
files are written to the storage, each under `heldFileKey(<row ID>)` (`mails/…`). A second
transaction writes its `incoming_mail` row (outcome `held`, by a hash of the person and its
`Message-ID`, so a mail read again is held once), marks the held mail held (`held_at`) and queues
the `held-mail` job. A step that fails deletes the files written so far and the held mail
(`discardUnfinished`), and the mail is tried again; a second run that read the same mail finds its
`incoming_mail` row taken, deletes its own the same way and ignores the mail. What a run that stops
midway leaves, the hourly jobs delete after an hour (below). The `held-mail` job emails the
account's own address (`heldMailEmail`): it makes the link's token only then (`heldMailEmailFor`:
256 bits, only its hash stored, a later email replacing the link), names the support address and
when the mail came, never the mail, links to `/mail/<token>` (`heldMailPath`), and is marked
`Auto-Submitted: auto-replied`; it's skipped while incoming mail is off, for a mail that was never
held, or once the mail was confirmed or expired or its person can no longer raise by email. Like a reply address, the link
ends with the person's sign-in links (`forgetSecondStepSkips`) and when incoming mail is turned off
(`endAllReplyAddresses`).

The page `/mail/<token>` (`src/app/mail/[token]/`, in `PUBLIC_PATHS`) reads the held mail with
`readHeldMail` (`held-mails.ts`) and changes nothing. It shows the mail as it will be raised, which
company to raise it in for someone at more than one, and the button; or why it can't be raised: an
unknown, expired or used link, the person's account or company deactivated or their role no longer
raising there (`unavailable`), a role that must set up MFA first (`needsMfa`), or the mail's
`problem`. An unknown token counts against the visitor's IP address (`heldMailLinkMissesPerIp`). The
button calls `confirmHeldMail`, which raises the request with `raiseRequest` as the person
(`loadActor`, no session), `via: 'email'`, in the type `emailRequestType` gives (Settings ›
Requests, `requests.email_type`; the first active type while none is chosen or it's archived),
without the company's custom fields, required ones too, which its person or the staff fill in on the
request. The held files are uploaded then, as the person with `uploadAttachment` (the service's `uploadFiles`
step, once its own checks pass), so every rule of an upload holds; a file refused then, or missing
from the storage (`lost`), is left out and named on the page. The service's `onStored` marks the
held mail used, with the request it became, and clears its title and text, in the request's
transaction, so a second press raises nothing, and the uploads of a press that didn't raise are discarded (`discardUploads`). A press refused although the link could still be confirmed (the company chosen was deactivated meanwhile, or the type archived as it was raised) raises nothing and says so on the page (`errors.heldMail.changed`), instead of offering the mail again without a word. Its held
files are deleted once it's used. The hourly `attachment-files` job deletes the held files of mails
that are used, expired or deleted, or left unfinished for an hour, and the `expired-sign-in-data`
job clears the title and text of mails whose link expired or ended, and deletes held mails 30 days
after they're used or expire (`KEPT_HELD_MAIL_DAYS`), and an unfinished one after an hour. Deleting the
request a held mail became, or was added to, ends it sooner: the held mail goes with the request
([decision 0099](decisions/0099-permanent-deletion.md)), and its files with the job above.

A held mail whose subject names a request becomes a reply to it instead. `holdMail` reads the first
number written with the staff's prefix in any case and standing on its own (`subjectRequestNumber`
in `src/lib/incoming-mail/held-mail.ts`: `Re: AD-1234 printer`), and holds the mail as `kind:
'reply'` with that `request_id` when its person may reply to the request now (`replyableRequest` in
`src/server/requests/reply.ts`: `requestToChange` with `requests:contribute`, so another company's
request, an internal one, a deactivated company's or a missing one counts as none). Otherwise it's
held as a new request, with the subject as its title, and nothing tells whether that number exists.
The email names the request by its number (`reference`, "Add your mail to AD-1234?"), and is
skipped once its person can no longer reply there. The page shows the request and the reply, and
the button adds it with `replyToRequest` as the person, `via: 'email'`, with the same `uploadFiles`
and `onStored` steps, marking the held mail used without a `raised_request_id`. The page names the
request (`target`) only while its person may reply there: once it was added, and for an expired
link or a mail with a `problem` while they still may, linking to the request's page to reply there
instead.

imapflow runs with its own logger off (its lines would hold addresses and the server's replies),
without IDLE, and with a time limit on every step (`IMAP_TIMEOUTS`: 10 seconds to connect, 10 for the
greeting, 20 of silence).

Services render and send an email only once their transaction has committed, never while it holds
its locks: a refused or rolled-back change sends nothing, and nothing waits on those locks while
React renders. Invitations return a `renderEmail` function for that (`createInvitationRecord` in
`src/server/people/invitations/record.ts`), which the caller calls next to `ctx.sendEmail`.
