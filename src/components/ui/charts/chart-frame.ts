/**
 * @file What every graph in this folder shares (decision 0070): the look of
 * its axes, the outline it shows while it has keyboard focus, the format of
 * the numbers on its value axis, and the hook that waits for the page to
 * hydrate before a graph measures its room. Only the graphs here use it.
 */
import { useSyncExternalStore } from 'react';
import { Global } from 'recharts';

// Recharts shows each graph's data to the Redux DevTools extension unless told not to.
Global.devToolsEnabled = false;

/** How the axes' text looks: small, in the secondary text colour. */
export const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };

/** The room around an upright graph's drawing, in pixels: the same for every kind, so graphs side by side line up. */
export const MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };

/** The classes of a graph's box: the outline its drawing shows while it has keyboard focus. */
export const FRAME_CLASSES =
  '[&_svg.recharts-surface]:outline-none [&_svg.recharts-surface:focus-visible]:outline-2 [&_svg.recharts-surface:focus-visible]:outline-offset-2 [&_svg.recharts-surface:focus-visible]:outline-ring [&_svg.recharts-surface:focus-visible]:outline-solid';

/** What a graph's values count: whole numbers, or hours. */
export type ChartUnit = 'count' | 'hour';

/**
 * Nothing to subscribe to: the value only changes from the server's to the browser's.
 *
 * @returns The function that unsubscribes, which has nothing to do.
 */
const subscribe = () => () => {};

/**
 * Whether the page has hydrated: false on the server and while hydrating.
 *
 * @returns Whether the graph can be measured.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * The numbers on a value axis, in the reader's language.
 *
 * @param locale - The reader's language.
 * @param unit - What the values count.
 * @returns The format.
 */
export function numberFormat(locale: string, unit: ChartUnit): Intl.NumberFormat {
  return new Intl.NumberFormat(
    locale,
    unit === 'hour'
      ? { style: 'unit', unit: 'hour', unitDisplay: 'narrow', maximumFractionDigits: 1 }
      : { maximumFractionDigits: 0 },
  );
}
