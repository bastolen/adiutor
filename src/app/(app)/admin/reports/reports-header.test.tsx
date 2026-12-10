/**
 * @file Tests for the heading of the Reports pages: no tabs while the viewer
 * doesn't get the hours report, and the SLAs and Hours tabs, the open one
 * marked as current, while they do.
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

  it('shows the heading about the SLAs, without tabs, without the hours report', () => {
    useSelectedLayoutSegment.mockReturnValue(null);
    render(<ReportsHeader showsHours={false} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument();
    expect(
      screen.getByText(
        "How the SLAs' response and resolution deadlines are met: across every company, or for one.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the SLAs and Hours tabs with the hours report, the open one current', () => {
    useSelectedLayoutSegment.mockReturnValue('hours');
    render(<ReportsHeader showsHours />);

    expect(
      screen.getByText("How the SLAs' deadlines are met and how the reserved hours are used."),
    ).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(
      tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['SLAs', '/admin/reports'],
      ['Hours', '/admin/reports/hours'],
    ]);
    expect(tabs.getByRole('link', { name: 'Hours' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'SLAs' })).not.toHaveAttribute('aria-current');
  });
});
