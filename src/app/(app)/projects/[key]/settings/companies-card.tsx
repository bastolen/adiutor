/**
 * @file The Companies card of a project's Settings (decision 0088): the
 * companies given access, each with its level (a select that saves when one
 * is picked) and a button that takes the access away, and "Give access",
 * which gives another company a level. For the staff who manage the project;
 * while it's archived it only lists them.
 */
import { Building2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import Avatar from '@/components/ui/avatar';
import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RadioField from '@/components/ui/radio-field';
import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import TextLink from '@/components/ui/text-link';
import { PROJECT_LEVELS } from '@/lib/projects';
import type { CompanyChoice, ProjectCompanyView } from '@/server/projects';

import LevelBadge from '../../../_projects/level-badge';
import { giveAccessAction, removeAccessAction } from './actions';
import LevelSelect from './level-select';

/** The level a company gets unless another is chosen: the one that only reads and comments. */
const FIRST_LEVEL = 'follow';

/** The note that says why "Give access" is off: every active company has access already. */
const NONE_LEFT_ID = 'project-companies-none-left';

/**
 * Props for {@link CompaniesCard}.
 */
interface CompaniesCardProps {
  /** The project's key and name, and whether it's archived. */
  project: { key: string; name: string; archived: boolean };
  /** The companies given access. */
  companies: readonly ProjectCompanyView[];
  /** The active companies without access yet, by name. */
  choices: readonly CompanyChoice[];
}

/**
 * The companies with their level, and the buttons that change who has
 * access. Taking access away asks first; its row goes, and focus moves to
 * the card's heading (`RowAction`). Its text comes from
 * `projects.settings.companies` and `projects.levels`.
 */
export default function CompaniesCard({ project, companies, choices }: CompaniesCardProps) {
  const t = useTranslations('projects.settings.companies');
  const tLevels = useTranslations('projects.levels');
  const changes = !project.archived;
  // With no company left to give access, "Give access" is off but stays reachable, and points
  // to the note that says why (`describedBy`).
  const noneLeft = changes && choices.length === 0;
  const give = changes && (
    <ActionDialog
      action={giveAccessAction}
      fields={{ project: project.key }}
      triggerLabel={t('add')}
      title={t('addTitle', { project: project.name })}
      description={t('addDescription')}
      confirmLabel={t('addConfirm')}
      tone="primary"
      disabled={noneLeft}
      focusableWhenDisabled
      describedBy={noneLeft ? NONE_LEFT_ID : undefined}
    >
      <SelectField
        label={t('company')}
        name="company"
        options={choices.map(({ id, name }) => ({ value: id, label: name }))}
        placeholder={t('companyPlaceholder')}
      />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('level')}</legend>
        {PROJECT_LEVELS.map((level) => (
          <RadioField
            key={level}
            name="level"
            value={level}
            label={tLevels(`${level}.label`)}
            description={tLevels(`${level}.description`)}
            defaultChecked={level === FIRST_LEVEL}
          />
        ))}
      </fieldset>
    </ActionDialog>
  );

  return (
    <Card title={t('title')} description={t('description')} actions={give || undefined}>
      {noneLeft && (
        <p id={NONE_LEFT_ID} className="mb-6 text-xs text-muted-foreground">
          {t('noneLeft')}
        </p>
      )}
      {companies.length === 0 ? (
        <EmptyState icon={Building2} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {companies.map((company) => (
            <li
              key={company.id ?? company.name}
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
                <Avatar name={company.name} size="sm" />
                {company.id ? (
                  <TextLink
                    standalone
                    href={`/companies/${company.id}`}
                    className="font-medium wrap-anywhere"
                  >
                    {company.name}
                  </TextLink>
                ) : (
                  <span className="font-medium wrap-anywhere">{company.name}</span>
                )}
                {company.deactivated && <Badge tone="danger">{t('deactivated')}</Badge>}
              </span>
              {changes && company.id ? (
                <div className="flex flex-wrap items-start gap-2">
                  <LevelSelect
                    project={project.key}
                    company={company.id}
                    companyName={company.name}
                    level={company.level}
                  />
                  <RowAction
                    action={removeAccessAction}
                    fields={{ project: project.key, company: company.id }}
                    label={t('remove')}
                    ariaLabel={t('removeLabel', { company: company.name })}
                    variant="danger-subtle"
                    confirm={{
                      title: t('removeTitle', { company: company.name, project: project.name }),
                      description: t('removeDescription'),
                      confirmLabel: t('removeConfirm'),
                    }}
                  />
                </div>
              ) : (
                <LevelBadge level={company.level} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
