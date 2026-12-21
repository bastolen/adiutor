/**
 * @file The card that archives a project or restores it (decision 0088),
 * last on its Settings, for the staff who manage it. An archived project
 * stays readable to everyone in it, and nothing about it changes until it's
 * restored. Both ask first.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';

import { setArchivedAction } from './actions';

/**
 * "Archive project", or "Restore project" once it's archived. Its text comes
 * from `projects.settings.archive`.
 *
 * @param props - Component props.
 * @param props.project - The project's key and name, and whether it's archived.
 * @param props.project.key - Its key.
 * @param props.project.name - Its name.
 * @param props.project.archived - Whether it's archived.
 * @param props.project.deletionPlanned - Whether its deletion is planned, which has to be cancelled
 *   before it can be restored.
 */
export default function ArchiveCard({
  project,
}: {
  project: { key: string; name: string; archived: boolean; deletionPlanned: boolean };
}) {
  const t = useTranslations('projects.settings.archive');
  const { archived } = project;
  if (project.deletionPlanned) {
    return <Card title={t('restoreTitle')} description={t('plannedDescription')} />;
  }
  return (
    <Card
      title={archived ? t('restoreTitle') : t('title')}
      tone={archived ? 'default' : 'danger'}
      description={archived ? t('archivedDescription') : t('description')}
    >
      <div>
        <RowAction
          action={setArchivedAction}
          fields={{ project: project.key, archived: archived ? 'no' : 'yes' }}
          label={archived ? t('restore.label') : t('archive.label')}
          variant={archived ? 'secondary' : 'danger'}
          confirm={
            archived
              ? {
                  title: t('restore.title', { name: project.name }),
                  description: t('restore.description'),
                  confirmLabel: t('restore.confirm'),
                }
              : {
                  title: t('archive.title', { name: project.name }),
                  description: t('archive.description'),
                  confirmLabel: t('archive.confirm'),
                }
          }
        />
      </div>
    </Card>
  );
}
