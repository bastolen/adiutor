/**
 * @file Tests for the line that opens to show more.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import Disclosure from './disclosure';

describe('Disclosure', () => {
  it('is closed at first, and opens and closes with its line', async () => {
    const user = userEvent.setup();
    render(
      <Disclosure summary="How this is counted">
        <p>Removed time counts for nothing.</p>
      </Disclosure>,
    );
    const rule = screen.getByText('Removed time counts for nothing.');
    expect(rule).not.toBeVisible();

    await user.click(screen.getByText('How this is counted'));
    expect(rule).toBeVisible();

    await user.click(screen.getByText('How this is counted'));
    expect(rule).not.toBeVisible();
  });
});
