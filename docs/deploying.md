# Deploying and running Adiutor

This page has moved to the guide's
[Self-hosting](https://docs.adiutor.dev/self-hosting/overview/) section, which explains running
Adiutor on Docker, a plain Node.js server or Vercel, step by step. Its pages are written in
`sites/docs/src/content/docs/self-hosting/` (see [The website and the guide](../sites/README.md)).
Each heading below says where its part went, so old links still lead somewhere. Back to the
[documentation](README.md).

## Installing and upgrading

The first install is in [A plain Node.js server](https://docs.adiutor.dev/self-hosting/node-server/)
and [Docker](https://docs.adiutor.dev/self-hosting/docker/); every new release in
[Upgrading](https://docs.adiutor.dev/self-hosting/upgrading/).

## Vercel

Deploying Adiutor on Vercel, and what differs there:
[Vercel](https://docs.adiutor.dev/self-hosting/vercel/). How this repository's own Production and
Preview deployments work, and what `vercel.json` does line by line:
[Vercel](ci-and-releases.md#vercel) in CI, releases and dependencies.

## Docker

[Docker](https://docs.adiutor.dev/self-hosting/docker/): the image, a Compose file, the commands,
the health check and the Server Functions key.

## Before sharing the address

[Before you share the address](https://docs.adiutor.dev/self-hosting/first-run/#before-you-share-the-address)
in First run.

## Client IP address

[Reverse proxy and client IP](https://docs.adiutor.dev/self-hosting/reverse-proxy/).

## Background jobs

[Background jobs](https://docs.adiutor.dev/self-hosting/background-jobs/) in the guide; how the
jobs work inside is in [Background jobs](jobs.md).

## Sending email

[Email](https://docs.adiutor.dev/self-hosting/email/).

## Attachments

[File storage](https://docs.adiutor.dev/self-hosting/file-storage/).

## Webhooks

[Webhooks to your own network](https://docs.adiutor.dev/self-hosting/overview/#webhooks-to-your-own-network)
in Overview and requirements; how webhooks work is in [Webhooks](webhooks.md).

## Logs

[What Adiutor logs](https://docs.adiutor.dev/self-hosting/logs-and-errors/#what-adiutor-logs) in
Logs and error references.

## Looking up an error reference

[Looking up an error reference](https://docs.adiutor.dev/self-hosting/logs-and-errors/#looking-up-an-error-reference)
in Logs and error references.

## Rotating the auth secret

[Rotating the auth secret](https://docs.adiutor.dev/self-hosting/secrets-and-incidents/#rotating-the-auth-secret)
in Secrets and incidents.

## After a suspected leak

[After a suspected leak](https://docs.adiutor.dev/self-hosting/secrets-and-incidents/#after-a-suspected-leak)
in Secrets and incidents.
