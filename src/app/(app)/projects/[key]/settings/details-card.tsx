/**
 * @file The Details card of a project's Settings (decision 0088): its name,
 * key, description and lead, each a row with its value and, for who may
 * change it, a dialog (decision 0083). The staff who manage the project see
 * every row; its lead sees only the description, the one thing they edit.
 * While it's archived nothing changes, so no row has a button.
 */
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import TextField from '@/components/ui/text-field';
import { NAME_MAX_LENGTH, REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import type { LeadChoice, ProjectView } from '@/server/projects';

import descriptionPreview from '../../../_projects/description-preview';
import { describeProjectAction, renameProjectAction, setLeadAction } from './actions';
import NO_LEAD from './no-lead';

/**
 * Props for {@link DetailsCard}.
 */
interface DetailsCardProps {
  /** The project. */
  project: ProjectView;
  /** Whether the reader manages it: every row, the name and the lead with their dialogs. */
  manages: boolean;
  /** Whether the reader edits what it holds: the description's dialog. */
  edits: boolean;
  /** Who may lead it, for the lead's dialog; empty for a reader who doesn't manage it. */
  leadChoices: readonly LeadChoice[];
}

/**
 * The project's details as rows. Its text comes from
 * `projects.settings.details`; the dialogs are client components and get it
 * through the page's `ClientMessages`.
 */
export default function DetailsCard({ project, manages, edits, leadChoices }: DetailsCardProps) {
  const t = useTranslations('projects.settings.details');
  const changes = !project.archived;
  const hidden = <input type="hidden" name="project" value={project.key} />;
  const preview = descriptionPreview(project.description, project.descriptionFormat);
  const { lead } = project;
  const leadChoice = lead?.id ? leadChoices.find(({ id }) => id === lead.id) : undefined;

  const descriptionRow = (
    <SettingRow
      name={t('description.title')}
      value={
        preview ? (
          <span className="line-clamp-2">{preview}</span>
        ) : (
          <span className="text-muted-foreground">{t('description.none')}</span>
        )
      }
    >
      {changes && edits && (
        <SettingDialog
          name={t('description.title')}
          description={t('description.description')}
          action={describeProjectAction}
          saveLabel={t('description.save')}
          setUp={!project.description}
          size="wide"
        >
          {hidden}
          <MarkdownField
            label={t('description.label')}
            name="description"
            rows={10}
            maxLength={REQUEST_TEXT_MAX_LENGTH}
            defaultValue={project.description}
            description={t('description.hint')}
          />
        </SettingDialog>
      )}
    </SettingRow>
  );

  if (!manages) {
    return (
      <Card title={t('title')} description={t('leadDescription')} flush>
        <SettingList>{descriptionRow}</SettingList>
      </Card>
    );
  }

  return (
    <Card
      title={t('title')}
      description={project.archived ? t('archivedDescription') : t('intro')}
      flush
    >
      <SettingList>
        <SettingRow name={t('name.title')} value={project.name}>
          {changes && (
            <SettingDialog
              name={t('name.title')}
              description={t('name.description')}
              action={renameProjectAction}
              saveLabel={t('name.save')}
            >
              {hidden}
              <TextField
                label={t('name.label')}
                name="name"
                maxLength={NAME_MAX_LENGTH}
                defaultValue={project.name}
                autoComplete="off"
                required
              />
            </SettingDialog>
          )}
        </SettingRow>
        <SettingRow
          name={t('key.title')}
          value={<span className="font-mono">{project.key}</span>}
          note={t('key.note', { key: project.key })}
        />
        {descriptionRow}
        <SettingRow
          name={t('lead.title')}
          value={
            lead ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="wrap-anywhere">
                  {leadChoice?.company
                    ? t('lead.atCompany', { name: lead.name, company: leadChoice.company })
                    : lead.name}
                </span>
                {!lead.counts && <Badge tone="warning">{t('lead.doesNotCount')}</Badge>}
              </span>
            ) : (
              <span className="text-muted-foreground">{t('lead.none')}</span>
            )
          }
          note={lead && !lead.counts ? t('lead.doesNotCountNote', { name: lead.name }) : undefined}
        >
          {changes && (
            <SettingDialog
              name={t('lead.title')}
              description={t('lead.description')}
              action={setLeadAction}
              saveLabel={t('lead.save')}
              setUp={!lead}
            >
              {hidden}
              <SelectField
                label={t('lead.label')}
                name="lead"
                options={[
                  { value: NO_LEAD, label: t('lead.noLead') },
                  ...leadChoices.map((choice) => ({
                    value: choice.id,
                    label: choice.name,
                    description: choice.company ?? t('lead.staff'),
                  })),
                ]}
                defaultValue={lead?.counts && lead.id ? lead.id : NO_LEAD}
                description={t('lead.hint')}
              />
            </SettingDialog>
          )}
        </SettingRow>
      </SettingList>
    </Card>
  );
}
