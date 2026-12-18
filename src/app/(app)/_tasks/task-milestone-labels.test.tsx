/**
 * @file Tests for what a task says of its milestone and labels in a list:
 * the milestone's name (marked when closed), the labels as badges, and
 * nothing for a task without either.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TaskLabelBadges, TaskMilestoneNote } from './task-milestone-labels';

describe('TaskMilestoneNote', () => {
  it('names the milestone, with a hidden "Milestone:" for screen readers', () => {
    render(
      <TaskMilestoneNote milestone={{ id: 'm-1', name: 'Beta', dueOn: null, closed: false }} />,
    );

    expect(screen.getByText('Milestone:')).toHaveClass('sr-only');
    expect(screen.getByText('Beta')).toBeInTheDocument();
  });

  it('marks a closed milestone', () => {
    render(
      <TaskMilestoneNote milestone={{ id: 'm-1', name: 'Beta', dueOn: null, closed: true }} />,
    );

    expect(screen.getByText('Beta (closed)')).toBeInTheDocument();
  });

  it('shows nothing for a task in none', () => {
    const { container } = render(<TaskMilestoneNote milestone={null} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('TaskLabelBadges', () => {
  it('shows each label by its name, after a hidden "Labels:"', () => {
    render(
      <TaskLabelBadges
        labels={[
          { key: 'design', name: 'Design', tone: 'blue', archived: false },
          { key: 'old', name: 'Old', tone: 'grey', archived: true },
        ]}
      />,
    );

    expect(screen.getByText('Labels:')).toHaveClass('sr-only');
    expect(screen.getByText('Design')).toBeInTheDocument();
    expect(screen.getByText('Old')).toBeInTheDocument();
  });

  it('shows nothing for a task without labels', () => {
    const { container } = render(<TaskLabelBadges labels={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
