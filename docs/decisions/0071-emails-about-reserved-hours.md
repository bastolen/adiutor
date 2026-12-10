# 0071. Emails about reserved hours, from what an hourly check saw last

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

A company's balance of reserved hours is worked out every time it's read and never stored
([decision 0068](0068-reserved-hours-with-a-worked-out-balance.md)). The staff want its Admins, and
the staff who keep reserved hours, to hear when the hours run low or are used up, when a bundle is
about to expire with hours left, and when hours are added. Nothing marks the moment a balance
falls: it falls because time was logged or corrected, a bundle expired, was changed or removed,
or the low limit moved, and a backdated bundle can change it in the past. Each email must go out
once, and never for old news.

## Decision

How it works is in [Logged time and reserved hours](../hours.md#emails-about-reserved-hours). The
choices behind it:

- **An hourly check, not the changes:** the `reserved-hours` job works out each company's balance
  and compares it with what it saw last time, kept in `company_hours` (the level and the counted
  minutes). Bundles and time stay free of email code, and every way a balance can fall is caught
  the same way.
- **Low and used up only when logged time caused it:** the news goes out when the level fell and
  the total of counted time on the company's requests rose since the last check. A balance that
  falls because hours expired, a bundle was reduced or removed, or the low limit was raised is
  noted without an email: the staff did that themselves, or the bundle's last day was known.
- **Bundles remember what they were told of:** `hours_bundle.added_told_at` once it was added,
  `hours_bundle.expiry_told_for` with the last day it was warned of, so a moved last day can be
  warned of again.
- **A first look tells nothing old:** the first check of a company notes its balance silently,
  and the migration marks every bundle that was there before as told of. While an email is
  switched off or the company is deactivated the check notes all the same, so turning it on
  again never sends old news. While logging time is off it does nothing.
- **Read again when sent:** each email is a queued job per person (`hours-notice`) that reads the
  company, the balance and the recipient again, and is skipped when the news is no longer true.

## Consequences

- An email can come up to an hour after the change that caused it.
- `company_hours` is a note of what was told, not a stored balance: nothing reads it to show a
  number, and losing a row only means one silent look.
- A correction that lowers the counted time and a later one that raises it again can send "low"
  twice; that needs the level to go back to enough in between, which is news too.

## Alternatives considered

- **Telling from the services that change time and bundles:** every change would need the old
  and new balance in its transaction, and expiry has no change to hang on.
- **Comparing the balance's `used`:** a backdated bundle raises it without anyone logging time.
- **A stored balance:** decision 0068 rules it out.
