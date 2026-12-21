/**
 * @file Tests for the parts of the server check that depend on the address
 * the page was opened at (here `http://localhost:3000`, jsdom's own).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { CheckStatus } from '@/lib/setup';

import { AddressRow, ChecksBanner } from './address-check';

/** The address the tests' page is at. */
const HERE = window.location.origin;

/** Another server's address. */
const ELSEWHERE = 'https://support.adiutor.test';

/** Everything as it should be. */
const FINE: Record<string, CheckStatus> = {
  address: 'fine',
  jobs: 'fine',
  ip: 'fine',
  mail: 'fine',
  storage: 'fine',
};

describe('ChecksBanner', () => {
  it('says everything is fine, or that the rest can wait', () => {
    const { rerender } = render(<ChecksBanner jobsWaiting={false} origin={HERE} statuses={FINE} />);
    const banner = screen.getByRole('region', { name: 'Server check' });
    expect(banner).toHaveTextContent("Everything's fineThe server has what it needs to run well.");

    rerender(
      <ChecksBanner jobsWaiting={false} origin={HERE} statuses={{ ...FINE, mail: 'notSetUp' }} />,
    );
    expect(banner).toHaveTextContent("What isn't set up yet can be added whenever you need it.");
  });

  it('counts what needs attention', () => {
    render(
      <ChecksBanner
        jobsWaiting={false}
        origin={HERE}
        statuses={{ ...FINE, jobs: 'attention', mail: 'attention' }}
      />,
    );
    expect(screen.getByText('2 things need attention')).toBeInTheDocument();
  });

  it.each(['fine', 'attention'] as const)(
    'counts another address once, when the server’s own is %s',
    (address) => {
      render(
        <ChecksBanner jobsWaiting={false} origin={ELSEWHERE} statuses={{ ...FINE, address }} />,
      );
      expect(screen.getByText('1 thing needs attention')).toBeInTheDocument();
    },
  );
});

describe('AddressRow', () => {
  it('names the server’s address where the page is at it', () => {
    render(<AddressRow address={{ state: 'local', origin: HERE }} status="fine" />);
    expect(screen.getByText('Fine')).toBeInTheDocument();
    expect(screen.getByText(/which only this computer reaches/)).toHaveTextContent(HERE);
  });

  it('names both where it is not', () => {
    render(<AddressRow address={{ state: 'secure', origin: ELSEWHERE }} status="fine" />);
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText(/You opened this page at/)).toHaveTextContent(
      `You opened this page at ${HERE}, but the server is set to ${ELSEWHERE}.`,
    );
  });
});
