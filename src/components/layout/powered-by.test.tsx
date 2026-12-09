/**
 * @file Tests for "Powered by Adiutor": shown once the staff have a name of
 * their own, and not while it's Adiutor's; with a staff Admin's build info,
 * a release's version or a development build's commit, whatever the staff's
 * name.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StaffNameProvider } from '@/components/brand/staff-name';
import type { BuildInfo } from '@/lib/build-info';

import PoweredBy from './powered-by';

/** A release. */
const RELEASE: BuildInfo = { version: '0.6.0' };

/** A development build. */
const DEVELOPMENT: BuildInfo = { commit: 'd1af0a4' };

/**
 * Renders the line with a staff name.
 *
 * @param name - The staff's name.
 * @param build - The build info, or `null`.
 * @returns What `render` returns.
 */
function renderWith(name: string, build: BuildInfo | null = null) {
  return render(
    <StaffNameProvider name={name}>
      <PoweredBy build={build} />
    </StaffNameProvider>,
  );
}

describe('PoweredBy', () => {
  it('says Powered by Adiutor once the staff have a name of their own', () => {
    renderWith('Adiutor Tests Support');
    expect(screen.getByText('Powered by Adiutor')).toBeInTheDocument();
  });

  it('shows nothing while the staff’s name is Adiutor’s own', () => {
    const { container } = renderWith(' adiutor ');
    expect(container).toBeEmptyDOMElement();
  });

  it('adds a release’s version for a staff Admin', () => {
    renderWith('Adiutor Tests Support', RELEASE);
    expect(screen.getByText('Powered by Adiutor 0.6.0')).toHaveAttribute('data-build-info');
  });

  it('adds a development build’s commit, without the version', () => {
    renderWith('Adiutor Tests Support', DEVELOPMENT);
    expect(screen.getByText('Powered by Adiutor d1af0a4')).toHaveAttribute('data-build-info');
  });

  it('names a release’s version while the staff’s name is Adiutor’s own', () => {
    renderWith('Adiutor', RELEASE);
    expect(screen.getByText('Adiutor 0.6.0')).toHaveAttribute('data-build-info');
  });

  it('names a development build’s commit while the staff’s name is Adiutor’s own', () => {
    renderWith('Adiutor', DEVELOPMENT);
    expect(screen.getByText('Adiutor d1af0a4')).toHaveAttribute('data-build-info');
  });
});
