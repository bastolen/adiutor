/**
 * @file The "Delete project" card at the end of an archived project's
 * Settings, for staff Admins (decision 0100): what goes, that it waits first,
 * and the project's key to type before it's planned. Once it's planned, the
 * notice under the project's header says so and cancels it, so the card isn't
 * shown.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import Card from '@/components/ui/card';
import TextField from '@/components/ui/text-field';
import { DELETION_WAIT_DAYS } from '@/lib/deletion';
import { PROJECT_KEY_MAX_LENGTH } from '@/lib/projects';

import { planDeletionAction } from './actions';

/**
 * The card with its dialog, which sends a staff Admin who hasn't lately to
 * confirm it's them first. Its text comes from `projects.settings.deletion`.
 *
 * @param props - Component props.
 * @param props.project - The project's key, which they type to confirm, and its name.
 * @param props.project.key - Its key.
 * @param props.project.name - Its name.
 */
export default function DeleteCard({ project }: { project: { key: string; name: string } }) {
  const t = useTranslations('projects.settings.deletion');
  const { key, name } = project;
  return (
    <Card
      id="delete"
      title={t('title')}
      tone="danger"
      description={t('description', { days: DELETION_WAIT_DAYS })}
    >
      <div>
        <ActionDialog
          action={planDeletionAction}
          fields={{ project: key }}
          triggerLabel={t('open')}
          triggerVariant="danger"
          title={t('dialogTitle', { name })}
          description={t('dialogDescription', { days: DELETION_WAIT_DAYS })}
          confirmLabel={t('confirm')}
          confirmFirst
        >
          <p className="text-sm text-muted-foreground">{t('told', { key })}</p>
          <TextField
            label={t('keyLabel')}
            name="confirmKey"
            maxLength={PROJECT_KEY_MAX_LENGTH}
            description={t('keyHint', { key })}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </ActionDialog>
      </div>
    </Card>
  );
}
