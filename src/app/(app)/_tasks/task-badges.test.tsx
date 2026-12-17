/**
 * @file Tests for the labels of a task: its status, its priority and its
 * due date, which says so, in the danger tone, when the task is overdue.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LOCALES } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import { TASK_PRIORITIES, TASK_STATUSES } from '@/lib/tasks';

import renderInLocale from '../../../../tests/i18n/render';
import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from './task-badges';

/** Today in the tests, a Wednesday. */
const TODAY = '2026-12-16';

describe('TaskStatusBadge', () => {
  it.each([
    ['todo', 'To do'],
    ['in_progress', 'In progress'],
    ['in_review', 'In review'],
    ['done', 'Done'],
    ['cancelled', 'Cancelled'],
  ] as const)('names %s', (status, label) => {
    render(<TaskStatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('marks a task waiting for review as asking for attention, and a done one as finished', () => {
    render(
      <>
        <TaskStatusBadge status="in_review" />
        <TaskStatusBadge status="done" />
      </>,
    );

    expect(screen.getByText('In review')).toHaveClass('text-warning');
    expect(screen.getByText('Done')).toHaveClass('text-success');
  });
});

describe('TaskPriorityBadge', () => {
  it('names the priority on its own, and leaves "priority" out next to a label that says it', () => {
    render(
      <>
        <TaskPriorityBadge priority="high" />
        <TaskPriorityBadge priority="low" short />
      </>,
    );

    expect(screen.getByText('High priority')).toHaveClass('text-warning');
    expect(screen.getByText('Low')).toBeInTheDocument();
  });
});

describe('TaskDueBadge', () => {
  it('shows the due date with its weekday, and only the date under a heading that names it', () => {
    render(
      <>
        <TaskDueBadge due="2026-12-18" status="todo" today={TODAY} />
        <TaskDueBadge due="2026-12-25" status="todo" today={TODAY} short />
      </>,
    );

    expect(screen.getByText('Due Fri, Dec 18, 2026')).not.toHaveClass('text-danger');
    expect(screen.getByText('Fri, Dec 25, 2026')).toBeInTheDocument();
  });

  it('says a task is overdue once its due date has passed, in the danger tone', () => {
    render(
      <>
        <TaskDueBadge due="2026-12-15" status="in_progress" today={TODAY} />
        <TaskDueBadge due="2026-12-11" status="todo" today={TODAY} short />
      </>,
    );

    expect(screen.getByText('Overdue: due Tue, Dec 15, 2026')).toHaveClass('text-danger');
    expect(screen.getByText('Overdue: Fri, Dec 11, 2026')).toHaveClass('text-danger');
  });

  it('keeps the date on one line, or lets it wrap in a narrow place', () => {
    render(
      <>
        <TaskDueBadge due="2026-12-18" status="todo" today={TODAY} />
        <TaskDueBadge due="2026-12-15" status="todo" today={TODAY} wrap />
      </>,
    );

    expect(screen.getByText('Due Fri, Dec 18, 2026')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('Overdue: due Tue, Dec 15, 2026')).not.toHaveClass('whitespace-nowrap');
  });

  it('never calls a task overdue on its due date, or once it is closed', () => {
    render(
      <>
        <TaskDueBadge due={TODAY} status="todo" today={TODAY} />
        <TaskDueBadge due="2026-12-01" status="done" today={TODAY} />
        <TaskDueBadge due="2026-12-02" status="cancelled" today={TODAY} />
      </>,
    );

    expect(screen.queryByText(/Overdue/)).not.toBeInTheDocument();
    expect(screen.getByText('Due Wed, Dec 16, 2026')).toBeInTheDocument();
    expect(screen.getByText('Due Tue, Dec 1, 2026')).toBeInTheDocument();
  });
});

describe('the task labels in other languages', () => {
  it.each([
    ['nl-NL', ['Ter beoordeling', 'Hoge prioriteit', 'Laag', 'Te laat: deadline di 15 dec 2026']],
    ['es-ES', ['En revisión', 'Prioridad alta', 'Baja', 'Vencida: fecha límite mar, 15 dic 2026']],
  ] as const)('speak %s', (locale, labels) => {
    renderInLocale(
      locale,
      <>
        <TaskStatusBadge status="in_review" />
        <TaskPriorityBadge priority="high" />
        <TaskPriorityBadge priority="low" short />
        <TaskDueBadge due="2026-12-15" status="todo" today={TODAY} />
      </>,
    );

    labels.forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
  });

  it.each(LOCALES)('name every status and priority in %s, each its own way', (locale) => {
    const t = translator(locale, 'tasks');
    const unknownStatus = t('status.label', { status: 'nonsense' });
    const unknownPriority = t('priority.label', { priority: 'nonsense' });
    const statuses = TASK_STATUSES.map((status) => t('status.label', { status }));
    const priorities = TASK_PRIORITIES.map((priority) => t('priority.label', { priority }));
    const badges = TASK_PRIORITIES.map((priority) => t('priority.badge', { priority }));

    [...statuses, ...priorities, ...badges].forEach((label) => {
      expect(label).not.toBe('');
      expect(label).not.toBe(unknownStatus);
      expect(label).not.toBe(unknownPriority);
    });
    expect(new Set(statuses).size).toBe(TASK_STATUSES.length);
    expect(new Set(priorities).size).toBe(TASK_PRIORITIES.length);
    expect(new Set(badges).size).toBe(TASK_PRIORITIES.length);
  });
});
