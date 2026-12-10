/**
 * @file Tests for LineChart: its accessible name, a line and a dot for each
 * month, and the tooltip the arrow keys show, with the values the page wrote.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LineChart from './line-chart';
import type { ChartPoint, ChartSeries } from './series';

const SERIES: readonly ChartSeries[] = [{ key: 'open', label: 'Open', colour: 'chart-3' }];

const POINTS: readonly ChartPoint[] = [
  {
    key: '2026-01',
    label: 'Jan',
    title: 'January 2026',
    values: { open: 4 },
    shown: { open: '4' },
  },
  {
    key: '2026-02',
    label: 'Feb',
    title: 'February 2026',
    values: { open: 0 },
    shown: { open: 'None' },
  },
  {
    key: '2026-03',
    label: 'Mar',
    title: 'March 2026',
    values: { open: 2 },
    shown: { open: '2' },
  },
];

/* eslint-disable class-methods-use-this -- a stand-in whose methods have nothing to do */
/** A resize observer that never calls back: Recharts then reads the size once, as below. */
class StillResizeObserver {
  /** Starts observing. */
  observe() {}

  /** Stops observing one element. */
  unobserve() {}

  /** Stops observing. */
  disconnect() {}
}
/* eslint-enable class-methods-use-this */

describe('LineChart', () => {
  beforeEach(() => {
    // jsdom lays nothing out, so give the graph the room a card would.
    vi.stubGlobal('ResizeObserver', StillResizeObserver);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('names the graph and draws a line with a dot on every month, also one of none', () => {
    const { container } = render(
      <LineChart name="Requests open" series={SERIES} points={POINTS} locale="en-US" />,
    );

    const graph = screen.getByRole('application', { name: 'Requests open' });
    expect(graph).toBeVisible();
    expect(graph).toHaveTextContent(/Jan.*Feb.*Mar/);
    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(1);
    expect(container.querySelectorAll('.recharts-line-dot')).toHaveLength(3);
  });

  it('shows the month the arrow keys reach, with the value the page wrote', () => {
    render(<LineChart name="Requests open" series={SERIES} points={POINTS} locale="en-US" />);
    const graph = screen.getByRole('application', { name: 'Requests open' });

    act(() => {
      graph.focus();
    });
    fireEvent.keyDown(graph, { key: 'ArrowRight' });

    expect(screen.getByText('February 2026')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();
  });

  it('leaves a gap for a month without a value, whose tooltip still says so', () => {
    const gap = POINTS.map((point) =>
      point.key === '2026-02' ? { ...point, values: {}, shown: { open: 'None' } } : point,
    );
    const { container } = render(
      <LineChart name="Median times" series={SERIES} points={gap} locale="en-US" />,
    );
    const graph = screen.getByRole('application', { name: 'Median times' });

    // No dot in February: the line goes from January and on from March, never through zero.
    expect(container.querySelectorAll('.recharts-line-dot')).toHaveLength(2);
    act(() => {
      graph.focus();
    });
    fireEvent.keyDown(graph, { key: 'ArrowRight' });
    expect(screen.getByText('February 2026')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();
  });
});
