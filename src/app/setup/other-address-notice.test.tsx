/**
 * @file Tests for the warning that a setup step was opened at another
 * address than the server's.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import OtherAddressNotice from './other-address-notice';

vi.mock('next/navigation', () => ({
  /**
   * The step's page.
   *
   * @returns Its path.
   */
  usePathname: () => '/setup/security',
}));

describe('OtherAddressNotice', () => {
  it('says nothing at the server’s own address', () => {
    const { container } = render(<OtherAddressNotice origin={window.location.origin} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names both addresses, and opens the same step at the server’s', () => {
    render(<OtherAddressNotice origin="https://support.adiutor.test" />);
    expect(
      screen.getByRole('region', { name: "This isn't the server's address" }),
    ).toHaveTextContent(
      `You opened this page at ${window.location.origin}, but the server is set to https://support.adiutor.test.`,
    );
    expect(screen.getByRole('link', { name: 'Open https://support.adiutor.test' })).toHaveAttribute(
      'href',
      'https://support.adiutor.test/setup/security',
    );
  });
});
