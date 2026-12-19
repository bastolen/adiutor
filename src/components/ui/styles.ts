/**
 * @file Class names shared by the UI components.
 */

/** The focus ring every interactive element shows when focused by keyboard. */
export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * The item the keyboard or the pointer is on in a menu or a select's list
 * (Radix's `data-highlighted`, which follows focus): a subtle fill and an
 * inset 2px outline in the ring colour. The fill alone is 1.13:1 against the
 * panel in light mode and 1.21:1 in dark mode, and forced-colours mode drops
 * it; the outline is 7.5:1 and 7.3:1 (WCAG 1.4.11) and forced-colours mode
 * draws it in a system colour.
 *
 * Don't add `outline-none` or `outline-hidden` to the item: both switch
 * Tailwind's outline style off for the element (`--tw-outline-style`), so
 * `outline-2` would draw nothing, and `outline-hidden` would outline every
 * item in forced-colours mode. An item that isn't highlighted has no focus,
 * so there's no outline to hide.
 */
export const highlightedItem =
  'data-highlighted:bg-raised-muted data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring';

/**
 * The cue for the current item of a navigation (`aria-current`: the page in
 * the sidebar, a tab, a filter, a page number, the rows per page) that
 * doesn't rely on colour. Those items stand out by a fill, a shadow or a
 * coloured line, which forced-colours mode (Windows High Contrast and other
 * contrast themes) replaces with system colours, so in that mode the current
 * item gets an inset 2px outline instead, the cue {@link highlightedItem}
 * gives a menu's item, drawn in a system colour.
 *
 * It applies only in forced-colours mode and only to an item with
 * `aria-current`, so a component adds it to every item, like
 * {@link focusRing}. While the item has keyboard focus the focus ring (also
 * an outline) shows instead. As with `highlightedItem`, never add
 * `outline-none` or `outline-hidden` to the item.
 */
export const currentItem =
  'forced-colors:aria-[current]:not-focus-visible:outline-2 forced-colors:aria-[current]:not-focus-visible:-outline-offset-2';

/**
 * The forced-colours cue of a pressed toggle button (`aria-pressed`) whose
 * look is a background the mode removes: {@link currentItem}'s outline.
 */
export const pressedItem =
  'forced-colors:aria-pressed:not-focus-visible:outline-2 forced-colors:aria-pressed:not-focus-visible:-outline-offset-2';

/**
 * Styles shared by text inputs and select triggers. The text is 16px
 * (`text-base`) on every device, never smaller: iOS Safari zooms the page in
 * when a field with smaller text gets focus. The line height stays 20px
 * (`leading-5`), so fields keep their height.
 */
export const fieldControl =
  'w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-base leading-5 text-foreground shadow-xs transition-colors placeholder:text-muted-foreground hover:border-foreground/60 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/40 disabled:bg-muted disabled:text-muted-foreground';

/**
 * The widest a running text gets, so a line never runs across a whole card or
 * page (decision 0084): 75 times the width of a "0", which is about 95
 * characters of text in our font. For descriptions, notes and messages; what
 * someone wrote (a request's text) has the room of its column. It's in `ch`,
 * so it follows the text's size. `text-pretty` keeps a single word from ending
 * up alone on the last line, in browsers that know it.
 */
export const readableWidth = 'max-w-[75ch] text-pretty';

/**
 * The page's side gutter on a phone (16px, `px-4`), in pixels. Menus and
 * select lists keep at least this far from the screen's edges when they would
 * otherwise run off it (Radix's `collisionPadding`).
 */
export const SCREEN_GUTTER = 16;
