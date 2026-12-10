/**
 * @file ChartTooltip: what a graph shows of the point under the pointer, or
 * the one the arrow keys reached: its name in full, then every series' value
 * as the page wrote it, in a raised layer like a menu.
 */
import cn from '@/lib/cn';

import { type ChartPoint, type ChartSeries, SWATCH_CLASSES } from './series';

/**
 * Props for {@link ChartTooltip}.
 */
interface ChartTooltipProps {
  /** The graph's points, in their order. */
  points: readonly ChartPoint[];
  /** The graph's series, in their order. */
  series: readonly ChartSeries[];
  /** Whether a point is active; Recharts sets it. */
  active?: boolean;
  /** Which point is active, as a string; Recharts sets it. */
  activeIndex?: string | null;
}

/**
 * The tooltip of a graph, given to Recharts' `Tooltip` as its content, which
 * tells it which point is active; nothing while none is.
 */
export default function ChartTooltip({
  points,
  series,
  active = false,
  activeIndex = null,
}: ChartTooltipProps) {
  const point = active && activeIndex !== null ? points[Number(activeIndex)] : undefined;
  if (!point) {
    return null;
  }
  return (
    <div className="min-w-40 rounded-lg border border-border bg-raised px-3 py-2 text-sm text-foreground shadow-lg">
      <p className="font-medium">{point.title}</p>
      <dl className="mt-1 flex flex-col gap-0.5">
        {series.map((entry) => (
          <div key={entry.key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn('size-2.5 shrink-0 rounded-sm', SWATCH_CLASSES[entry.colour])}
            />
            <dt className="text-muted-foreground">{entry.label}</dt>
            <dd className="ms-auto ps-4 tabular-nums">{point.shown[entry.key]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
