/**
 * @file What a graph of a report is drawn from (decision 0070): its series
 * and its points, which the page prepares in the reader's language, so the
 * graphs in this folder only draw. Free of Recharts, so a page can build its
 * graph's data without loading it.
 */

/**
 * The colours a series can have, as theme tokens: the three for series
 * (always used in this order) and the statuses, for a graph of outcomes.
 */
export const CHART_COLOURS = ['chart-1', 'chart-2', 'chart-3', 'success', 'danger'] as const;

/** One of {@link CHART_COLOURS}. */
export type ChartColour = (typeof CHART_COLOURS)[number];

/** One series of a graph: a set of bars or a line. */
export interface ChartSeries {
  /** Its key in each point's `values` and `shown`. */
  key: string;
  /** Its name, in the legend and the tooltip. */
  label: string;
  /** Its colour. */
  colour: ChartColour;
  /**
   * The stack it's part of: series with the same stack are drawn on top of
   * each other, in their order; without one, a series has its own bar.
   */
  stack?: string;
}

/** One point along the graph's axis: a month, or a company. */
export interface ChartPoint {
  /** What identifies it, e.g. the month as `YYYY-MM`. */
  key: string;
  /** Its label on the axis, short (e.g. `Mar`). */
  label: string;
  /** Its name in full, at the top of the tooltip (e.g. `March 2026`). */
  title: string;
  /** Each series' value, by the series' key; a missing one is 0 in a bar graph, and a gap in a line. */
  values: Readonly<Record<string, number>>;
  /** Each series' value as the tooltip shows it, by the series' key (e.g. `12 h 30 min`). */
  shown: Readonly<Record<string, string>>;
}

/**
 * A colour as a CSS value, which follows light and dark mode by itself.
 *
 * @param colour - The colour.
 * @returns The CSS variable that holds it.
 */
export function colourValue(colour: ChartColour): string {
  return `var(--${colour})`;
}

/** The class that fills a swatch in each colour, written out so Tailwind finds it. */
export const SWATCH_CLASSES: Readonly<Record<ChartColour, string>> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  success: 'bg-success',
  danger: 'bg-danger',
};
