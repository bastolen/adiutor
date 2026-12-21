---
title: 'Email'
description: 'Connecting a mail server, through the environment or the Settings page.'
sidebar:
  order: 8
---

This page is for operators who connect Adiutor to a mail server. It covers where the mail server is set, the sender address, TLS, the connections Adiutor keeps open, what happens when there is no mail server, and the mailbox replies by email are read from.

Adiutor sends sign-in links and codes, password resets, invitations and reminders, security notices and the emails about requests and tasks. See [Emails](/reference/emails/) for each one. Sign-in links and codes travel by email, so whoever controls the mail server can read them: choose it with care.

## Where the mail server is set

There are two places, and the environment wins:

- **Settings.** A staff Admin sets the mail server on Settings › **General**, on the **Mail server** row of the **Email** card, and presses **Set up** (or **Edit**), then **Test and save mail server**. Adiutor sends a test email through it to the staff Admin who saves it, and only then keeps it. The row is described in [Mail server](/settings/mail-server/). The setup of a new installation has the same row, in its step **Email and sign-in**.
- **The environment.** `SMTP_URL` sets the mail server and `EMAIL_FROM` the sender. When `SMTP_URL` is set, Settings only shows the mail server, without its password. When `EMAIL_FROM` is set, it wins over the sender saved in Settings, even with the mail server saved there.

Why you might set `SMTP_URL` yourself: a mail server saved in Settings lets staff Admins choose where every email goes, sign-in links included, and makes the server connect to any address it can reach. If you don't want your staff Admins to have that power, set `SMTP_URL` in the environment.

Saving a mail server in Settings is protected: it needs the staff Admin's second step from the last 15 minutes, it is in the audit log, and every staff Admin is told by email. That email goes out straight away through the mail server that was in use before the change, which the new one can't hold back. When there was none, or the old one fails, it goes through the new one. The password is encrypted with the auth secret (see [Secrets and incidents](/self-hosting/secrets-and-incidents/#rotating-the-auth-secret)), is never shown again, and is kept only for the server it was saved for: another host, port or username has to be given it again.

## The sender

Set the sender to an address on a domain you control, such as `Adiutor <no-reply@adiutor.dev>`, in `EMAIL_FROM` or in the **Sender name** and **Sender address** fields in Settings.

Without one, emails come from an address on `adiutor.dev`. That isn't yours, and mail providers that check who a sender is reject it. Ask your mail provider how to authorise your domain (SPF and DKIM records are the usual way) so that the emails reach inboxes. A DMARC record then tells the receiving servers what to do with an email that fails those checks.

To see whether they pass, send yourself an email from Adiutor, such as a sign-in link, and look at its headers: `Authentication-Results` should say `spf=pass`, `dkim=pass` and `dmarc=pass`.

## Use TLS

Emails carry sign-in links, so the connection must be encrypted. Use one of:

- TLS from the start, usually on port 465: `smtps://user:password@smtp.adiutor.dev:465`
- STARTTLS that has to succeed, usually on port 587: `smtp://user:password@smtp.adiutor.dev:587?requireTLS=true`

In Settings, choose **TLS** or **STARTTLS** under **Security**.

Without either, the connection only uses STARTTLS when the server offers it, so someone on the network could strip it and read the links. In production, Adiutor refuses a mail server without TLS, both in Settings and in `SMTP_URL`, unless the mail server is on this computer (`localhost`, `127.0.0.1`, `[::1]` or a `.localhost` name). A Docker Compose service name such as `mail` is not this computer.

:::tip
`SMTP_URL` is a URL. When the user name or password has characters such as `@`, `:`, `/` or `#`, write them percent-encoded (`@` as `%40`, for instance), or the URL points somewhere else than you meant.
:::

## Connections

Adiutor keeps up to 3 connections to the mail server open and reuses them, so inviting many people at once doesn't connect and sign in once per email. Settings in the URL win: add `?maxConnections=1` for a provider that allows only one connection, or `?pool=false` to connect for every email.

## When no mail server is set

Without a mail server, in the environment or in Settings, every email fails: nobody gets sign-in links, password resets or invitations. A production server still starts, and logs this warning when it does:

```text
No mail server is set up (SMTP_URL, or the General tab of Settings), so Adiutor can't send email: sign-in links, password resets, invitations and security notices fail until one is. See https://docs.adiutor.dev/self-hosting/email/
```

Emails that were queued are tried again, and the ones that keep failing show up on Logs › **Jobs** (see [Logs and errors](/self-hosting/logs-and-errors/)).

Set the mail server right after [setting Adiutor up](/self-hosting/first-run/#set-up-in-the-browser). Never set `EMAIL_OUTBOX_DIR`: it is only for tests.

## Incoming mail

People can answer the emails about requests by replying to them, once Adiutor has a mailbox to read the replies from. It reads it over IMAP, and every mail in it is read and then moved to a folder named **Processed**, so use a mailbox that's only for these replies. Like the mail server, it is set in one of two places, and the environment wins:

- **Settings.** A staff Admin sets it on Settings › **General**, on the **Incoming mail** row of the **Email** card, with **Set up** (or **Edit**). Adiutor signs in to the mailbox before it keeps it. The row is described in [Incoming mail](/settings/incoming-mail/).
- **The environment.** `IMAP_URL` sets the mailbox and `EMAIL_REPLY_ADDRESS` the address people reply to, which must reach it. Set both or neither. Use TLS: `imaps://user:password@imap.adiutor.dev:993`, or `imap://…:143?requireTLS=true` for STARTTLS; in production the app refuses anything else, except to a server on the same computer.

Each email about a request gets its own variant of the reply address, such as `support+…@adiutor.dev`, so the mailbox must take addresses with a plus. Most providers deliver those to the same mailbox.

The `incoming-mail` job reads the mailbox at every tick of the [background jobs](/self-hosting/background-jobs/), so start the tick every minute for replies to show within a minute. A reply is added only when it comes from the address of the account the email went to; any other reply is refused, and the account's own address is told why. Out-of-office replies and bounces are moved without an answer. Of a mail over 25 MB only the first 64 KB is read, and the reply is refused. Each call to the mailbox may take 15 seconds at most, so the mail server must hand over a 25 MB mail within that. See [Replying by email](/using/replying-by-email/). A mail to the plain address from someone at a company who may raise requests is held until they confirm it with a link emailed to their account; any other mail to it is moved without an answer. See [Raising a request by email](/using/raising-by-email/).

## Example

Adiutor runs at `https://adiutor.dev` and the mail provider's server is `smtp.adiutor.dev`. In `.env`:

```ini
SMTP_URL=smtps://no-reply%40adiutor.dev:<password>@smtp.adiutor.dev:465
EMAIL_FROM=Adiutor <no-reply@adiutor.dev>
```

Restart Adiutor and whatever runs the jobs, which send the queued emails (with Docker Compose, `docker compose up -d`; `docker compose restart` keeps the old settings). Then invite someone: the invitation goes through `smtp.adiutor.dev`.

## Good to know

- The mail server in Settings is tried before it is saved, and the error says what went wrong (couldn't connect, didn't answer in time, couldn't secure the connection, refused the login, the address or the email), never the server's own reply.
- Changing the auth secret doesn't lose the saved password: see [Secrets and incidents](/self-hosting/secrets-and-incidents/#rotating-the-auth-secret).

## Related

- [Mail server](/settings/mail-server/) in Settings
- [Incoming mail](/settings/incoming-mail/) in Settings
- [Emails](/reference/emails/)
- [Environment variables](/reference/environment-variables/)
- [Background jobs](/self-hosting/background-jobs/)
