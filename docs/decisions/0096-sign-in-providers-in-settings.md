# 0096. GitHub and Google sign-in in Settings, unless the environment sets them

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Signing in with GitHub or Google needed credentials in the server's environment and a restart. The
mail server and the storage had already moved to Settings, with the environment able to lock them
([0044](0044-attachments.md), [0045](0045-mail-server-in-settings.md)), and the guided setup should
configure everything from the browser. But Better Auth builds its providers once, when it starts,
and whether a provider's sign-in is on also decides whose MFA counts ([MFA](../mfa.md)).

## Decision

How it's guarded is in [Security measures](../security-measures.md#github-and-google-sign-in). The
choices behind it:

- **Staff Admins set each provider up on the General tab of Settings, and the environment wins**
  while it has both a provider's client ID and secret. One setting per provider
  (`sign_in.github`, `sign_in.google`), its secret sealed and kept only for its client ID.
- **Every request reads what's on now.** The before-hook sets Better Auth's providers on the
  request's own context (`socialProvidersFor`), as it does the app name
  ([0050](0050-the-staffs-name-instead-of-adiutor.md)), only for the endpoints that use one. The MFA
  rules get their list with the person they judge (`loadMfaContext`, `Actor.availableProviders`).
- **Credentials are tried before they're saved,** by trading in a made-up code: a provider that
  knows the client refuses the code, one that doesn't refuses the client.
- **Turning a provider off ends the MFA it gives.** The card says for how many people, and a staff
  Admin whose own required MFA it is can't. Every staff Admin is emailed about each change.

## Consequences

- A change counts at once, on every server, without a restart.
- An install whose environment doesn't set GitHub reads one more setting per signed-in page.
- The check relies on the providers' error codes. An unknown answer refuses the save, and the
  environment remains a way in.
- Another client ID gives nobody another account: the addresses Adiutor asks are fixed, and account
  IDs are the provider's own.

## Alternatives considered

- **The environment only:** nothing new to secure, but setup in the browser would stop at sign-in.
- **Rebuilding Better Auth when the setting changes:** other servers and running requests would
  keep the old one.
- **Saving without a check:** a typing mistake would only show when someone can't sign in.
