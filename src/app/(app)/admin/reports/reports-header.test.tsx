/**
 * @file Tests for the heading of the Reports pages: the SLAs and Requests
 * tabs, and the Hours tab while the viewer gets the hours report, the open
 * one marked as current.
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

  it('shows the SLAs and Requests tabs without the hours report', () => {
    useSelectedLayoutSegment.mockReturnValue('requests');
    render(<ReportsHeader showsHours={false} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument();
    expect(
      screen.getByText("How requests come in and are closed, and how the SLAs' deadlines are met."),
    ).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(
      tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['SLAs', '/admin/reports'],
      ['Requests', '/admin/reports/requests'],
    ]);
    expect(tabs.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
  });

  it('adds the Hours tab with the hours report, the open one current', () => {
    useSelectedLayoutSegment.mockReturnValue('hours');
    render(<ReportsHeader showsHours />);

    expect(
      screen.getByText(
        "How requests come in and are closed, how the SLAs' deadlines are met and how the reserved hours are used.",
      ),
    ).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Report sections' }));
    expect(
      tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['SLAs', '/admin/reports'],
      ['Requests', '/admin/reports/requests'],
      ['Hours', '/admin/reports/hours'],
    ]);
    expect(tabs.getByRole('link', { name: 'Hours' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'SLAs' })).not.toHaveAttribute('aria-current');
  });
});
