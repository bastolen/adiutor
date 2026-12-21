/**
 * @file The Edit button of a `SettingRow` and the dialog it opens, with the
 * setting's explanation and form (decision 0083).
 */
'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';

import ActionDialog from './action-dialog';

/**
 * Props for {@link SettingDialog}.
 */
interface SettingDialogProps {
  /** The setting's name, as its row has it, which the button is named with ("Edit …"). */
  name: string;
  /** The dialog's title, when the setting's name alone doesn't say enough there. Defaults to it. */
  title?: string;
  /** What the setting does, in the dialog. */
  description: ReactNode;
  /** The server action that saves it. */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** Text of the button that saves, e.g. "Save name". */
  saveLabel: string;
  /** Whether the setting has nothing yet: the button then says "Set up" instead of "Edit". */
  setUp?: boolean;
  /** `wide` for a form with several fields side by side (see `Modal`). Defaults to `md`. */
  size?: 'md' | 'wide';
  /**
   * Send the user to confirm it's them before the dialog opens, when they
   * haven't lately, for a setting whose action needs it.
   */
  confirmFirst?: boolean;
  /**
   * A page to load afresh once it's saved, in this tab only, for a setting
   * every page kept alive must show (the user's language, their time zone).
   * The dialog stays open and busy until the page goes, and that page says
   * it's saved.
   */
  loadOnSuccess?: string;
  /** The form's fields. They're mounted as the dialog opens, so each time starts from what's saved. */
  children: ReactNode;
}

/**
 * An `ActionDialog` for a setting: "Edit" (or "Set up"), named with the
 * setting for screen readers. Saving closes it, with a toast; a refusal stays in it with
 * what was typed; Cancel and Escape change nothing.
 */
export default function SettingDialog({
  name,
  title = name,
  description,
  action,
  saveLabel,
  setUp = false,
  size = 'md',
  confirmFirst = false,
  loadOnSuccess = undefined,
  children,
}: SettingDialogProps) {
  const t = useTranslations('common.actions');
  return (
    <ActionDialog
      action={action}
      triggerLabel={setUp ? t('setUp') : t('edit')}
      triggerAriaLabel={setUp ? t('setUpNamed', { name }) : t('editNamed', { name })}
      title={title}
      description={description}
      confirmLabel={saveLabel}
      tone="primary"
      size={size}
      confirmFirst={confirmFirst}
      loadOnSuccess={loadOnSuccess}
      loadEveryTab={false}
    >
      {children}
    </ActionDialog>
  );
}
