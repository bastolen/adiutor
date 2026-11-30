---
title: 'Keyboard use'
description: 'Working through Adiutor with the keyboard alone: the general rules and the keys for menus, dialogs, the editor, tables, the board and files.'
sidebar:
  order: 7
---

This page is for everyone who uses Adiutor without a mouse, with a keyboard or a screen reader. It lists the rules that hold everywhere, then the keys for each place. Everything in Adiutor can be done with the keyboard alone, including moving a card on the board. On a Mac, `Ctrl` in a shortcut is `Cmd`.

## General rules

- **Focus is always visible.** The control that has focus has a ring around it. In a menu or a list, the option the keyboard is on is filled and outlined, so it shows without colour.
- **Tab order follows the page.** Tab goes forward and Shift+Tab goes back, in reading order. Controls that belong together are one stop, and the arrow keys move inside them: the formatting toolbar, a group of radio choices, a row of tabs, the pictures you can choose for your avatar.
- **Skip link.** The first Tab on a page shows **Skip to main content**; Enter moves focus to the page's content. While a staff member is signed in as a user, the banner **Signed in as someone else** comes first in the content, so the next Tab reaches **Back to my account**.
- **Escape closes the top layer** (a menu, a list of choices, a dialog, the large editor, the file viewer, the mention list) and gives focus back to the control that opened it. With two layers open, such as the mention list inside the large editor, the first Escape closes the one on top.
- **Focus never falls to the top of the page.** When the control you used goes away, focus moves to a sensible place: after you remove a row, to its card's heading; when a button swaps for another (**Unsubscribe** and **Subscribe**), to the new one; after you send a reply that removes its button, to the **Conversation** heading; when the page's pagination control you used disappears, to the current page; after you follow a link to a card on the same page, to that card's heading.
- **Busy buttons keep focus.** A button that is saving stays focusable and says it is busy, and presses are ignored until it is done. It is never disabled while you use it, which would send focus away. A button that has to wait, such as **Send a new code** counting down, stays focusable too.
- **Sticky bars don't hide focus.** A control you reach with Shift+Tab, or a card you jump to, is scrolled clear of the top bar, and of the banner when someone is signed in as a user.
- **Scrollable boxes are reachable.** A wide table, a block of code and the board's lanes are boxes that scroll sideways. They take Tab, show their ring, and scroll with the arrow keys.
- **Results are read out.** In the app, a success is a notification and an error is shown in place and as a notification. An error inside a dialog is shown only in the dialog and takes focus, so a screen reader reads it each time it comes.

## Menus and lists of choices

| Where                                                                                                                    | Key                                   | What it does                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A menu button (the account menu, **Sort**, a filter such as **Type**, **Show** on a conversation, **Move** on the board) | Enter, Space or Down                  | Opens the menu and focuses its first item (or the current choice).                                                                                                                                                                                                                                     |
| An open menu                                                                                                             | Up, Down                              | Moves through the items, stopping at the ends. Home and End go to the first and last. Typing a letter jumps to a matching item.                                                                                                                                                                        |
| An open menu                                                                                                             | Enter or Space                        | Picks the item. A sort or filter closes the menu and the button keeps focus, now naming the choice ("Type: Hotfix"). A checkbox item such as **Replies** under **Show** is ticked with Space and the menu stays open.                                                                                  |
| An open menu                                                                                                             | Escape                                | Closes it without a change and focuses its button.                                                                                                                                                                                                                                                     |
| The theme row of the account menu, and of the theme and language menu on the sign-in pages                               | Left, Right                           | Moves between **System**, **Light** and **Dark**. Enter chooses and keeps the menu open. Down moves on to the languages.                                                                                                                                                                               |
| The theme and language menu, on a language                                                                               | Enter                                 | Reloads the page in that language.                                                                                                                                                                                                                                                                     |
| A short list of choices (a role, a status)                                                                               | Enter, Space or the arrows            | Opens the list on the current choice. Up and Down browse, and nothing is saved while you browse. Enter picks the option, and Escape leaves it as it was. A role or status select saves the pick at once; a select inside a form waits for the form's save button. Focus stays on the field either way. |
| A long list of choices (more than ten options, such as a time zone, a company or a person)                               | A letter, Down, Up, Enter or Space    | Opens it with a search field that has focus. A letter you typed on the closed field starts the search.                                                                                                                                                                                                 |
| The search of an open long list                                                                                          | Type                                  | Filters the options at once and makes the first match active. A screen reader hears how many options match.                                                                                                                                                                                            |
| The search of an open long list                                                                                          | Up, Down, PageUp, PageDown, Home, End | Moves the active option one, ten, or to the first or last.                                                                                                                                                                                                                                             |
| The search of an open long list                                                                                          | Enter                                 | Picks the active option and focuses the field.                                                                                                                                                                                                                                                         |
| The search of an open long list                                                                                          | Escape or Tab                         | Closes it without a change and focuses the field.                                                                                                                                                                                                                                                      |
| Choices that are one group of radio buttons (a webhook's format, an avatar picture)                                      | Up, Down                              | Moves and chooses within the group. Tab leaves the group as one stop; nothing is saved until you press the group's own button, such as **Save picture**.                                                                                                                                               |
| Tabs inside a page (**Reply** and **Internal note**)                                                                     | Left, Right                           | Moves to the next tab and opens it. Home and End go to the first and last. Tab goes into the open tab.                                                                                                                                                                                                 |
| The tabs that are pages of their own (a company's sections, Settings, the account, a user)                               | Tab, Enter                            | Enter on a tab link opens its page and focus stays on that tab, now the current one.                                                                                                                                                                                                                   |
| The mobile menu (**Open menu**)                                                                                          | Enter, Escape                         | Opens it on the current page's link, keeps Tab inside it, and Escape closes it and focuses **Open menu** again. In its account menu, the first Escape closes the account menu and the second the mobile menu.                                                                                          |

## Dialogs

| Key            | What it does                                                                                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On opening     | Focus moves into the dialog: to its first control, or, in a confirmation, to the button that changes nothing (**Cancel**, or **Keep request** when the action is cancelling a request), so the safe choice is the one Enter picks. The page behind is not reachable. |
| Tab, Shift+Tab | Cycle through the dialog's controls and never leave it.                                                                                                                                                                                                              |
| Escape         | Closes the dialog without a change and focuses the button that opened it.                                                                                                                                                                                            |
| Enter          | Submits the dialog's form, such as a password in **Deactivate your account?**. A wrong answer is shown in the dialog, takes focus, and one Escape still closes the dialog.                                                                                           |
| Space          | Ticks the focused checkbox, such as a person in **Change who’s subscribed**.                                                                                                                                                                                         |

Destructive actions always ask first in a confirmation dialog that you answer with its safe button or the action's button.

## Notifications

| Key        | What it does                                                                      |
| ---------- | --------------------------------------------------------------------------------- |
| F8         | Jumps to the **Notifications** region.                                            |
| Tab, Enter | Tab reaches a notification's **Dismiss notification** button; Enter dismisses it. |

A success notification disappears by itself after 6 seconds, an error after 10.

## The Markdown editor

The editor in the description and reply forms follows the same rules as other fields, so nobody gets stuck in it.

| Key                                                 | What it does                                                                                                                                                                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tab, Shift+Tab                                      | Always leave the text, also in a list or a table. Order: the toolbar, the text, **Attach files**, the send buttons.                                                                                                       |
| Shift+Tab from the text                             | Reaches the **Formatting** toolbar, which is one stop.                                                                                                                                                                    |
| Left, Right, Home, End (toolbar)                    | Moves between the toolbar's buttons. Pressing a button gives focus back to the text; **Link** and **Heading** open a dialog or menu whose Escape returns focus to their button.                                           |
| `Ctrl+B`, `Ctrl+I`                                  | Bold, italic.                                                                                                                                                                                                             |
| `Ctrl+Shift+S`, `Ctrl+E`                            | Strikethrough, code.                                                                                                                                                                                                      |
| `Ctrl+Alt+0`                                        | Normal text.                                                                                                                                                                                                              |
| `Ctrl+Alt+1` to `6`                                 | Heading, subheading, and smaller headings from 3 on.                                                                                                                                                                      |
| `Ctrl+Shift+7`, `8`, `9`                            | Numbered list, bullet list, list of things to do.                                                                                                                                                                         |
| `Ctrl+Shift+B`, `Ctrl+Alt+C`                        | Quotation, block of code.                                                                                                                                                                                                 |
| `Ctrl+]`, `Ctrl+[`                                  | Nest or lift a list item. Tab doesn't, because it leaves the text.                                                                                                                                                        |
| `Shift+Enter` or `Ctrl+Enter`                       | A line break inside a paragraph.                                                                                                                                                                                          |
| `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`                | Undo, redo.                                                                                                                                                                                                               |
| Typing `@`                                          | Opens **People to mention** at the cursor. Focus stays in the text, which points at the option the arrow keys are on.                                                                                                     |
| Up, Down (mention list)                             | Moves through the people, around at the ends.                                                                                                                                                                             |
| Enter (mention list)                                | Mentions the person.                                                                                                                                                                                                      |
| Escape (mention list)                               | Closes the list and leaves what you typed as text. In the large view, the first Escape closes the list and the second the view.                                                                                           |
| Tab (mention list)                                  | Leaves the text and closes the list.                                                                                                                                                                                      |
| **Large view** button, Enter                        | Opens the editor in a dialog with focus in the text and the cursor where it was. Tab goes through the dialog's close button, the toolbar and the text. Escape or the button again brings it back, with focus in the text. |
| **Edit description**, **Edit reply**, **Edit note** | Enter opens the editor with focus in the text. Tab goes to **Attach files**, **Save** and **Cancel**. **Save** or **Cancel** puts focus back on the edit button.                                                          |

More about the shortcuts and what Markdown does is on [Supported Markdown](/reference/markdown/#the-editor).

## Sending a reply

Tab from the text to **Attach files**, then to **Send reply** and, for the staff, the other ways to send, such as **Send and wait for the company**. On the **Internal note** tab the button is **Add note**. Enter on **Attach files** opens the file chooser, and a file waiting to be sent has its own **Remove** button; removing it moves focus back to **Attach files**. After **Send reply**, focus stays on the button, and the text is empty again. If sending removes the button you used, focus moves to the **Conversation** heading.

## Tables, filters and lists

| Where                                                    | Key                  | What it does                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sort** menu above a table                              | Enter, arrows, Enter | Opens the menu, moves through each sort in both directions, and sorts. The page reloads in place, and focus stays on the **Sort** button, which now names the sort.                                                                                                                                   |
| Filter menus such as **Type**, **Company**, **Priority** | Enter, arrows, Enter | The same. **All** comes first.                                                                                                                                                                                                                                                                        |
| Pagination                                               | Tab, Enter           | **Previous page**, the page numbers and **Next page** are links; where there is no previous or next page, the control is disabled. When the control you used goes away, such as **Next page** on the last page, focus moves to the current page.                                                      |
| **Show** and the order menu on a request's conversation  | Enter, arrows        | **Show** has checkboxes (**Everything**, **Replies**, **Status changes**, **Other changes**, and for the staff **Internal notes**): Space ticks and the menu stays open, Escape closes it. The next Tab reaches the order menu (**Oldest first**, **Newest first**). Both keep focus on their button. |
| Date range filters (logs)                                | Tab, Enter           | The order is **From**, **To**, **Apply**. Enter in either field applies the range and keeps the other filters.                                                                                                                                                                                        |
| A wide table or block of code                            | Tab, arrows          | The box takes focus; Left and Right scroll it.                                                                                                                                                                                                                                                        |
| **Copy code** on a block                                 | Tab, Enter           | The button comes before the code in the tab order. Enter copies, and the button says "Copied" and keeps focus.                                                                                                                                                                                        |
| **Show all 7 files** in the **Files** card               | Enter                | Shows every file and focuses the first one added.                                                                                                                                                                                                                                                     |

## The board

| Where                      | Key                  | What it does                                                                                                                                                                                                                            |
| -------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A card                     | Tab                  | From its link, Tab reaches its **Move** button (named after the request, such as "Move AD-3").                                                                                                                                          |
| **Move** menu              | Enter, arrows, Enter | Lists the lanes the card may go to. Enter on one moves the card and a notification says so. Escape changes nothing. A move to Done or Cancelled asks first.                                                                             |
| After a move               |                      | Focus goes to the card's **Move** button in its new lane, or to the lane's heading if the card is no longer shown.                                                                                                                      |
| **Jump to a lane** buttons | Tab, Enter           | One button per lane with its count. Enter scrolls the lane into view and focuses its heading. The row is hidden when all lanes fit on the screen. If that happens while a button in the row has focus, focus moves to the main content. |
| The lanes row              | Tab, Left, Right     | The row of lanes is a stop of its own while it scrolls sideways. The arrow keys scroll it.                                                                                                                                              |

Dragging a card with a pointer is an extra; every move can be done with the **Move** menu.

## Files

| Where                                  | Key         | What it does                                                                                                                                                                        |
| -------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A file's tile or row (**Open** _name_) | Enter       | Opens the file viewer, a dialog named after the file, with focus inside.                                                                                                            |
| The file viewer                        | Left, Right | Steps to the previous or next file. Ignored while you hold Ctrl, Cmd, Alt or Shift, and while focus is in a field or a video or audio player, which use the arrows themselves.      |
| The file viewer                        | Tab         | Reaches **Previous file**, **Next file** and **Download**. At the first or last file the button stays focusable and says it is unavailable.                                         |
| The file viewer                        | Escape      | Closes it and focuses the tile or row of the file shown last.                                                                                                                       |
| The **Files** card                     | Tab         | After a file's name: the link to the text it was sent with (**Description** or the reply), then its download. Enter on the link brings that text into view and focuses its heading. |

## Sign-in codes

The code fields on the sign-in, step-up and security pages have no keys of their own. They are ordinary text fields: Enter submits the form, and browsers and password managers can fill the code in. An authenticator or emailed code asks for a numeric keyboard on phones, and a backup code takes any characters.

## Other places

| Where                             | Key            | What it does                                                                                  |
| --------------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| Colour fields (staff Admins)      | Tab            | The swatch comes before the text, and a ring shows which of them has focus.                   |
| **Choose image** (logo)           | Tab, Enter     | Reached with Tab, with a visible ring, before **Upload logo**.                                |
| Subscribers on a request          | Enter or Space | The avatars button opens the list of names; Escape closes it and returns focus to the button. |
| **Subscribe** and **Unsubscribe** | Enter          | The button swaps for the other one and focus stays on it.                                     |

## Related

- [Supported Markdown](/reference/markdown/)
- [Writing replies](/using/writing/)
- [Following a request](/using/following-a-request/)
- [Finding your way](/using/finding-your-way/)
- [Files](/using/files/)
