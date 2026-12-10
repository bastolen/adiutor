/**
 * @file BarChart: a bar graph of a report, drawn in the browser with
 * Recharts (decision 0070). The page prepares everything a reader sees (the
 * labels, the series' names, every value as text, in the reader's language),
 * and this component only draws it: bars side by side or stacked, upright
 * along the months or lying along names, with a tooltip on hover and on the
 * arrow keys, and the card's table under it holding the same numbers. The
 * page puts a `ChartLegend` above a graph of two series or more, once for
 * graphs side by side. The files in this folder are the only ones that load
 * Recharts (`src/client-imports.test.ts`), so only the pages with a graph
 * ship it.
 *
 * The graph is drawn once the page has hydrated, since it needs the width it
 * has; until then the space it takes stays empty, so nothing moves.
 */
'use client';

import { useSyncExternalStore } from 'react';
import {
  Bar,
  CartesianGrid,
  Global,
  BarChart as RechartsBarChart,
  Rectangle,
  type RectangleProps,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import ChartTooltip from './chart-tooltip';
import { evenScale } from './scale';
import { type ChartPoint, type ChartSeries, colourValue } from './series';

/** The upright graph's height, in pixels. */
const UPRIGHT_HEIGHT = 240;

/** The room each name takes in a graph of lying bars, in pixels. */
const ROW_HEIGHT = 32;

/** The room for the axis under a graph of lying bars, in pixels. */
const AXIS_HEIGHT = 32;

/** The widest a bar gets, in pixels. */
const MAX_BAR_SIZE = 24;

/** How round a bar's end is, in pixels. */
const END_RADIUS = 4;

/** How the axes' text looks: small, in the secondary text colour. */
const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };

/**
 * Props for {@link BarChart}.
 */
interface BarChartProps {
  /** What the graph shows, as its accessible name; say that the table below has the numbers. */
  name: string;
  /** Its series, in the legend's order; stacked ones from the bottom up. */
  series: readonly ChartSeries[];
  /** Its points, in the order they're drawn: the oldest month first, or the names from the top. */
  points: readonly ChartPoint[];
  /** The reader's language, for the numbers on the value axis. */
  locale: string;
  /** What the values count: whole numbers, or hours. */
  unit?: 'count' | 'hour';
  /**
   * The largest value of graphs side by side, so they share one scale, rounded up to even steps
   * (`evenScale`); by default the axis follows the data.
   */
  max?: number;
  /** Bars lying along a name each (e.g. companies), instead of standing along the months. */
  lying?: boolean;
}

// Recharts shows each graph's data to the Redux DevTools extension unless told not to.
Global.devToolsEnabled = false;

/** Nothing to subscribe to: the value only changes from the server's to the browser's. */
const subscribe = () => () => {};

/**
 * Whether the page has hydrated: false on the server and while hydrating.
 *
 * @returns Whether the graph can be measured.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** The props Recharts gives a bar's shape, and the ones the graph adds to know its place. */
interface StackBarProps extends RectangleProps {
  /** The point the bar draws, which Recharts adds. */
  payload?: ChartPoint;
  /** The bar's series. */
  seriesKey: string;
  /** The series stacked after it, whose bars lie further from zero. */
  later: readonly string[];
  /** Whether the bars lie. */
  lying: boolean;
}

/**
 * One bar, with a round end away from zero when it's the outermost bar of
 * its stack on its side of zero: a later series in the stack covers it only
 * where that one has a bar too, so a month without one keeps this bar round.
 */
function StackBar({ payload = undefined, seriesKey, later, lying, ...rectangle }: StackBarProps) {
  const value = payload?.values[seriesKey] ?? 0;
  const covered = later.some((key) => {
    const next = payload?.values[key] ?? 0;
    return next !== 0 && next < 0 === value < 0;
  });
  let radius: [number, number, number, number] = [0, 0, 0, 0];
  if (!covered) {
    if (lying) {
      radius = value < 0 ? [END_RADIUS, 0, 0, END_RADIUS] : [0, END_RADIUS, END_RADIUS, 0];
    } else {
      radius = value < 0 ? [0, 0, END_RADIUS, END_RADIUS] : [END_RADIUS, END_RADIUS, 0, 0];
    }
  }
  return <Rectangle {...rectangle} radius={radius} />;
}

/**
 * The numbers on a value axis, in the reader's language.
 *
 * @param locale - The reader's language.
 * @param unit - What the values count.
 * @returns The format.
 */
function numberFormat(locale: string, unit: 'count' | 'hour'): Intl.NumberFormat {
  return new Intl.NumberFormat(
    locale,
    unit === 'hour'
      ? { style: 'unit', unit: 'hour', unitDisplay: 'narrow', maximumFractionDigits: 1 }
      : { maximumFractionDigits: 0 },
  );
}

/**
 * A bar graph of a report.
 */
export default function BarChart({
  name,
  series,
  points,
  locale,
  unit = 'count',
  max = undefined,
  lying = false,
}: BarChartProps) {
  const hydrated = useHydrated();
  const height = lying ? points.length * ROW_HEIGHT + AXIS_HEIGHT : UPRIGHT_HEIGHT;
  const numbers = numberFormat(locale, unit);
  const shared = max === undefined ? undefined : evenScale(max);
  const valueAxis = {
    type: 'number' as const,
    domain: [shared === undefined ? 'auto' : 0, shared?.top ?? 'auto'] as [
      number | 'auto',
      number | 'auto',
    ],
    ticks: shared?.ticks,
    allowDecimals: unit === 'hour',
    tickFormatter: numbers.format,
    tick: TICK,
    tickLine: false,
    axisLine: false,
  };
  const nameAxis = {
    type: 'category' as const,
    dataKey: 'label',
    tick: TICK,
    tickLine: false,
    axisLine: false,
  };
  const below = points.some((point) => Object.values(point.values).some((value) => value < 0));

  return (
    <div
      // The height the graph will have, kept while it's drawn; it varies with the names shown.
      style={{ height }}
      className="[&_svg.recharts-surface]:outline-none [&_svg.recharts-surface:focus-visible]:outline-2 [&_svg.recharts-surface:focus-visible]:outline-offset-2 [&_svg.recharts-surface:focus-visible]:outline-ring [&_svg.recharts-surface:focus-visible]:outline-solid"
    >
      {hydrated ? (
        <RechartsBarChart
          data={[...points]}
          layout={lying ? 'vertical' : 'horizontal'}
          responsive
          style={{ width: '100%', height: '100%' }}
          margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
          barGap={2}
          aria-label={name}
        >
          <CartesianGrid
            horizontal={!lying}
            vertical={lying}
            stroke="var(--border)"
            strokeWidth={1}
          />
          {lying ? (
            <>
              <XAxis {...valueAxis} />
              <YAxis {...nameAxis} width={160} />
            </>
          ) : (
            <>
              <XAxis {...nameAxis} />
              <YAxis {...valueAxis} width={56} />
            </>
          )}
          {below ? (
            <ReferenceLine {...(lying ? { x: 0 } : { y: 0 })} stroke="var(--border-strong)" />
          ) : null}
          <Tooltip
            cursor={{ fill: 'var(--muted)' }}
            isAnimationActive={false}
            content={<ChartTooltip points={points} series={series} />}
          />
          {series.map((entry, index) => (
            <Bar
              key={entry.key}
              name={entry.label}
              dataKey={(point: ChartPoint) => point.values[entry.key] ?? 0}
              stackId={entry.stack}
              fill={colourValue(entry.colour)}
              // A line of the card's colour around each bar leaves a gap between neighbours.
              stroke="var(--surface)"
              strokeWidth={1}
              maxBarSize={MAX_BAR_SIZE}
              shape={
                <StackBar
                  seriesKey={entry.key}
                  later={series
                    .slice(index + 1)
                    .filter((next) => entry.stack !== undefined && next.stack === entry.stack)
                    .map((next) => next.key)}
                  lying={lying}
                />
              }
              isAnimationActive={false}
            />
          ))}
        </RechartsBarChart>
      ) : null}
    </div>
  );
}
