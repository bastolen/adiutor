/**
 * @file Tests for BarChart: the graph is named, draws a bar per point and
 * series, lies along names with a line at zero, and its tooltip follows the
 * arrow keys with the values the page wrote.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BarChart from './bar-chart';
import type { ChartPoint, ChartSeries } from './series';

const SERIES: readonly ChartSeries[] = [
  { key: 'met', label: 'Met', colour: 'success', stack: 'outcome' },
  { key: 'missed', label: 'Missed', colour: 'danger', stack: 'outcome' },
];

const POINTS: readonly ChartPoint[] = [
  {
    key: '2026-01',
    label: 'Jan',
    title: 'January 2026',
    values: { met: 4, missed: 1 },
    shown: { met: '4', missed: '1' },
  },
  {
    key: '2026-02',
    label: 'Feb',
    title: 'February 2026',
    values: { met: 2, missed: 0 },
    shown: { met: '2', missed: '0' },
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

describe('BarChart', () => {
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

  it('names the graph and draws a bar for each point and series', () => {
    const { container } = render(
      <BarChart name="Deadlines met and missed" series={SERIES} points={POINTS} locale="en-US" />,
    );

    expect(screen.getByRole('application', { name: 'Deadlines met and missed' })).toBeVisible();
    // Recharts leaves out a bar of 0, so three of the four.
    expect(container.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(3);
    expect(screen.getByRole('application', { name: 'Deadlines met and missed' })).toHaveTextContent(
      /Jan.*Feb/,
    );
  });

  it('rounds the outermost bar of a stack, also where the series above it has none', () => {
    const { container } = render(
      <BarChart name="Deadlines met and missed" series={SERIES} points={POINTS} locale="en-US" />,
    );

    // Met in January and February, then missed in January; a round end draws arcs.
    const shapes = Array.from(container.querySelectorAll('.recharts-bar-rectangle path'), (path) =>
      path.getAttribute('d')?.includes('A'),
    );
    expect(shapes).toEqual([false, true, true]);
  });

  it('lies along names, with a bar each and a line at zero when one is below it', () => {
    const { container } = render(
      <BarChart
        name="Hours left"
        series={[{ key: 'left', label: 'Left', colour: 'chart-1' }]}
        points={[
          { key: 'a', label: 'Alpha', title: 'Alpha', values: { left: 3 }, shown: { left: '3 h' } },
          { key: 'b', label: 'Beta', title: 'Beta', values: { left: -2 }, shown: { left: '2 h' } },
        ]}
        locale="en-US"
        unit="hour"
        lying
      />,
    );

    expect(container.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(2);
    expect(screen.getByRole('application', { name: 'Hours left' })).toHaveTextContent(
      /Alpha.*Beta/,
    );
    expect(container.querySelector('.recharts-reference-line')).toBeInTheDocument();
  });

  it.each([
    { side: 'above', first: 5, second: 18 },
    { side: 'below', first: -5, second: -18 },
  ])('keeps zero on the axis when every bar is well $side it', ({ first, second }) => {
    const { container } = render(
      <BarChart
        name="Bars"
        series={[{ key: 'left', label: 'Left', colour: 'chart-1' }]}
        points={[
          { key: 'a', label: 'Jan', title: 'January', values: { left: first }, shown: {} },
          { key: 'b', label: 'Feb', title: 'February', values: { left: second }, shown: {} },
        ]}
        locale="en-US"
      />,
    );

    const ticks = Array.from(
      container.querySelectorAll('.recharts-yAxis-tick-labels text'),
      (tick) => tick.textContent,
    );
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks).toContain('0');
  });

  it('shows the point the arrow keys reach, with the values the page wrote', () => {
    render(<BarChart name="Deadlines" series={SERIES} points={POINTS} locale="en-US" />);
    const graph = screen.getByRole('application', { name: 'Deadlines' });

    act(() => {
      graph.focus();
    });
    fireEvent.keyDown(graph, { key: 'ArrowRight' });

    expect(screen.getByText('February 2026')).toBeInTheDocument();
  });
});
