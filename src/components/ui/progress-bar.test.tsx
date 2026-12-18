/**
 * @file Tests for the progress bar: its fill is the share of the whole,
 * clamped, and it stays hidden from assistive technology.
 */
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import ProgressBar from './progress-bar';

/** The fill's width as rendered. */
function fillWidth(): string {
  return screen.getByTestId('progress-fill').style.width;
}

it('fills the share of the whole and is hidden from screen readers', () => {
  const { container } = render(<ProgressBar value={1} max={4} />);
  expect(fillWidth()).toBe('25%');
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});

it('clamps the value and shows an empty bar without a whole', () => {
  const { rerender } = render(<ProgressBar value={9} max={4} />);
  expect(fillWidth()).toBe('100%');
  rerender(<ProgressBar value={-2} max={4} />);
  expect(fillWidth()).toBe('0%');
  rerender(<ProgressBar value={3} max={0} />);
  expect(fillWidth()).toBe('0%');
});
