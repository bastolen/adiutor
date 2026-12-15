/**
 * @file Tests for the heading of the Reports pages: the Requests tab, the
 * SLAs tab once there is an SLA and the Hours tab while the viewer gets the
 * hours report, the open one marked as current, and the description that
 * names them.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ReportsHeader from './reports-header';

/** The mocked segment below the Reports layout. */
const { useSelectedLayoutSegment } = vi.hoisted(() => ({
  useSelectedLayoutSegment: vi.fn<() => string | null>(),
}));

vi.mock('next/navigation', () => ({ useSelectedLayoutSegment }));

describe('ReportsHeader', () => {
  beforeEach(() => {
    useSelectedLayoutSegment.mockReset();
  });

  it('shows the Requests and SLAs tabs without the hours report', () => {
    useSelectedLayoutSegment.mockReturnValue('slas');
    render(<ReportsHeader showsSlas showsHours={false} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(
      tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Requests', '/admin/reports'],
      ['SLAs', '/admin/reports/slas'],
    ]);
    expect(tabs.getByRole('link', { name: 'SLAs' })).toHaveAttribute('aria-current', 'page');
  });

  it('adds the Hours tab with the hours report, the open one current', () => {
    useSelectedLayoutSegment.mockReturnValue('hours');
    render(<ReportsHeader showsSlas showsHours />);

    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(
      tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Requests', '/admin/reports'],
      ['SLAs', '/admin/reports/slas'],
      ['Hours', '/admin/reports/hours'],
    ]);
    expect(tabs.getByRole('link', { name: 'Hours' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'SLAs' })).not.toHaveAttribute('aria-current');
  });

  it('leaves the SLAs tab out while there is no SLA, Requests current on its own address', () => {
    useSelectedLayoutSegment.mockReturnValue(null);
    render(<ReportsHeader showsSlas={false} showsHours />);

    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(tabs.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Requests',
      'Hours',
    ]);
    expect(tabs.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    [false, false, 'How requests come in and are closed, month by month.'],
    [true, false, "How requests come in and are closed, and how the SLAs' deadlines are met."],
    [false, true, 'How requests come in and are closed, and how the reserved hours are used.'],
    [
      true,
      true,
      "How requests come in and are closed, how the SLAs' deadlines are met and how the reserved hours are used.",
    ],
  ])('describes the reports there are (SLAs %s, hours %s)', (showsSlas, showsHours, text) => {
    useSelectedLayoutSegment.mockReturnValue(null);
    render(<ReportsHeader showsSlas={showsSlas} showsHours={showsHours} />);

    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
