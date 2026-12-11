/**
 * @file Tests for the "by email" mark after the time of a request, a reply
 * or a note that came by email.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import ViaEmailMark from './via-email-mark';

describe('ViaEmailMark', () => {
  it('says it came by email, with its dot and icon hidden from screen readers', () => {
    const { container } = render(
      <p>
        <ViaEmailMark />
      </p>,
    );

    expect(screen.getByText('by email')).toBeVisible();
    expect(container.textContent).toBe('·by email');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });
});
