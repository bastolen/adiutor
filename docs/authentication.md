# Sign-in and accounts

How people sign in, how sessions work, and what users manage on their account pages. Second
steps are in [Multi-factor authentication](mfa.md), the protections around sign-in in
[Security measures](security-measures.md). Back to the [documentation](README.md).

## Sign-in methods

On `/auth`: email and password, passkey, magic link, and the OAuth providers
in `OAUTH_PROVIDERS` (`src/lib/sign-in/oauth-providers.ts`: GitHub, Google and Microsoft), each shown while it's
on: its credentials are in the server's environment, or a staff Admin saved them in Settings
(`src/server/auth/providers.ts`, read for each request;
[decision 0096](decisions/0096-sign-in-providers-in-settings.md)). Saved passkeys are also offered in the browser's
suggestions for the email field. The method used last in that browser is marked "Last used" (Better
Auth's `lastLoginMethod` plugin, a cookie only). OAuth callback URLs are
`<BETTER_AUTH_URL>/api/auth/callback/<provider ID>`, e.g. `.../callback/github`. Adding a provider
is listed in the file comment of `src/lib/sign-in/oauth-providers.ts`. Besides the code it names,
three config files list providers by hand: `playwright.config.ts` (the `webServer` env blanks
their credentials, so a developer's `.env` doesn't change the end-to-end runs), `vitest.config.mts`
(the integration env, for a provider that can prove MFA) and `eslint.config.mjs`
(`providerIdSyntax`, which flags provider IDs compared inline).

Someone who opens `/auth` while signed in goes on to the page asked for (`callbackURL`, when it's
a page of the app: on the site and not under `/api`) or the dashboard (`signedInPath` in
`src/lib/redirect.ts`): switching accounts means signing out first. A deactivated account counts
as signed out and gets the form.

Signing in with a password, a passkey or the code step loads that page afresh (`loadFresh` in
`src/components/ui/load-fresh.ts`), never as a navigation within the app: Next keeps the last few
pages alive with what's in their fields, so a session that ended without signing out (it expired,
or was signed out elsewhere) would otherwise leave the previous person's pages for the next one.
Email links and providers come back with a full load anyway. The browser's other tabs load their
own page afresh too (`loadFresh` with `everyTab`, see
[Signing in as a user](#signing-in-as-a-user) for how), so a sign-in page open in another tab goes
on, signed in. Email links and providers come back through a redirect, after which no code of the
page that started them runs, so the server leaves the next page a cookie instead
(`ACTING_AS_CHANGED_COOKIE` in `src/lib/sign-in/auth-cookies.ts`, set by `afterAuthRequest`): only
`1`, for 5 minutes, readable in the browser. The page that loads with it removes it and tells the
other tabs (`ReloadWhenActingAsChanges`). It's set only when the browser acts as someone else now
(it had no session, or someone else's: `replacePreviousSession`), not when the same user confirms
again, e.g. with GitHub on the step-up page. Server actions that sign someone in or out and then
redirect (setup, creating an account from an invitation, and joining with an invite link when that
ends the session) leave the same cookie (`markActingAsChanged` in
`src/server/auth/acting-as-changed.ts`): their redirect is a navigation within the app, so when it
reaches a page with the cookie, that tab loads afresh too, and so do the others. Their forms keep
working before JavaScript has loaded.

## Email links

A magic link email opens a confirmation page (`/auth/email-link`, `src/lib/sign-in/email-link.ts`); only
its "Continue signing in" button uses the link, so business mail scanners that open links to check
them don't use it up or get a session
([decision 0041](decisions/0041-email-links-continue-by-post.md)). The button is a form `POST` to
Better Auth's link address (`/api/auth/magic-link/verify`), an endpoint of the app's own plugin
(`src/lib/sign-in/email-link-plugin.ts`) that uses the link with Better Auth's own handler, so the
link is used up, the session created and the sign-in recorded as Better Auth always did, and
answers with a 303, so the browser opens the next page with a `GET`. The guards take a `POST` for
that Continue only when the page sent it (`confirmSignInLinkFirst` in
`src/server/auth/auth-guards/`, with the request link's rule, `isOwnPagePost` in
`src/lib/request/own-page-post.ts`: `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: navigate` and
`Sec-Fetch-Dest: document`, or, from a browser that sends none of them, an `Origin` that is exactly
the site's). It needn't say a person clicked, which Safari and every browser on an iPhone or iPad
never do, and the page sends the site's origin (`referrer: strict-origin`). Everything else goes to
the page first, unused: every `GET` of Better Auth's link, whatever its headers (an old email,
another site, a script, a browser that sends no Fetch Metadata, or a link to it written in a
request's text, which is a same-origin click on the request's page), and any other `POST`. So a
crafted link can't sign someone into another account without the page that names it. Unlike a
request link's page, this one never continues by itself: it always waits for the click. The page
names the account the link signs in to, looked up without using the link
(`getEmailLinkPreview` in `src/server/auth/email-links.ts`), so a link someone sent you for their own
account is easy to spot: its name, and its full address, which users can't choose or change
(anyone can give themselves someone else's name). That tells nobody more than the link already
does, since whoever has it can sign in with it. When someone else is signed in in that browser,
it says that continuing switches to the link's account (and points out when both have the same
name), which ends the other account's session there as signing out would. If the link stops
working before the click, Better Auth comes back to this page with the reason, not to the
sign-in page, which would send the browser on to the account still signed in. After a switch, the
browser's other tabs load their page afresh as the link's account (see
[Sign-in methods](#sign-in-methods)). When it's that
account already, Continue goes on without using the link. A link that
expired or was used says so straight away, and its "Go to sign in" keeps where the link would
have gone. The form only gets the link's token in the browser,
so a tool that only fetches the page finds no form that would use it.

A link's return addresses (`callbackURL`, `errorCallbackURL`, `newUserCallbackURL`) must be pages
of the app: never another site, and never an endpoint under `/api`. Otherwise a genuine link for
your own account could go on to `/api/auth/magic-link/verify` with someone else's token, which the
browser opens as part of the same click, signing you in to their account past the confirmation
page. The guards refuse such addresses when the link is asked for and again when it's used
(`isSafeAppRedirect`, see [Auth endpoints](security-measures.md#auth-endpoints)): a Continue
with one goes to the sign-in error page instead. The confirmation page only passes pages of the
app on (`getSafeRedirectPath`). The email goes to the
account's stored address, not the address as typed (the lookup ignores case).

## Links in emails about tasks

The link in an email about a task ([Emails about tasks](projects.md#emails-about-tasks), decision
[0091](decisions/0091-emails-about-tasks.md)) signs its recipient in as a request's does, with
the same rules (see below): `createTaskLink` in `src/server/auth/request-links.ts` stores a hash in
the same table, `request_sign_in_link`, with the task in `task_id` instead of `request_id` (a check
says that exactly one of the two is set), and the link goes to the same endpoint and the same
confirmation page, `/auth/request-link`, whose words follow the kind. What differs:

- **It signs in only while the person reads the task's project now.** The tasks decide that
  (`taskSignInTarget` in `src/server/tasks/sign-in-target.ts`; `src/server/auth` calls the tasks
  module for this one check and the tasks never import auth). A link to a task they can't read
  signs nobody in and tells nothing of the task, not even its number.
- **It opens the task at the comment the email is about.** The part of the history the comment
  needs (`?earlier=`) is worked out when the link is followed.
- **The session is a request link's** (`fromRequestLink`): it skips the step-up page, never counts
  as a confirmation or a fresh sign-in, and ends with the user's trusted devices
  (`forgetSecondStepSkips`). The `expired-sign-in-data` job deletes ended links of both kinds.

## Links in emails about requests

The links in an email about a request (see [Requests](requests.md#emails)) sign its recipient in
and open the request ([decision 0036](decisions/0036-sign-in-links-in-request-emails.md)). Each
email gets its own link, made by the job that sends it (`createRequestLink` in
`src/server/auth/request-links.ts`): a token whose SHA-256 hash is stored in
`request_sign_in_link`, with the person, the request and an end 14 days later
(`REQUEST_LINK_DAYS` in `src/lib/sign-in/request-link.ts`). The email says that its links sign
you in, and not to forward it.

The link goes straight to Better Auth's endpoint, `/api/auth/request-link/sign-in?token=…` (the
plugin in `src/lib/sign-in/request-link-plugin.ts`; the app decides in `followRequestLink`):

- **A person's click** (`Sec-Fetch-User: ?1`, `isPersonsClick`) on a link that can still be used,
  with nobody signed in in that browser, creates a session as Better Auth's own email link does,
  so every session hook runs, and sends the browser to the request with a full page load. The
  email's `#…` stays on the address over the redirect. Other tabs load afresh as after any sign-in
  (see [Sign-in methods](#sign-in-methods)). Clicking again, later or in another browser, signs in
  again while the link lasts; at most 10 times an hour per link
  (`requestLinkSignInsPerLink`), after which it goes to the sign-in page, returning to the
  request.
- **Signed in as that person already**, it opens the request without a new session.
- **Anything else goes to its confirmation page** (`/auth/request-link`, built like the email
  link's): a program or a browser that doesn't say a person clicked (a mail scanner that only
  fetches the link gets no session and adds no device), someone else signed in in that browser (the
  page names the link's account and says that continuing switches to it; only the page's own
  Continue may switch), a staff member signed in as a user (the page asks them to go back to their
  own account first), or a link that no longer works. The page looks the link up without using it
  (`getRequestLinkView`); tokens that aren't links count against the IP address
  (`requestLinkMissesPerIp`).

The page's Continue posts the link to the same endpoint (a form `POST`, answered with a 303, so
the browser opens the next page with a `GET`). A `POST` counts only as that Continue, and only
when a page of the site started it (`isOwnPagePost`: `Sec-Fetch-Site: same-origin`,
`Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document`, which no other site, email or typed
address can make), also without the click header. A browser that sends none of those three headers
(Safari before 16.4, and every browser on plain `http` on a host other than `localhost`, where
browsers send none) is checked by the `POST`'s `Origin` instead, which must be exactly the site's
own (`new URL(appUrl).origin`, from `BETTER_AUTH_URL`;
[decision 0040](decisions/0040-older-browsers-continue-by-origin.md)): no `Referer`, no
`Origin: null`, no missing `Origin`, and as soon as any of the headers is sent, even empty, they
decide alone. A `POST` never counts as a click: another site's form, clicked, says a person clicked
too, and the browser sends it without the site's cookies (`SameSite=Lax`), so nobody would look
signed in. Better Auth's check for sign-in forms (`formCsrfMiddleware`) refuses such a cross-site
`POST` before that, and checks the origin of every other one a browser sends, with or without
cookies (a `POST` with none of a browser's headers, `Origin` included, passes it, and the app's own
rule, `isOwnPagePost`, refuses it next); the page therefore sends the site's origin
(`referrer: strict-origin`) where other secret-link pages send no referrer at all. A link is always
a `GET`, so a link to the endpoint written in a reply, which is a same-origin click when someone
clicks it on the request's page, never switches accounts, whatever its query says.

Safari, and every browser on an iPhone or iPad, never says a person clicked (WebKit sends no
`Sec-Fetch-User`), so there every link comes to the page. With a link that can still be used and
nobody signed in in that browser, the page sends its Continue by itself once it has loaded
([decision 0038](decisions/0038-request-links-continue-by-themselves.md), `RequestLinkForm`):
once per page load, only for a page the browser opened fresh (not Back, Forward or a reload), and
not while the browser prerenders it; Continue shows as busy meanwhile. That Continue is marked
(`auto=1`) and never switches from someone signed in, so a page rendered while nobody was signed
in, then shown after a sign-in in another tab, asks first. A `POST` that comes back to the page
anyway (a browser that sends neither the `Sec-Fetch-*` headers nor the site's `Origin`, a sign-in
that failed, someone signed in meanwhile) adds `retry=1` to its address, and the page then waits
for a click. Someone else signed
in and a link that no longer works keep their button. Since anything that opens the page in the
whole tab is enough, a page that redirects a signed-out visitor there with someone's link signs
them in as that person without a click; the page can't be framed.

A link no longer works once it expired, or when its person is deactivated or can no longer read the
request (staff who read requests, or a member of its active company, decided when it's used). It
also ends early whenever the user's trusted devices are forgotten (`forgetSecondStepSkips` in
`src/server/auth/second-step-skips.ts`): signing out everywhere or one device, an Admin's
sign-out, an MFA reset or deactivation, a password change or reset, two-step verification turned
off, an authenticator app set up next to email codes, and `pnpm sessions:revoke-all`. An ended link
still names its request on the confirmation page until the hourly `expired-sign-in-data` job
deletes it. The reply addresses of the same emails (decision 0072) end with them, so a reply to
one is refused as expired.

The session it starts (`session.from_request_link`) isn't sent to the step-up page, whatever the
role, but it proved no second step: it opens no window for changing sign-in methods and never
counts as a fresh sign-in (see
[Changing sign-in methods needs a recent confirmation](mfa.md#changing-sign-in-methods-needs-a-recent-confirmation)).
So every change that needs a recent confirmation asks for one straight away. It's recorded as a
sign-in (`sign_in` with method `request_link`), sends no security email (no sign-in does), and the
device list marks it "Email link".

## Coming back to where you were

Whenever the app sends someone away and back, the return address keeps where they were: the page,
the sort and page of its tables, and the anchor of the card where they clicked. That covers:

- the step-up page before a change that needs a recent confirmation, also when a server action
  asks for it, e.g. **Resend** on a staff invitation goes to
  `/auth/verify?callbackURL=%2Fadmin%2Fstaff%3Finv-page%3D2%23invitations&for=change`;
- connecting GitHub, Google or Microsoft from the Security page, which returns to `#connected-accounts`;
- the email verification link, which returns to the Profile tab's card
  (`/account?verified=1#profile`);
- signing in again, with every method (password and its code step, passkey, email link,
  provider).

The result message of the last two (verified, connected, or what went wrong) is shown in that
card.

How it's built:

- **Pages.** A page builds its return address from its known parameters with `createPageUrl`
  (`PageUrl.current()`, never the URL as it was) and hands it to `RecentConfirmationProvider` as
  `returnTo`.
- **Controls.** A control adds the anchor of the card it's in (`useSectionId`, from `Card`'s
  `id`). Client code reads the result from `useRecentConfirmation()`. Forms send it in a hidden
  `returnTo` field (`ReturnToField`: `RowAction`, `ActionDialog` and `RoleSelect` include it).
- **Server actions.** An action that must send the user to confirm first reads that field with
  `confirmChangeUrlFor(formData, fallback)` (`src/lib/sign-in/confirm-url.ts`).
- **Arriving.** The card lands the user on it (see [Design](design.md#interaction-and-results)).

An anchor is kept only when it names a section, with `isSectionId` in `src/lib/redirect.ts`:
lowercase letters, digits and hyphens, starting with a letter, at most 64 characters, and not
`top`.

- `getSafeRedirectPath` drops any other fragment and keeps the page, for example a text fragment
  (`#:~:text=…`, which scrolls to and highlights text of the attacker's choosing) or `#100%`
  (which Next.js can't decode). Whitespace, control characters or backslashes anywhere, the
  fragment included, still send the user to the dashboard.
- `isSafeAppRedirect` refuses such fragments at Better Auth's endpoints.
- The return address is always encoded inside `callbackURL` (`%23`), so its query and anchor
  stay together: the sign-in page's address is built in one place, `signInPath` in
  `src/lib/redirect.ts`.
- Better Auth puts what it adds (`error=…`, `token=…`) in the query, before the anchor, with
  `URL` or `appendQueryParams`.

The server never sees a URL's fragment. When the proxy sends a signed-out visitor from
`/admin/settings/staff#invitations` to the sign-in page, the browser keeps the anchor on the sign-in
page's own address (`/auth?callbackURL=%2Fadmin%2Fsettings%2Fstaff#invitations`). The sign-in form adds it
to `callbackURL` when that has none. `/auth` opened while signed in needs nothing: the browser
carries the anchor over the redirect. Redirects to the step-up page from `getActor()` while a
page renders keep only the page (`PATHNAME_HEADER`). They happen when a page is opened, not after
a click, so there's no card to come back to.

## When signing in fails

When signing in fails with nowhere to go back to (a GitHub, Google or Microsoft sign-in that took too
long or was started in another tab, an account that couldn't be connected), Better Auth sends
people to `/sign-in-error` (`onAPIError.errorURL` in `src/lib/auth.ts`, public in
`src/proxy.ts`). Built like the 404 page, it explains what happened in plain words, in the reader's
language (`src/app/sign-in-error/messages.ts`, never the error code itself), offers "Sign in again" and
"Go back", and shows a reference such as `7KQ2-M9XD` with the time, which users can copy and
send to an administrator (`ErrorReference`, the box the app's other error pages show too).
`recordSignInError` (`src/server/auth/sign-in-errors.ts`) records the reference. Staff Admins look
it up under Logs → Errors (see
[Looking up an error reference](https://docs.adiutor.dev/self-hosting/logs-and-errors/#looking-up-an-error-reference) in the guide); what is stored, and
for how long, is under [Recorded errors](security-measures.md#recorded-errors).

## How refusals reach the user

Every refusal of a sign-in, or of a change to how someone signs in, carries an error code: Better
Auth's own, or one of the app's (`src/lib/sign-in/sign-in-refusals.ts`). Forms turn the code into a
message in the reader's language with `authErrorText` (`src/lib/sign-in/auth-error-messages.ts`,
with the messages in `auth.codes` of the [catalogues](i18n.md)), so Better Auth's English, written
for developers, never reaches the user:

1. A refusal whose message has details only the server knows (`SERVER_WORDED_CODES`: how long a
   pause or a limit lasts, `PASSWORD_SIGN_IN_PAUSED` and `TOO_MANY_ATTEMPTS`; which providers to
   sign in with, `RESET_ENDS_PROVIDER_MFA`) is worded by the auth guards in the request's language
   (its language cookie, else Adiutor's default language, noted once as the guards start:
   `noteRefusalLocale` in `src/server/auth/auth-guards/refusal-messages.ts`, which reads Adiutor's
   language settings; not for reading the session behind every page, which nothing refuses), and
   the form shows it as it comes, e.g. "Too many attempts. Try again in 12 minutes."
2. Any other code with a message of its own gets that message.
3. Any other rate limit, such as Better Auth's per-IP limit, gets "Too many requests. Wait a few
   seconds and try again."
4. Anything else gets the form's own fallback ("Sending the link failed. Please try again.") or
   "Signing in failed. Please try again."

The guards word the other refusals they throw in the request's language too, for clients other
than the app's forms. A code in the URL (`?error=` after a GitHub, Google or Microsoft sign-in or an email
link) gets its message from `signInErrorText`, a refused "Confirm with GitHub" on the step-up page
from `reverifyErrorText`, and the sign-in error page tries the provider errors first
(`src/app/sign-in-error/messages.ts`). The Security page's forms use the same functions
(`authErrorText`, `signInChangeRefusalText`), so a refused change there reads the same as on the
sign-in pages. Client components that show these messages need the `auth` namespace from their
page (`ClientMessages`).

## Automatic linking

Signing in with a GitHub, Google or Microsoft account that isn't connected yet
connects it to the Adiutor account with the same email, when the provider verified the
address. An Adiutor address that wasn't verified yet (registered by staff, welcome link not
used) is then marked verified; there's no public sign-up, so nobody else can have set up that
account in advance. A GitHub, Google or Microsoft account that's already connected always signs in to the
Adiutor account it's connected to, whatever its email. The next page says so, naming the
account, with a link to the Security page to
disconnect it ("Not you?", `ProviderLinkedNotice`, from a short-lived cookie, removed when
someone signs out or another sign-in starts on that browser, so the next person there never
sees the name), and a security
email is sent. If the account already had a second step that can confirm sessions, the new
connection signs in like an email link but doesn't count as MFA, or on the step-up page, until
the user confirms it on the Security page within 15 minutes of confirming with that step
(`account.confirmed`, set by `beforeAccountCreate` in
`src/server/auth/auth-events/provider-accounts.ts`). So whoever controls the inbox can't get past
the existing second step this way. Confirming a session with GitHub never links an account (see
[Confirm with GitHub](mfa.md#confirm-with-github)).

Microsoft doesn't vouch for an address by itself: whoever runs a directory there decides which
addresses its accounts have. So a Microsoft account is only connected this way when its ID token says
that the owner of the address's domain was verified (`xms_edov`, an optional claim the operator adds
to the app at Microsoft). Otherwise its address is left out before anything is looked up, and the
sign-in is refused as for an address without an account; connecting it on the Security page works
whatever its address ([decision 0105](decisions/0105-signing-in-with-microsoft.md),
`src/server/auth/auth-guards/microsoft.ts`).

Trusting the provider's verified address is deliberate: the risk and what limits it are in
[decision 0002](decisions/0002-trusted-provider-email-addresses.md).

## Sessions

Better Auth stores session tokens as they are, but only accepts a session cookie
whose signature (made with `BETTER_AUTH_SECRET`) checks out, and so do the app's own session
lookups (`signedSessionToken` in `src/server/auth/signed-session.ts`): the database alone gives no usable
session. A session lasts a fixed 7 days from the sign-in and isn't extended while it's used
(`disableSessionRefresh` and `SESSION_LIFETIME_SECONDS` in `src/lib/auth.ts`): pages render where
cookies can't be set, so an extended session would outlive its cookie. When Better Auth replaces
the signed-in session with a new one for the same sign-in (changing the password with other
devices signed out, turning two-step verification off, or the code that turns it on), the new
session keeps the old one's sign-in time and end (`beforeSessionCreate` in
`src/server/auth/auth-events/session-hooks.ts`, only from the same user's session), so a replacement never
renews a session or makes it pass for a recent sign-in (the one-hour rule,
`needsFreshSignIn`). Its cookie still lasts 7 days from when it's set; outliving the row is
harmless, since the row decides. Turning off two-step verification that's off already is
refused (`TWO_FACTOR_ALREADY_OFF`), since it would only replace the session.

## Signing out

Signing out removes every cookie the browser sends, except the "Last used" sign-in method and the
language (`cookiesToClearAtSignOut` in `src/lib/sign-in/auth-cookies.ts`, applied by
`afterAuthRequest`; neither says who signed in, and the sign-in page stays in the browser's
language, see [Languages](i18n.md#how-the-language-is-chosen)): the
session, "Trust this device" and anything naming someone (such as the provider-linked notice),
so the next person on that browser starts clean. The browser's cache, and with it the attached
files the browser kept, is dropped once the sign-in page is there, in the background (decision
[0087](decisions/0087-sign-out-clears-the-cache-in-the-background.md)): signing out marks its tab
(`markCacheToClear`, a `sessionStorage` flag that names nobody), and the sign-in pages' layout
sends `POST /api/browser/clear-cache` once (`ClearCacheAfterSignOut`), whose answer carries
`Clear-Site-Data: "cache"`. Chrome holds that answer until its cache is cleared, which takes long
with a large cache, so the sign-out's own answer no longer carries the header. The route is public,
reads no session and answers only this site's pages (`isOwnPageFetch`). Chrome, Edge and Safari
clear the cache, Firefox doesn't yet (see [Security measures](security-measures.md#files-people-attach)). The sign-in page it goes to loads afresh
(`loadFresh`), so none of the pages Next kept alive, with their fields, is left for them either; the
same goes for every other change of who the browser acts as: signing in (see
[Sign-in methods](#sign-in-methods)) and starting or ending a sign-in as a user (see
[Signing in as a user](#signing-in-as-a-user)). Signing out from the account menu or the step-up
page (`signOutAndLeave` in `src/components/auth/sign-out.ts`, which both use) also makes the
browser's other tabs load their page afresh (`everyTab`), which sends them to
the sign-in page, so no tab keeps showing the pages of whoever signed out. So does deactivating
your own account (the dialog's `loadOnSuccess`, to `/auth?error=ACCOUNT_DEACTIVATED`), and joining
with an invite link when the new role ends the session (see
[Sign-in methods](#sign-in-methods)). The browser's trusted device is forgotten too
(`forgetSignedOutBrowserTrust`), so a copy of its cookie no longer skips the code step. Signing a
device out on the Security page ("Sign out" per device, "Sign out other devices") and changing
the password forget every device the user trusted, this browser's included (a session doesn't
say which trusted device is its browser's). Someone else signing in on a browser where
you're still signed in ends your session there the same way, "Trust this device" included
(`replacePreviousSession` in `src/server/auth/auth-events/browser-cleanup.ts`, also when their code step
follows). Like signing out, that's not recorded for you and sends no email: it would show you
their name, IP address or browser.

When signing out fails (the server refuses it, or the request never gets there), nothing loads:
the user is still signed in, and the sign-in page would only send them back, in every tab. The
account menu says "Signing out failed. Please try again." above its button (inline and as a
toast), the step-up page says it in its form, and the control still works.

## Deactivated accounts

Deactivated accounts can't sign in (a Better Auth hook refuses their sessions with "This account
is deactivated. Contact an administrator.", `ACCOUNT_DEACTIVATED`) and count as signed out
everywhere. A GitHub, Google or Microsoft sign-in is refused earlier, with the same message, before Better
Auth connects a new provider account, marks the address verified or stores a token
(`checkIncomingUser` in `src/server/auth/auth-events/reverify.ts`, from `user.validateUserInfo`, after the
re-verify check so a refused "Confirm with GitHub" says nothing about another user): a provider
account can't be planted while the account is deactivated, to sign in once an Admin reactivates
it. They get no sign-in or reset emails. The invitations and invite links they sent are revoked, as
for anyone who loses the right to manage (see
[Rights checked when the change is made](companies-and-roles.md#staff-screens)). Their staff role
and memberships stay, so reactivating an account that kept a staff role or a company's Admin role
gives a lasting way in back and needs the Admin's recent confirmation, like giving that role anew
(`reactivateUser`; see [Invitations](companies-and-roles.md#invitations)). Reactivating ends no
sessions: deactivating ended them, and none start while the account is deactivated.

## Signing in as a user

Staff Admins, Managers and Support can sign in as a user. They then see Adiutor the way that user
does, to check what isn't working for them. The reasons are in
[decision 0017](decisions/0017-staff-sign-in-as-users.md). Who may sign in as whom is decided by
`mayImpersonate` in `src/lib/authz/impersonation.ts`:

- staff Admins: anyone but staff Admins;
- Managers: company users;
- Support: company users who aren't an Admin in any company;
- nobody: themselves, a deactivated account, or a user who turned sign-ins by staff off (see
  [Security](#security-accountsecurity)).

- **Starting** (`startImpersonation` in `src/server/auth/impersonation.ts`):
  - It starts from the **Sign in as user** card on the Manage tab of the user's page (see
    [Staff screens](companies-and-roles.md#staff-screens)). Its dialog asks for an optional reason,
    then loads the dashboard afresh as the user (`signInAsAction`, then the dialog's
    `loadOnSuccess`). The card says why when it isn't possible.
  - It needs strong MFA on the staff member's own account: an authenticator app, a passkey or
    provider MFA, never email codes (`hasStrongMfa`). It also needs a confirmation with it from the
    last 15 minutes, whatever their role (`strongMfaConfirmedUntil`).
  - It's limited to 10 an hour per staff member.
  - It decides again with both users' rows locked.
  - It records `impersonation_started` with the optional reason, which has at most 200 characters
    and is shown only to staff.
  - It emails the user the `impersonation_started` security notice, which names the staff member
    but not their device.
- **The session stays the staff member's.**
  - An `impersonation` row marks it for 30 minutes (`IMPERSONATION_MINUTES`). Better Auth never
    gets a session for the user.
  - On every request, `getOptionalActor` reads that row alongside the staff member, checks again
    (the time, the rules, and that the staff member's session still counts as MFA), and returns
    the user with `signedInAs` set (`actorSignedInAs`).
  - One that's over ends in the background (`impersonation_ended` with `expired` or
    `no_longer_allowed`), and the request goes on as the staff member.
  - Only the staff member is recorded as active.
  - The user's session facts (`sessionId`, `sessionMfaVerified`, `mfaConfirmedUntil`,
    `signedInAt`) are empty, so `getActor()` never sends the staff member to the step-up page, and
    the step-up page sends them to the dashboard. It still sends them to the Security page when the
    user must set up MFA, as it would the user.
- **On screen:**
  - A banner at the top of every page says whom they're signed in as, that they can work on the
    user's requests and nothing else changes, and when it ends, with **Back to my account** (`SignedInAsBanner` in the app's layout). It
    stays in view while the page scrolls, and it's the first thing in the content for the skip link
    and screen readers.
  - The controls that change something render disabled meanwhile, and so do the fields and
    dropdowns of forms that change something (`useSignedInAs`, with `ChangesFieldset` as a safety
    net, see
    [Design](design.md#interaction-and-results)). The request forms and controls stay on: they
    don't use it, and `RowAction` and `ActionDialog` take `allowedWhileSignedInAs`.
  - The account menu shows the user, labelled "Signed in as". **Back to my account** takes Sign
    out's place there, since signing out would end the staff member's own session.
  - Back to my account (`backToOwnAccountAction`, `stopSigningInAs`) records `impersonation_ended`
    with `stopped`. It returns to where the staff member started (the user's Manage tab, at the card),
    with a toast (`showToastAfterLoad`).
  - Starting and going back both end with a full page load (`loadFresh`), never a navigation
    within the app: Next keeps the last few pages alive with what's in their fields, so a Profile
    page from before would still show the other person's name. So does an end by itself (see
    **Ending** below), and signing in and out (see [Signing out](#signing-out)).
  - The browser's other tabs load their own page afresh too, at once, also when they're hidden
    (`loadFresh` with `everyTab`). The session is the browser's cookie, so their next navigation
    would render for the new person, but without the banner (and so with changes on) and with the
    pages Next kept alive from before. The tab that starts or goes back tells the others over a
    `BroadcastChannel` (`src/components/ui/acting-as-channel.ts`) once the server has made the
    change, and `ReloadWhenActingAsChanges` in the root layout loads the page each one is on. The
    message only says that something changed: no name, ID or address, and it isn't logged. A page
    the new person can't open says so as it would for anyone (a staff page is not found for a
    company user).
- **Nothing changes in the user's name, except their own work.**
  - Every service that changes something calls `assertNotSignedInAs` first (code `signed_in_as`:
    "This can't be changed while you're signed in as someone else."). The server actions that call
    Better Auth themselves, or send the user to confirm before a service would refuse, call it
    before that.
  - The auth guards refuse every Better Auth endpoint for such a session except reading the
    session and signing out (`refuseWhileSignedInAs`, code `SIGNED_IN_AS_SOMEONE`). Those
    endpoints would act on the staff member's own account.
  - Only the user's own work stays allowed: hiding the dashboard's MFA tip (which the dashboard
    doesn't show while a staff member is signed in as the user, though
    `dismissMfaRecommendation` still works), and their request work
    ([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)). The staff member
    can do whatever the user may do on requests (managing request types is staff settings, and
    refused). Each change records the staff member with its row (`signedInAsWork`), which the
    request tells only the user and staff with `audit:view` (see
    [Requests](requests.md#signed-in-as-a-user)). Its rate limits count against the staff member
    (`actingUserId`), and its transaction checks again that the sign-in still holds.
  - The authorization matrix tries every change with a staff member signed in as the acting user:
    the user's own work (`OWN_WORK`) gets what the user would get, everything else is refused.
- **The user's account pages** (Profile, Preferences, Security and Activity) show as the user sees them, read-only, with a
  note at the top. Their controls are off, like everywhere outside requests. They show only the personal details
  the staff member sees on the user's page (`personalDataShown` in
  `src/lib/authz/impersonation.ts`, from `signedInAs.staffPermissions`), which the services that
  load them for the actor leave out, not the pages (`listOwnActivity`, `getSecurityOverview`,
  `listOwnSessions` and `ownPictureChoices`; the user's page loads the same details by ID, for
  staff Admins):
  - the signed-in devices and the passkeys' names: staff Admins only (`users:manage`);
  - the provider accounts' names: staff Admins only (`users:manage`);
  - the IP address and browser in the recent activity: staff who see the audit log
    (`audit:view`).

  The note says when something is left out, with a link to the user's page. On the Security page,
  it also says when the user must set up MFA first.

- **Ending:**
  - It ends after its 30 minutes, when the staff member's session ends (signing out included), or
    when either person's rights change.
  - The `finished-sign-ins-as-users` job (every 5 minutes) ends and records those nobody came back to (see
    [Background jobs](jobs.md)).
  - Once its 30 minutes are up, the tab loads the page it's on afresh, as the staff member, with a
    toast (`ReloadWhenSignedInAsEnds`, mounted by the banner). Without that, the banner and the
    pages Next kept alive would still show the user, since a navigation within the app doesn't
    fetch the layout again. The banner hands it the time left as the server measured it, so the
    browser's clock doesn't matter. It waits 2 more seconds, so the server finds it over, and only
    while the tab is visible: a hidden tab loads as it comes back into view.
  - When the rules end it (`no_longer_allowed`), the tab finds out at its next navigation within
    the app, or as it comes back into view. The banner then asks the server when the sign-in ends
    (`signedInAsEndsAtAction`), and loads the page afresh the same way when there's none any more,
    or another one took its place (a change in another tab whose message didn't arrive; usually
    the message reloads it at once). That's one small request per navigation, only while signed
    in as someone, and never on a timer. A tab nobody touches keeps showing what it already showed
    until then.
  - An end by itself doesn't tell the other tabs: each has its own timer and check, and loads with
    the toast that says why.
  - Errors reported while signed in as someone are recorded for the staff member.

## Account pages

Account pages, four tabs, each a page of its own under the account layout (`src/app/(app)/account/`).
What's set is shown in rows, each changed in a dialog or turned on or off on the row, like Settings
([decision 0083](decisions/0083-settings-as-rows.md)). The cards links arrive at have their anchors
in `account-sections.ts`, with the ones they had before (`formerIds`), since emails already sent
link to those:

### Profile (`/account`)

One card: your name and picture, your email address, which you verify with a link sent by email
(registered accounts start unverified; the link comes back to the card, `#profile`), and whether
your sign-in is protected, with a link to the Security tab.

### Preferences (`/account/preferences`)

Change your language (saved with the account, so emails reach you in it and every browser you sign
in on shows it; see [Languages](i18n.md#how-the-language-is-chosen)), your time zone (pick one,
or this browser's, which set it the first time; see [Time zones](i18n.md#time-zones)) and your time
format (a 12- or 24-hour clock, or the default; see [Time format](i18n.md#time-format)); each
reloads the page at their card, saying it's saved (`?language=saved#language-and-time`,
`?timeZone=saved#language-and-time`, `?timeFormat=saved#language-and-time`), in this tab only. The **Emails** card (`#emails`, which those emails' footers
link to) has a row per kind, and turning one off asks first: **Emails about requests** (`setOwnRequestEmails` in `src/server/people/request-emails.ts`, see
[Emails](requests.md#emails)), for the staff who work on requests, **Emails about new
requests** (`setOwnNewRequestEmails`), and, while logging time is on, for
the staff who keep reserved hours and the Admins of a company with a bundle, **Emails about reserved
hours** (`setOwnHoursEmails` in `src/server/people/hours-emails.ts`, see
[Emails about reserved hours](hours.md#emails-about-reserved-hours)) and, for people who see
projects, **Emails about tasks** (`setOwnTaskEmails` in `src/server/people/task-emails.ts`, see
[Emails about tasks](projects.md#emails-about-tasks)).

### Security (`/account/security`)

- **Passkeys:** add, rename and remove.
- **Two-step verification:** set it up with an authenticator app (QR code drawn in the browser,
  plus the key as text) or email codes (not offered to roles that require MFA); get new backup
  codes; turn it off. Users with a password confirm these changes with it: Better Auth checks it,
  and the guards limit and record wrong ones as for changing the password (`CURRENT_PASSWORD_PATHS`
  in `src/server/auth/auth-guards/`, see [Rate limits](security-measures.md#rate-limits)). New
  passwords need at least 12 characters.
- **Keeping MFA:** for roles that require MFA, a change that would take it away is refused, on
  the page (disabled, with the reason) and on the server, also from a page opened before another
  change (`wouldRemoveRequiredMfa`): removing the last passkey, turning off the only
  authenticator app, disconnecting the provider account that gives them MFA, or setting a
  password or connecting another account next to it, or confirming one without two-factor
  authentication (provider MFA only counts while there's no password and every connected account
  has it; each account to confirm is judged on its own); the reasons name the provider. They add a passkey first (to move
  an authenticator app to a new phone too). A reset or welcome link that would end an account's MFA
  is refused for every role (see
  [Changing sign-in methods](mfa.md#changing-sign-in-methods-needs-a-recent-confirmation)). One
  such change is made at a time per user
  (`src/server/auth/sign-in-change-lock.ts`, also taken by a reset): two sent at the same moment (removing both passkeys
  from two tabs) can't both pass the check; the second is told to try again in a moment, and
  a provider connected meanwhile waits for confirmation.
- **Connected accounts:** connect or disconnect GitHub, Google and Microsoft while signed in; the provider
  account's email may differ from yours. Each account shows its name at the provider (the
  GitHub username, the Google email address, the address someone signs in to Microsoft with: `PROVIDER_ACCOUNT_NAME_CLAIMS` in
  `src/lib/sign-in/oauth-providers.ts`), which also tells several accounts of one provider apart. The
  name is stored when the account is connected and refreshed at every sign-in with it (Better
  Auth hands the provider's profile only to `user.validateUserInfo`, which notes it for the
  account hooks: `noteProviderProfile` in `src/server/auth/auth-events/provider-accounts.ts`; noting it never
  refuses a sign-in, and only a re-verify with another account than your own confirmed one is
  refused there). Accounts connected before names were stored show none until their next
  sign-in.
- **Pictures:** the same noting keeps the address of the account's picture at the provider
  (`account.accountImage`: GitHub's `avatar_url`, Google's `picture`, `PROVIDER_IMAGE_CLAIMS`; Microsoft gives none),
  but only an `https` address on the provider's own picture hosts (`isProviderImageUrl`). Someone
  shows the picture of the confirmed account they connected first that has one, or the provider's
  they choose on the account page, or their initials (`pictureAccount` in
  `src/lib/sign-in/pictures.ts`, `user.avatarSource`). The page offers each provider once, by its
  first confirmed account with a picture, else its first (`choiceAccounts`), so the option names
  and previews the account whose picture shows. The picture is served from Adiutor's own address, never the provider's,
  and the account page previews each picture they can choose, which only they get (see
  [decision 0051](decisions/0051-profile-pictures-each-choice-for-its-owner.md)). Accounts
  connected before pictures were kept get one at their next sign-in.
  Connecting and disconnecting need a recent
  confirmation (or, without a second step, a sign-in from the last hour), and an email link
  always remains as a way to sign in. Connecting returns to this tab. A connection
  made while signing in that isn't confirmed yet (see [Automatic linking](#automatic-linking)) shows **Confirm** next
  to Disconnect; confirming needs the same as disconnecting (`confirmConnectedProvider`).
- **Sign-in:** a card (`#sign-in`) with a row for each of the next two.
- **Password:** set or change it, in a dialog. Changing it needs the current one (`changeOwnPassword` in
  `src/server/auth/accounts.ts`): wrong ones are recorded (`password_check_failed`) and limited
  per user (`checkCurrentPassword` in `src/server/auth/current-password.ts`, see
  [Rate limits](security-measures.md#rate-limits)), since Better Auth's own limiter doesn't run
  for its calls from server actions. Setting a first one needs a recent confirmation next to a
  second step, or without one a sign-in from the last hour, like the changes above
  (`setFirstPassword`); the confirmation is asked for before the dialog opens.
- **Sign-ins by staff:** whether staff may sign in as you (see
  [Signing in as a user](#signing-in-as-a-user)): on by default, with **Turn off**, which asks first, and **Turn on**
  (`setStaffSignInAllowed`, recorded as `staff_sign_in_turned_off` or `staff_sign_in_turned_on`).
  Turning it off ends a sign-in as you that's under way. The email you get when someone signs in as
  you links here (`#sign-in`).
- **Deactivate account:** signs you out everywhere and blocks sign-in until an Admin reactivates
  it; nothing is deleted. Like the changes above, it needs a recent confirmation once the account
  has a second step (starting it without one sends you to the step-up page first). It also needs
  your password, if you have one (wrong ones are recorded and limited, as for changing it), and
  without a password or a second step a sign-in from the last hour (`deactivateOwnAccount` in
  `src/server/people/user-admin/`). It's blocked while you're the only Admin of the staff or a
  company, and the card says so with the service's own refusal ("You are the only staff Admin.
  Make someone else an Admin first.", `soleAdminError`); that's checked before the password, so
  the refusal is the same with a right or a wrong one. Only Admins delete accounts.
- **Access tokens:** while staff Admins allow them (`api.enabled`), make a token for one's own
  tools and revoke it (see [API](api.md)). Making one needs a confirmation like changing sign-in
  methods (`needsRecentConfirmation`), and isn't offered until MFA a role requires is set up.
- **Apps:** while the API is on, the apps one allowed to act as oneself through OAuth, each with
  what it may do, when it ends and when it was last used, and a Disconnect button that needs no
  confirmation ([decision 0086](decisions/0086-oauth-for-registered-apps.md)). Apps connect from
  the app itself, so the card has no button to add one.

### Activity (`/account/activity`)

- **Signed-in devices:** every browser where you're signed in (browser and system, IP address,
  when, an "MFA Verified" badge when that sign-in had MFA, and an "Email link" badge when the link
  in an email about a request signed it in), with "Sign out" per device and "Sign out other
  devices". Both also forget every browser you trusted at the code step, this one included, and
  end the links in your emails about requests (see [Signing out](#signing-out) and
  [Links in emails about requests](#links-in-emails-about-requests)).
- **Recent activity** lists the last 20 things that happened to your account
  (sign-ins and failed attempts, sign-in method and security changes, memberships and role
  changes, saying who made changes for you, and staff signing in as you and ending it, naming
  them), with when, and the device and IP address of your
  own actions only: not of an admin's changes, nor of passwords typed for your address (wrong
  ones, or right ones whose sign-in then asked for the code) and wrong codes typed at that code step
  ("Wrong two-step verification code entered at sign-in", see
  [Two-step verification](mfa.md#two-step-verification)), which may be anyone's (staff see
  those in the audit log) (`listOwnActivity` in
  `src/server/audit.ts`, worded in your language by `src/app/(app)/account/activity/own-activity.ts`: one
  whole sentence per event, with who made the change, if not you, where each language puts it).

## Security emails

Security emails (`src/emails/security-notice.tsx`) tell users when something about their access
changes; the kinds, and what they say, are listed in [Email](email.md#templates).

- **Queued:** they go out at the next tick of the [background jobs](jobs.md#queued-jobs), up to 5
  minutes later, so a mail outage delays them instead of losing them. Services queue them once the
  change has committed (`queueSecurityNotice` in `src/server/auth/security-notices.ts`); changes
  through Better Auth's endpoints (passwords, two-step verification, passkeys, linked accounts) are
  queued from its hooks with their audit event (`auditAndNotify` in
  `src/server/auth/auth-events/hook-context.ts`).
- **Straight away:** only the notice to a deleted account's address (`sendAccountDeletedNotice`),
  which can't wait because the account is gone by then. It never names a device.
- **Device and IP address:** only for a user's own changes. A notice names them only when it's given
  the change's audit event (`auditEventId`) and the user is both that event's actor and its target,
  so an email can't show someone else's. Changes someone else makes are emailed without them.
- **Not emailed:** a company role change or a removal, and a staff Admin stepping down or leaving
  the staff (`setStaffRole`), to the person who made it themselves (see
  [Changing roles and removing people](companies-and-roles.md#changing-roles-and-removing-people)).
- **Paused sign-ins:** users are told when wrong passwords pause their password sign-in (see
  [Rate limits](security-measures.md#rate-limits)), at most once a day, and when wrong codes at
  sign-in pause signing in with a code (`two_factor_locked`, see
  [Two-step verification](mfa.md#two-step-verification)), once per 15-minute pause. Neither names
  the device or IP address, which may be someone else's. A notice that can't be queued doesn't
  count, so the next pause or refusal tries again.
