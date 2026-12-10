/**
 * @file The value axis of graphs that share one scale: its top rounded up to
 * even steps, so the axis reads 0, 2, 4, 6, 8 rather than 0, 2, 4, 7.
 * Free of Recharts, so it's tested on its own.
 */

/** The steps an axis may count in, times a power of ten. */
const STEPS = [1, 2, 5, 10] as const;

/** About how many steps an axis shows above zero. */
const TICK_STEPS = 4;

/**
 * An even scale from zero that reaches at least `max`: the smallest step of
 * 1, 2 or 5 times a power of ten that gives at most four steps, and the ticks
 * it makes. Counts never get a step below 1.
 *
 * @param max - The largest value the graphs show.
 * @returns The axis's top and its ticks, from zero.
 */
export function evenScale(max: number): { top: number; ticks: number[] } {
  const rough = Math.max(max, 1) / TICK_STEPS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, (STEPS.find((each) => each * power >= rough) ?? 10) * power);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let tick = 0; tick <= top; tick += step) {
    ticks.push(tick);
  }
  return { top, ticks };
}
