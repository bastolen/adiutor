/**
 * @file Tests for the heading of a project's pages: its name and key, an
 * "Archived" badge, and the tabs, which show only when there is more than one.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ProjectPermission } from '@/lib/authz/projects';

import ProjectHeader from './project-header';

vi.mock('next/navigation', () => ({
  /**
   * Mocked current segment: the Overview, the project's first page.
   *
   * @returns No segment.
   */
  useSelectedLayoutSegment: () => null,
}));

/**
 * Renders the header of the project "Website relaunch".
 *
 * @param permissions - What the reader may do there.
 * @param archived - Whether the project is archived.
 * @returns The rendered header.
 */
function renderHeader(permissions: ProjectPermission[], archived = false) {
  return render(
    <ProjectHeader
      projectKey="WR"
      name="Website relaunch"
      archived={archived}
      permissions={new Set(permissions)}
    />,
  );
}

describe('ProjectHeader', () => {
  it('shows the name as the heading, with the key', () => {
    renderHeader(['project:view']);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Website relaunch');
    expect(screen.getByText('WR')).toBeInTheDocument();
    expect(screen.queryByText('Archived')).not.toBeInTheDocument();
  });

  it('marks an archived project', () => {
    renderHeader(['project:view'], true);

    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('shows no tab bar to a reader who may only view', () => {
    renderHeader(['project:view']);

    expect(screen.queryByRole('navigation', { name: 'Project sections' })).not.toBeInTheDocument();
  });

  it.each<ProjectPermission>(['project:edit', 'project:manage'])(
    'shows Overview and Settings to a reader with %s',
    (permission) => {
      renderHeader(['project:view', permission]);

      const tabs = screen.getByRole('navigation', { name: 'Project sections' });
      expect(Array.from(tabs.querySelectorAll('a')).map((link) => link.textContent)).toEqual([
        'Overview',
        'Settings',
      ]);
      expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute(
        'href',
        '/projects/WR',
      );
      expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
        'href',
        '/projects/WR/settings',
      );
    },
  );
});
