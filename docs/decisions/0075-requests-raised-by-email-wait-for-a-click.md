# 0075. Requests raised by email wait for a click

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Replies by email ([decision 0072](0072-replies-by-email-act-as-their-person.md)) are taken only
with a reply address's token, which the emails about a request carry. People also write to the
support address itself to ask for something new, and until now such a mail was set aside without a
trace. A mail's `From` line is easy to fake, so a mail without a token says nothing about who sent
it: raising it as the account its `From` line names would let anyone raise requests as anyone at a
company, with the emails, webhooks and subscriptions that follow, and an answer sent to the address
it came from would carry someone else's words to whoever's address was faked.

## Decision

How it works is in [Email](../email.md#incoming-mail) and [Requests](../requests.md#emails). The
choices behind it:

- **Held, never raised at once:** a mail to the support address without a working token is held
  when it isn't automatic, has one `From` line, and that address is an active account's own that
  may raise requests in at least one active company (an Admin or Client of a company). Anything
  else is set aside without a word, as before: nothing answers a stranger or a machine. A staff
  member's mail gets nothing either: a mail they forward would be raised for the person who wrote
  it, which needs choosing that person ([decision 0047](0047-staff-raise-a-request-for-someone.md)).
- **Confirmed through the account's own address:** an email goes to the address the account has,
  never to the address the mail came from, asking whether to raise it. It names the support address
  and when the mail came, never the mail itself (its subject, text or files), so a faked `From` line
  makes Adiutor say only that a mail came from that address. Its link holds a 256-bit token, stored
  only as a hash and made when the email is sent (a later email replaces it), that works for 7 days
  and ends with the person's sign-in links, as a reply address does. The email is marked as an
  automatic answer (`Auto-Submitted: auto-replied`).
- **A page that reads, and a button that raises:** the link opens a public page (`/mail/<token>`)
  that acts for its person alone, without a session, like the Approve and Deny links of
  [decision 0033](0033-solutions-the-company-approves.md). Opening it changes nothing: it shows the
  mail as it will be raised (its title, its text, its files and those left out) and, for someone at
  more than one company, which company to raise it in. A link that doesn't exist counts against the
  visitor's address, so tokens can't be guessed.
- **Raised as the person, through the service:** the button raises the request with `raiseRequest`
  as the person, loaded with `loadActor`, so every rule of raising holds then: the permission, a
  deactivated company, the type, the lengths and the hourly limit, and the emails and webhooks that
  follow. A role that must set up MFA first is told to. The request is marked "by email", gets the
  mail's subject as its title (else its text's first line) and the type a staff Admin chose for
  requests raised by email (Settings › Requests; while that type is archived, the first in the
  list). It starts without the company's custom fields, required ones too
  ([decision 0078](0078-custom-fields.md)): a mail can't fill them in, so its person or the staff
  fill them in on the request. The held mail is marked used in the request's own transaction, so
  pressing twice raises once.
- **A mail that names a request becomes a reply to it:** people copy a request's number (`AD-1234`)
  into a new mail's subject rather than answer an email about it. A mail whose subject holds the
  number of a request its person may reply to now (the staff's prefix in any case, standing on its
  own; the first such number) is held as a reply to that request instead, and confirmed the same
  way: the email names the request by its number, the page shows the request and the reply, and
  the button adds it with `replyToRequest` as the person, marked "by email", so every rule of a
  reply holds then (their access, a deactivated company, the length, the hourly limit), as for a
  reply by email (decision 0072). A number they can't reply to (another company's request, one
  they can't see, one that doesn't exist, or one with an old prefix) names nothing: the mail is
  held as a new request with its subject as the title, and nothing tells whether that request
  exists. The page names the request once the mail was added to it, and otherwise only while they
  may reply there.
- **The text as it was written:** the mail's text is read as a reply's is (decision 0072): cut
  above a quoted email, without a signature, stored as Markdown in which every character stays
  literal. A mail that can't become a request as it is (too big, without text, too long, or holding
  the sign-in links of an email) is still held, so its person learns why on the page, and keeps no
  files.
- **Files kept apart until the click:** the files are not uploads until the request is raised: an
  upload made when the mail arrives would count against its person's limits whoever sent it, and
  unsent uploads are deleted after a day, before the link would be used. Each file that passes the
  checks that need no reading (attaching on, its type, not empty, its size, at most ten) is stored
  under a key made from its row's ID, with its name and size. On the click each is uploaded as the
  person through the service every upload goes through, so it meets every rule of a file attached
  on the page then, and is claimed with the request; a file refused then, or missing from the
  storage, is left out and named on the page. As for an upload, each file's row is stored before
  the file is written, and the mail counts as held only once its files are, so a run that stops
  midway leaves nothing the hourly jobs can't find. Held files are deleted once their mail is used,
  and by the hourly files job once it has expired or was left unfinished.
- **Bounds:** at most ten held mails per person an hour, and no more bytes of held files per person
  a day than they may upload; past that a mail is set aside, or a file left out, without a word.
  Each mail is held once (its `incoming_mail` row), whoever reads it again. A held mail's title and
  text are cleared once it's used (the request or the reply holds them then) and within the hour
  once its link expires or ends; the rest is kept 30 days, for its page to say what became of it,
  then deleted.

## Consequences

- Someone who fakes the `From` line of a person at a company can have Adiutor email that person up
  to ten times an hour, at their own address, saying a mail came from it. Nothing is raised unless
  the person presses the button on a page that shows them the mail first.
- The same faker can have Adiutor store files, up to a person's daily upload total, for 7 days; the
  storage holds them under keys of their own, and they never reach a request unless the person
  raises it.
- A person who presses the button without reading raises what someone else wrote, as their own
  request. The page shows the mail and the email says to ignore a mail they didn't send; this is
  accepted, as for any link someone presses.
- Someone with the person's mailbox can raise requests as them for 7 days per link, which the
  mailbox's sign-in links already allow, with more.
- A mail is raised only once its person is back at their mailbox: the request waits for them, not
  for the staff.
- Formatting someone used in their mail app is lost, as in replies by email.
- A mail meant as a new request whose subject happens to name a request its person may reply to
  becomes a reply to that request; the email and the page say which request before anything is
  added, so its person can raise it on the page instead.
- Someone who fakes the `From` line and knows a request's number can have the email name it, only
  to a person who can already read that request.

## Alternatives considered

- **Raising at once, trusting the `From` line:** anyone could raise requests as anyone at a
  company; a mail host's sender checks (SPF, DKIM, DMARC) differ from host to host, and Adiutor
  doesn't read them.
- **Answering the address the mail came from:** a faked `From` line would make Adiutor send mail
  to whoever's address was faked, quoting someone else.
- **Uploading the files when the mail arrives:** a faked mail would use its person's upload limits,
  and the uploads would be deleted before most links were used.
- **Holding every mail as a new request, whatever its subject names:** the staff would merge the
  requests people raise about something they already asked, by hand.
- **A choice on the page between a new request and a reply:** a page that offered both would need
  the person to understand the difference before they press anything, for a mail whose subject
  already says which request it's about.
