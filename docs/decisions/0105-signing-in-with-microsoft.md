# 0105. Signing in with Microsoft, and whose address counts

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Many companies have their accounts at Microsoft, so people should be able to sign in with those as
with GitHub and Google ([0096](0096-sign-in-providers-in-settings.md)). Those two connect by
themselves to the Adiutor account with the same address, once the provider verified it
([0002](0002-trusted-provider-email-addresses.md)).

Microsoft's accounts live in directories, and whoever runs a directory writes its accounts'
addresses. Anyone can make one and give an account there the address of someone at another company.
Connecting by that address would hand over that person's Adiutor account (the attack is known as
nOAuth). Microsoft itself says never to recognise anyone by it.

## Decision

- **An address counts only when Microsoft says the owner of its domain was verified**: the claim
  `xms_edov`, which an operator adds to the app at Microsoft once. `email_verified` and
  `verified_primary_email`, which Better Auth takes, don't count: a directory's admin can write the
  first, as it isn't among the claims Microsoft keeps for itself.
- **Any other address is replaced before Better Auth looks anyone up**, by one that nobody can have
  (`<account ID>@unverified.invalid`). So it can't find an account, and the answer doesn't tell
  whether there is one.
- **Connecting on the Security page works whatever the address is.** The person is signed in to
  Adiutor and has just signed in to the Microsoft account, so the address decides nothing. From then
  on the account is found by its ID.
- **Accounts are recognised by their object ID (`oid`)**, which stays the same when the operator
  replaces the app at Microsoft; `sub` doesn't.
- **One app at Microsoft serves every company.** By default any work, school or personal account can
  sign in through it, whatever directory it's in, so no company registers anything or gives an ID. A
  staff Admin can choose to let in only the accounts of the directory the app is registered in.
- **The one directory ID that's asked is the app's own**, in both cases, since the credentials can
  only be tried there. In the environment, where nothing is tried, `MICROSOFT_TENANT_ID` means only
  that directory.
- **Adiutor checks the directory itself** when only one may sign in: the ID token has to name it
  (`tid`). Asking at the directory's own address isn't enough, since someone can change the address
  their browser is sent to. Opening it from one directory to everyone is named as such in the audit
  log.
- **The credentials are tried by asking for a token of the app's own**, thrown away at once.
  Microsoft refuses a made-up code, which is what the others get, before it looks at the client, so
  its answer would say nothing about them.
- **Microsoft never counts as MFA**, as Google doesn't.
- **Adiutor asks for who someone is and their address only**, not for the permission to read their
  profile. So there's no picture from Microsoft.

## Consequences

- Without `xms_edov`, everyone connects Microsoft once on their Security page. The guide shows how to
  add it.
- Microsoft's own pages disagree on whether an app that also takes personal accounts gets such an
  optional claim. If it doesn't, nothing is less safe: people connect on their Security page.
- Letting in only one directory later also keeps out accounts of others that were connected before.
- Those who run a directory with a verified domain vouch for the addresses in it. They could sign in
  to an Adiutor account at their own domain that has no second step. What limits it is what limits
  every provider: the owner is told, and with a second step the connection waits until it's
  confirmed (0002).
- A connected Microsoft account keeps working after its owner leaves the company, as long as they can
  still sign in to it, until it's disconnected or the Adiutor account is deactivated.
- The ID token's signature isn't checked, as with Google: it comes straight from Microsoft over TLS,
  never through the browser.
- Trying the credentials doesn't try the callback address. A wrong one shows at the first sign-in.

## Alternatives considered

- **Never connecting by address:** nothing to set up, but everyone has to connect once, also where
  Microsoft did verify the address.
- **Trusting every address of the operator's own directory:** no claim to add, but whoever manages
  its accounts could then get into any Adiutor account without a second step, at other companies too.
