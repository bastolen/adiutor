/**
 * @file Tests for a tag's badge.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import TagBadge from './tag-badge';

describe('TagBadge', () => {
  it('shows the tag’s name in its tone', () => {
    render(<TagBadge name="Billing" tone="blue" />);

    const badge = screen.getByText('Billing').parentElement;
    expect(badge).toHaveClass('bg-tag-blue-soft', 'text-tag-blue', 'whitespace-nowrap');
  });

  it('shows a grey tag like a neutral badge, and wraps a long name where asked', () => {
    render(<TagBadge name="Onboarding" tone="grey" wrap />);

    const badge = screen.getByText('Onboarding').parentElement;
    expect(badge).toHaveClass('bg-muted', 'text-foreground', 'max-w-full');
    expect(badge).not.toHaveClass('whitespace-nowrap');
  });
});
