/**
 * @file For a setting the server's environment chooses, which Settings then
 * only shows (where files are kept, the largest file, and any other setting
 * an operator can fix in the environment): the sentence that says so and
 * names the variable, as the note on its row and in its View dialog, and for
 * a locked field's description. Its text is `common.setByEnvironment`, so every page
 * has it; it works in Server and client components alike.
 */
import { useTranslations } from 'next-intl';

/**
 * The sentence for a setting the environment chooses, e.g. for a locked
 * field's `description` (with the field `disabled`, and no button that
 * could only be refused).
 *
 * @returns A function that gives the sentence for a variable, e.g. `ATTACHMENTS_MAX_FILE_MB`.
 */
export default function useSetByEnvironment(): (variable: string) => string {
  const t = useTranslations('common');
  return (variable) => t('setByEnvironment', { variable });
}
