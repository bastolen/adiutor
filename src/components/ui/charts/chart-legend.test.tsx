/**
 * @file Tests for ChartLegend: it names each series with its colour, and a
 * graph of one series has none.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import ChartLegend from './chart-legend';

describe('ChartLegend', () => {
  it('names each series in its order, beside a swatch of its colour', () => {
    const { container } = render(
      <ChartLegend
        series={[
          { key: 'met', label: 'Met', colour: 'success' },
          { key: 'missed', label: 'Missed', colour: 'danger' },
        ]}
      />,
    );

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Met',
      'Missed',
    ]);
    expect(container.querySelector('.bg-success')).toBeInTheDocument();
    expect(container.querySelector('.bg-danger')).toBeInTheDocument();
  });

  it('is left out for one series, which the title names', () => {
    const { container } = render(
      <ChartLegend series={[{ key: 'left', label: 'Left', colour: 'chart-1' }]} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
