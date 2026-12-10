# 0068. Reserved hours in bundles, with a balance that's worked out

- **Status:** Accepted; what a company sees of its reserved hours is decided in
  [0069](0069-what-companies-see-of-their-hours.md)
- **Date:** 2026-12-09

## Context

The staff reserve hours for companies, a few at a time, sometimes for a stretch of months and
sometimes without an end. With time logged on requests
([decision 0066](0066-time-logged-on-requests.md)), the staff want to see what a company has left
of the hours reserved for it, which bundle each hour came out of, and how much expired unused.
Hours are sometimes reserved after the work started, a bundle gets corrected when what was agreed
changes, and the time itself is corrected after it's logged. Invoices, prices and payments stay
outside Adiutor, and so do words of buying and paying: companies shouldn't be reminded that they
paid the staff.

## Decision

How it works is in [Logged time and reserved hours](../hours.md). The choices behind it:

- **Bundles:** the staff who keep reserved hours (`hours:manage`: staff Admins, Managers and
  Finance) add a bundle to a company: the hours reserved, a first day, an optional last day, an
  optional reference (such as an order number) and an optional note for the staff. No prices.
  Every staff role reads them (`hours:view`). Bundles of a deactivated company can still change.
- **The balance is worked out, never stored:** counted time, rounded, is taken off the bundle
  that ends first (one without a last day last, then the one that started first). What's left
  after a bundle's last day expires. Time can go over, below zero, and the next bundle to start
  makes that up first. Time worked before a company's first bundle starts is never taken off.
  Bundles that start later are counted apart. The walk is one pure function
  (`hoursBalance` in `src/lib/hours/balance.ts`), from the bundles and the counted minutes per
  day, so the server and the bundle dialog's preview agree.
- **Bundles keep their history:** every change, the first one too, leaves the bundle as it then
  is in `hours_bundle_version`, with who made it, and an audit event. A removed bundle keeps its
  row, stays listed and counts for nothing. A change sends the version it started from and is
  refused when the bundle changed meanwhile.
- **Locks:** a change checks the actor's rights before its transaction, then locks only the
  bundle's row; never the company's, so bundles and request work never wait on each other. The
  cap of 200 bundles a company keeps is counted without a lock, so two adds at the same moment can
  pass it by one: it bounds the work a balance does, nothing more.
- **One low limit** for every company (`hours.low_minutes`, 2 hours to begin with): a balance
  below it is low.
- **Only while logging time is on:** off, the Hours tab and the balance on a request's Time card
  are gone, and changes to bundles are refused; bundles are kept.
- **Staff-only for now:** the Hours tab and the balance are for the staff. What a company's
  people see of their hours is a later decision.

## Consequences

- A correction of time or of a bundle, or a bundle added with a first day in the past, needs no
  repair: the next read works the balance out again.
- Reading a balance reads the counted minutes of every day the company has time on; that's one
  grouped query per company, cheap at the sizes Adiutor serves.
- A bundle added with a first day in the past takes off the time counted since that day at once,
  so its dialog says what the balance becomes before it's added.
- The `hours_bundle_version` rows are what a later screen or report can show of how bundles
  changed; the audit log is cleaned after a year and Finance can't read it.

## Alternatives considered

- **A stored balance, updated with every change:** every correction, backdated bundle and
  expiry would need code that repairs it, and a missed case would leave a wrong number.
- **One running total per company, without bundles:** simpler, but expiry and "which bundle
  covered this" can't be answered.
- **Taking time off the oldest bundle first:** hours that expire would go unused while ones that
  never expire were used up.
- **A low limit per company:** left out of the first version; one limit covers what's asked.
