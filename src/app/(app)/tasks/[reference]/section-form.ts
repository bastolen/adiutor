/**
 * @file How a form inside a section of a task's Description card closes
 * itself: `TaskSection` provides it around its form, and the forms
 * (`AddChecklistItem`, `QuickAddSubtask`) read it for their Cancel button.
 * A file of its own, so the forms and the sections don't import each other.
 */
'use client';

import { createContext, use } from 'react';

/** Closes the section's form and returns focus to what opened it; null outside a section. */
export const SectionFormContext = createContext<(() => void) | null>(null);

/**
 * How a section's form closes itself, for its Cancel button: nothing
 * outside a section, where the form has no Cancel.
 *
 * @returns The function that returns focus to the form's opener and closes the form, or null.
 */
export function useCancelSectionForm(): (() => void) | null {
  return use(SectionFormContext);
}
