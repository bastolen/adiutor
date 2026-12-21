/**
 * @file Tests for the link to the guide.
 */
import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import renderInLocale from '../../../tests/i18n/render';
import GuideLink from './guide-link';

it('opens the guide’s page in a new tab, and says so', () => {
  renderInLocale('en-US', <GuideLink path="/self-hosting/sign-in-providers/" />);

  const link = screen.getByRole('link', { name: /^Read the guide ?\(opens in a new tab\)$/ });
  expect(link).toHaveAttribute('href', 'https://docs.adiutor.dev/self-hosting/sign-in-providers/');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});
