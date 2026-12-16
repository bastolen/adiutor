/**
 * @file The dialog that changes an app, on its page. Its text comes from
 * `admin.settings.apps`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';

import { editAppAction } from '../actions';
import AppFields, { type EditedApp } from '../app-fields';

/** Props for {@link EditAppDialog}. */
interface EditAppDialogProps {
  /** The app's ID. */
  id: string;
  /** The app as it is. */
  app: EditedApp;
}

/**
 * "Edit", which sends the user to confirm it's them first when they haven't
 * lately (a change decides where people's access goes), then opens a dialog
 * with the app's fields as they are, without its kind, which never changes. A
 * success is a toast that says how many people were disconnected; a refusal
 * stays in the dialog.
 */
export default function EditAppDialog({ id, app }: EditAppDialogProps) {
  const t = useTranslations('admin.settings.apps.edit');
  return (
    <ActionDialog
      action={editAppAction}
      fields={{ app: id }}
      triggerLabel={t('button')}
      title={t('title', { name: app.name })}
      description={t('description')}
      confirmLabel={t('confirm')}
      tone="primary"
      confirmFirst
    >
      <AppFields app={app} />
    </ActionDialog>
  );
}
