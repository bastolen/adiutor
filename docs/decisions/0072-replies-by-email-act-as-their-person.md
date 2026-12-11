# 0072. Replies by email act as their person, through the services

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Everyone on a request is emailed what happens to it ([decision 0031](0031-emails-about-requests.md)),
but answering meant opening Adiutor. People want to reply from their mail app. A mail's `From` line
is easy to fake, and the mailbox that receives an email about a request can already sign its
reader in through the email's links ([decision 0036](0036-sign-in-links-in-request-emails.md)).
Mail apps write replies their own way (quotes, headers, signatures, HTML), auto-replies and
bounces answer too, and a mailbox can hand the same mail over twice.

## Decision

How it works is in [Email](../email.md#incoming-mail) and [Requests](../requests.md#emails). The
choices behind it:

- **One mailbox, read on every tick:** a staff Admin sets an IMAP mailbox on the Incoming mail card
  (or the environment names one, and wins). The `incoming-mail` job reads it at every tick, at
  most once a minute, and moves each mail it read to a `Processed` folder, never deleting one.
  IMAP works with any mail host, on any server Adiutor runs on.
- **A reply address per email:** each email its reader may answer goes out with a reply address of
  its own, `local+<token>@domain`, whose 128-bit token is stored only as a hash and bound to one
  person, one request and whether a reply becomes a note, for 30 days. The token is also in the
  email's `Message-ID`, so a reply sent to the plain address is still found.
- **Taken only from the person's own address:** a mail is taken when its token works and it has one
  `From` line, naming the account's address. The token is found in the address the mail went to, or
  in the email it answers directly (its `In-Reply-To`, else the newest of its `References`), never
  further up the thread. Faking a mail needs the token too, which the email and the replies to it
  carry: whoever the person forwards the email to, or copies on a reply, can learn it.
- **As the person, through the services:** the reply is added with `replyToRequest`, or `addNote`
  for an email that showed an internal note, as the person loaded with `loadActor`, without a
  session and never as someone signed in as them. Every check of request work stays: the
  permissions, a deactivated company, the reply rate limit, a role that needs MFA set up, and the
  emails and webhooks that follow. A mail never sets a status, sends a solution or answers one; like
  any reply from the company, it moves a request that waited for them back to in progress
  (`statusAfterReply`).
- **Ended with the person's sign-in links:** a reply address ends, refused as expired from then,
  whenever the email's links that sign them in do (signing out everywhere or one device, a password
  change or reset, an MFA change, a staff Admin's sign-out, MFA reset or deactivation). The address
  comes in the same email as those links, so someone who ends them to shut out whoever has the
  email shuts out its reply address too. Every reply address ends when incoming mail is turned off on
  the Incoming mail card, so turning it on again brings none back; a mailbox the environment chooses
  (`IMAP_URL`) has no such moment, so removing it ends none, and the addresses younger than 30 days
  work again once it's back.
- **Said so:** the entry keeps how it came (`request_entry.via`, `email`), and every reader of it
  sees "by email".
- **Taken once:** each mail is recorded in `incoming_mail` by a hash of its reply address and its
  `Message-ID` (or the whole mail), in the transaction that stores the reply (`onStored`) or the
  refusal, for 60 days, as long as a mail to its reply address is read at all. A mail read again
  after a crash, put back in the inbox or sent again is set aside.
- **Refused with a notice to the account only:** a mail from another address, to an expired
  address, too big, empty, too long, holding the email's links that sign its reader in, or from
  someone whose role needs MFA they haven't set up or who may no longer reply, is refused, and the
  person is told why at their account's address, never at the address the mail came from, at most
  ten times an hour, without quoting the mail, marked as an automatic answer (`Auto-Submitted:
auto-replied`) so an out-of-office reply leaves it alone. Expired reply addresses are kept 30
  days more for that. Auto-replies, bounces, mails without a token and mails for a deactivated
  account are moved without a word, so nothing answers a machine. The emails about requests are
  marked as sent by a machine (`Auto-Submitted: auto-generated`), so an out-of-office reply leaves
  them alone instead of reaching the request as the person's reply.
- **The text as it was written:** the reply is cut above the marker line, without the quote's
  header or a signature, and stored as Markdown in which every character stays literal: nothing in
  a mail becomes formatting, HTML, a link Markdown wouldn't make or a mention. A mail without a
  marker or a quote is kept whole: some people set their mail app not to quote. A reply that would
  show the email's sign-in or answer links to everyone on the request is refused instead (a mail
  app that doesn't quote can leave the email in it).
- **Files as the person's uploads** (added on 2026-12-11, with files in emailed replies): the files
  of a mail are uploaded as its person through the service every upload goes through, so they meet
  every rule of a file attached on the page, only once the reply's own checks pass (a refused
  reply uploads nothing), and are claimed with the reply. They're the files the
  person attached and the images shown in what they wrote above the marker line; an image shown
  only in the quoted email is the email's, not theirs, and one in a signature the mail app marks
  (Gmail, Outlook, Thunderbird) is the signature's, left out like its text. A file that can't be added is left out, and
  the reply added without it, and its person told which, at their account's own address; a mail with files and no text is refused, as the page asks for text.

## Consequences

- Someone who can send mail as the person's address and has the token (from an email about the
  request in a mailbox someone else reads, a forwarded email, or a reply they were copied on) can
  add a reply as them. With the email itself they could already sign in with its links, which give
  more, for 14 days; the reply address lives 30. A mail host that doesn't check the senders it
  accepts makes the first part easier; Adiutor doesn't read the host's own checks (SPF, DKIM,
  DMARC), which differ from host to host.
- The token is in each email's `Message-ID` too, a header that mail servers log and that message
  trace tools show to people who can't read the mail, such as a mail host's administrators, for
  every email sent, whether or not anyone replies. Someone who can read those logs and send mail as
  the person can add a reply as them. This is accepted, to keep replies sent to the plain address
  working: the 30 days and the ending with the person's sign-in links bound it (reviewed
  2026-12-11).
- The email's sign-in and answer links are recognised written out, percent-encoded or as
  Proofpoint's older link checker rewrites them. A mail gateway that turns every link into an ID of
  its own hides them, so a mail app that doesn't quote, behind such a gateway, could still show them
  to everyone on the request; the marker line and the quote keep the email out of most replies.
- Escaping every punctuation mark makes the stored text longer than the mail's, so a reply full of
  punctuation reaches the limit of a reply sooner than one typed on the page.
- Replies arrive at the next tick: within a minute when the operator ticks every minute.
- Formatting someone used in their mail app is lost. A signature's logo from a mail app that
  doesn't mark its signature (Apple Mail) is taken as a file like a pasted screenshot, since
  nothing tells the two apart.
- The notice of files left out names each file as the mail named it, as emails about requests
  name the files people attach. Someone who has a person's reply address and fakes their `From`
  line can choose those names, a line of text in an email the staff's domain sends, at most ten an
  hour and only to the account's own address (accepted, reviewed 2026-12-11).
- The `Processed` folder grows; the operator empties it.
- A mail the job fails to read or take three runs in a row, about 3 minutes, is moved to `Processed`
  unread, so it never holds up the replies behind it for long. A mail server or database that fails
  for longer can set aside a real reply that way, and its person isn't told; the staff Admins are,
  by the alert for a job that fails three runs in a row (accepted, reviewed 2026-12-11).

## Alternatives considered

- **A mail provider's inbound webhook:** tied to one provider, and every host needs a public
  address for it.
- **The token alone, without the `From` check:** a forwarded email would let anyone reply.
- **HTML turned into Markdown with its formatting:** a mail would choose the markup a page renders.
