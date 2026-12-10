/**
 * @file LineChart: a line graph of a report along the months, drawn in the
 * browser with Recharts (decision 0070), for what is a level at each month's
 * end rather than an amount in it, such as the requests still open, or a
 * typical time, such as the median time to a first reply. A month without a
 * value for a series is a gap in its line, never a zero. Like
 * `BarChart`, the page prepares everything a reader sees (the labels, the
 * series' names, every value as text, in the reader's language), and this
 * component only draws it: a line per series with a dot on each month, a
 * tooltip on hover and on the arrow keys, and the card's table under it
 * holding the same numbers. The page puts a `ChartLegend` above a graph of
 * two series or more.
 *
 * The graph is drawn once the page has hydrated, since it needs the width it
 * has; until then the space it takes stays empty, so nothing moves.
 */
'use client';

import {
  CartesianGrid,
  Line,
  LineChart as RechartsLineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import {
  type ChartUnit,
  FRAME_CLASSES,
  MARGIN,
  numberFormat,
  TICK,
  useHydrated,
} from './chart-frame';
import ChartTooltip from './chart-tooltip';
import { evenScale } from './scale';
import { type ChartPoint, type ChartSeries, colourValue } from './series';

/** The graph's height, in pixels: the same as an upright bar graph's, so graphs side by side line up. */
const HEIGHT = 240;

/** How thick a line is, in pixels. */
const LINE_WIDTH = 2;

/** The radius of the dot on each month, in pixels, and of the one the reader points at. */
const DOT_RADIUS = { still: 3, active: 5 } as const;

/**
 * Props for {@link LineChart}.
 */
interface LineChartProps {
  /** What the graph shows, as its accessible name; say that the table below has the numbers. */
  name: string;
  /** Its series, in the legend's order. */
  series: readonly ChartSeries[];
  /** Its points, the oldest month first (`monthPoints`). */
  points: readonly ChartPoint[];
  /** The reader's language, for the numbers on the value axis. */
  locale: string;
  /** What the values count: whole numbers, or hours. */
  unit?: ChartUnit;
  /**
   * The largest value of graphs side by side, so they share one scale, rounded up to even steps
   * (`evenScale`); by default the axis starts at zero and follows the data.
   */
  max?: number;
}

/**
 * A line graph of a report along the months.
 */
export default function LineChart({
  name,
  series,
  points,
  locale,
  unit = 'count',
  max = undefined,
}: LineChartProps) {
  const hydrated = useHydrated();
  const numbers = numberFormat(locale, unit);
  const shared = max === undefined ? undefined : evenScale(max);

  return (
    <div style={{ height: HEIGHT }} className={FRAME_CLASSES}>
      {hydrated ? (
        <RechartsLineChart
          data={[...points]}
          responsive
          style={{ width: '100%', height: '100%' }}
          margin={MARGIN}
          aria-label={name}
        >
          <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
          <XAxis
            type="category"
            dataKey="label"
            // Every month, or every second or third: one even step that keeps the latest month.
            interval="equidistantPreserveEnd"
            tick={TICK}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="number"
            // A level reads from zero, so the line's height compares months fairly.
            domain={[0, shared?.top ?? 'auto']}
            ticks={shared?.ticks}
            allowDecimals={unit === 'hour'}
            tickFormatter={numbers.format}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
            isAnimationActive={false}
            content={<ChartTooltip points={points} series={series} />}
          />
          {series.map((entry) => (
            <Line
              key={entry.key}
              name={entry.label}
              type="linear"
              // A month without a value leaves a gap: a missing median isn't a time of zero.
              dataKey={(point: ChartPoint) => point.values[entry.key] ?? null}
              stroke={colourValue(entry.colour)}
              strokeWidth={LINE_WIDTH}
              // A ring of the card's colour around each dot keeps it apart from the grid.
              dot={{
                r: DOT_RADIUS.still,
                fill: colourValue(entry.colour),
                stroke: 'var(--surface)',
                strokeWidth: 1,
              }}
              activeDot={{
                r: DOT_RADIUS.active,
                fill: colourValue(entry.colour),
                stroke: 'var(--surface)',
                strokeWidth: 2,
              }}
              isAnimationActive={false}
            />
          ))}
        </RechartsLineChart>
      ) : null}
    </div>
  );
}
