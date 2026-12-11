/**
 * @file Tests for the mark after the time of a request, a reply or a note
 * that came by email or through the API.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import ViaMark from './via-mark';

describe('ViaMark', () => {
  it('says it came by email, with its dot and icon hidden from screen readers', () => {
    const { container } = render(
      <p>
        <ViaMark via="email" />
      </p>,
    );

    expect(screen.getByText('by email')).toBeVisible();
    expect(container.textContent).toBe('·by email');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });

  it('says it came through the API', () => {
    const { container } = render(
      <p>
        <ViaMark via="api" />
      </p>,
    );

    expect(container.textContent).toBe('·via the API');
  });

  it('shows nothing for what was written on the page', () => {
    const { container } = render(
      <p>
        <ViaMark via={null} />
      </p>,
    );

    expect(container.textContent).toBe('');
  });
});
