# 0095. A time format for the platform and each person, 24-hour from the start

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

How a time was written followed the language alone, so everyone who read Adiutor in English (US) saw
AM and PM, and nobody could change it: the only way to a 24-hour clock was to read Dutch or Spanish.
Which clock someone reads is a habit of its own. Many people read English and write 14:05.

## Decision

- **The platform has a default time format** (`staff.default_time_format`): Automatic, 12-hour or
  24-hour, which staff Admins choose on Settings › General. Automatic leaves the clock to each
  person's language.
- **It's 24-hour until it's changed,** on new installations and existing ones. Everyone who read
  English (US) sees 14:05 after the update, until a staff Admin or they themselves choose otherwise.
- **Each person can choose 12-hour or 24-hour** (`user.time_format`), which wins over the default.
  Nobody's is filled in: without one they follow the default, also after it changes.
- **Rendering reads a cookie,** like the language and the time zone
  ([0030](0030-times-in-each-persons-own-time-zone.md)): `adiutor.time-format` mirrors the account's
  choice, set at sign-in and whenever it's saved, and removed at sign-out. Emails use the recipient's
  choice (`recipientTimeFormat`).
- **One place writes times.** `timeFormats()` gives next-intl its named formats, and pages show a time
  only through the reader's times (`useReaderTimes()`, `getReaderTimes()`), so no page can forget the
  format. `formatDateTime`, for emails, can't be called without one.
- **A choice between two short values can sit on its row.** It adds to
  [0083](0083-settings-as-rows.md): a setting whose values need no explanation is a toggle on the row
  (`SettingChoice`), which saves at once, instead of a dialog with two options in it.
- **Business hours get a time field of our own** (`TimeField`). The browser's `type="time"` follows
  the device's clock, so it would show AM and PM beside a page that doesn't.

Details: [Time format](../i18n.md#time-format) and
[Which time format](../email.md#which-time-format).

## Consequences

- Choosing a format loads the page afresh, so no page kept alive shows times the old way. Someone's
  other tabs follow on their next page, and other browsers at their next sign-in there, as with the
  language and the time zone.
- What other systems read keeps its form: the API and webhooks send ISO times, and the CSV files and
  graphs hold only days and months.
- When the database can't be read, an error page leaves the clock to the language.
- A typed time is read whichever clock someone chose, so "9 pm" and "21:00" both work.

## Alternatives considered

- **Automatic from the start:** nothing would change after an update, but the platform would keep
  showing what this change is for until someone found the setting.
- **More languages instead,** such as English (UK): the clock would come with other spellings and
  dates, and everyone would have to change their language to change their clock.
- **Follow the device's clock:** pages and emails are written on the server, which doesn't know it.
- **Only a choice per person:** signed-out pages, and emails to people who never chose, would keep
  the language's clock.
