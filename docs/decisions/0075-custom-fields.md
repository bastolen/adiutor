# 0075. Custom fields

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The staff need facts on a request that a title and a description don't hold in a form they can rely
on: an order number, a version, the environment something broke in, the root cause they found. Some
of these the company knows when it raises the request; others are the staff's own notes, which a
company shouldn't read. A free text in the description gets forgotten or written differently every
time, and nothing can be done with it later.

## Decision

How it works is in [Requests](../requests.md#custom-fields). The choices behind it:

- **Rows that staff Admins define,** like request types
  ([decision 0027](0027-request-types-the-staff-manage.md)) and tags
  ([decision 0073](0073-tags-are-the-staffs.md)): `request_field` and its options, changed only
  through `src/server/requests/fields.ts` (`staff:manage`, an audit event per change), archived,
  never deleted, each with a key that never changes.
- **Six kinds, fixed once added:** short text, long text (plain text), number, date, a choice of
  one or several, and yes or no. The kind, who fills a field in and whether a choice takes several
  can't change afterwards: that would change what stored values mean, or who has already seen them.
- **Filled in by the company or by the staff only.** A company field is asked when a request is
  raised and may be required; its Admins and Clients change it while the request is open. A staff
  field reaches only readers with `requests:view-internal`, filtered in the services, and its
  history entries are `staff_field`, in `STAFF_ONLY_ENTRY_KINDS`. Who may change a value comes from
  `mayEditField` alone.
- **Typed values, one column per kind,** in `request_field_value` and `request_field_choice`,
  checked against the field's kind and limits; a number keeps every digit and never passes through
  a JavaScript number.
- **Request work:** values change only through `changeRequestFields` (through `changeRequest`), so
  it's allowed while signed in as a user and records the staff member; the form sends what each
  value was: a field the editor left alone keeps a colleague's change, and one they changed that
  was changed meanwhile is refused rather than overwritten. Each change is an entry in the history
  with its old and new value in one written form, which webhooks read too.
- **Webhooks hear of fields only by choosing them** (`fields`,
  [decision 0046](0046-webhooks.md)), the staff's own fields included, with the request's fields in
  each JSON delivery to them.

## Consequences

- Every new place that shows a request's fields to someone at a company must leave the staff's own
  fields out in the service.
- A field or option that's no longer wanted is archived, and its key isn't free again.
- Values filled in when raising leave no history entry, so the history can't say who filled them
  in: whoever raised the request did.
- Fields per request type, filtering by a field and reports by field aren't there yet.

## Alternatives considered

- **Fields per request type from the start:** more to set up and explain before anyone has used one
  field; the same fields for every type cover the common case, and types can be added to a field
  later.
- **Values as text in one column:** simple, but numbers and dates couldn't be sorted or summed
  later, and every reader would parse them again.
- **Kinds that can change:** stored values would need converting, and a field the company had
  filled in could turn into a staff field, or back, after people had seen it.
- **Rich text in a long text:** a field holds a fact, not a conversation; Markdown stays for the
  texts of a request.
