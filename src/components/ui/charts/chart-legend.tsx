/**
 * @file ChartLegend: the names of a graph's series with their colours, above
 * the graph, so no series is told apart by its colour alone.
 */
import cn from '@/lib/cn';

import { type ChartSeries, SWATCH_CLASSES } from './series';

/**
 * Props for {@link ChartLegend}.
 */
interface ChartLegendProps {
  /** The graph's series, in their order. */
  series: readonly ChartSeries[];
}

/**
 * The legend of a graph with two series or more; a graph of one has none,
 * as its title names it.
 */
export default function ChartLegend({ series }: ChartLegendProps) {
  if (series.length < 2) {
    return null;
  }
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {series.map((entry) => (
        <li key={entry.key} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn('size-2.5 shrink-0 rounded-sm', SWATCH_CLASSES[entry.colour])}
          />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}
