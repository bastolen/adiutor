/**
 * @file The View button of a `SettingRow` and the dialog it opens, for a
 * setting that's only shown because the server's environment chooses it
 * (decision 0083): everything it chose, where the row only has the gist.
 */
'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import Button from './button';
import Modal from './modal';
import { useTransientState } from './use-transient-state';

/**
 * Props for {@link SettingView}.
 */
interface SettingViewProps {
  /** The setting's name, as its row has it: the dialog's title, and the button's name with "View". */
  name: string;
  /** Why it can't be changed here (`useSetByEnvironment`). */
  description: string;
  /** What was chosen, usually a `DescriptionList`, without any secret. */
  children: ReactNode;
}

/**
 * "View", named with the setting for screen readers, and its dialog. Escape
 * and the close button close it, and focus returns to the button.
 */
export default function SettingView({ name, description, children }: SettingViewProps) {
  const t = useTranslations('common.actions');
  const [open, setOpen] = useTransientState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        aria-label={t('viewNamed', { name })}
        onClick={() => setOpen(true)}
      >
        {t('view')}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={name} description={description}>
        {children}
      </Modal>
    </>
  );
}
