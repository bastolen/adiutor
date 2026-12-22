/**
 * @file Tests for the alert of a refused download: it says why, leaves the
 * address at once, and isn't there any more when the reader comes back.
 */
import { act, render, screen } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import RefusedAlert from './refused-alert';

/** Why the download was refused, as the page words it. */
const MESSAGE = 'That copy isn’t there any more.';

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('RefusedAlert', () => {
  it('says why, and takes the reason out of the address', () => {
    window.history.replaceState(null, '', '/companies/adiutor-tests/data?refused=gone');
    render(<RefusedAlert message={MESSAGE} />);
    expect(screen.getByRole('alert')).toHaveTextContent(MESSAGE);
    expect(window.location.search).toBe('');
  });

  it('is gone when the reader comes back to the page', async () => {
    const { rerender } = render(
      <Activity mode="visible">
        <RefusedAlert message={MESSAGE} />
      </Activity>,
    );
    for (const mode of ['hidden', 'visible'] as const) {
      // eslint-disable-next-line no-await-in-loop -- the page is left first, then shown again
      await act(async () =>
        rerender(
          <Activity mode={mode}>
            <RefusedAlert message={MESSAGE} />
          </Activity>,
        ),
      );
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
