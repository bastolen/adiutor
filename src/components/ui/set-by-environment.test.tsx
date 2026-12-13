/**
 * @file Tests for the sentence on a setting the server's environment
 * chooses: it names the variable, in the reader's language.
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import renderInLocale from '../../../tests/i18n/render';
import useSetByEnvironment from './set-by-environment';
import TextField from './text-field';

/**
 * A locked field described by the sentence.
 *
 * @returns The field.
 */
function LockedField() {
  const setByEnvironment = useSetByEnvironment();
  return <TextField label="Megabytes" disabled description={setByEnvironment('ADIUTOR_X')} />;
}

describe('useSetByEnvironment', () => {
  it('gives the sentence in the reader’s language, for a locked field', () => {
    renderInLocale('nl-NL', <LockedField />);
    expect(screen.getByRole('textbox', { name: 'Megabytes' })).toHaveAccessibleDescription(
      'Gekozen in de omgeving van de server (ADIUTOR_X), dus je kunt het hier niet wijzigen.',
    );
  });
});
