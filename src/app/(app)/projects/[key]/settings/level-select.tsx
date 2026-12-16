/**
 * @file The level of a company in a project (decision 0088), as a select
 * that saves when a level is picked, on the Companies card of the project's
 * Settings. Its text comes from `projects.levels` and
 * `projects.settings.companies`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import SelectField from '@/components/ui/select-field';
import Spinner from '@/components/ui/spinner';
import useSaveOnPick from '@/components/ui/use-save-on-pick';
import { PROJECT_LEVELS, type ProjectLevel } from '@/lib/projects';

import { changeLevelAction } from './actions';

/**
 * Props for {@link LevelSelect}.
 */
interface LevelSelectProps {
  /** The project's key. */
  project: string;
  /** The company's ID. */
  company: string;
  /** The company's name, for the select's name. */
  companyName: string;
  /** Its saved level. */
  level: ProjectLevel;
}

/**
 * A level select that saves when a level is picked (`useSaveOnPick`), like
 * a member's role select. It only commits on Enter, Space or click, so moving
 * through the levels with the arrow keys never saves one by accident. It
 * stays mounted and focusable while saving (busy, not disabled), so keyboard
 * focus stays on it; the outcome is a toast, and a refusal is also shown
 * under the select, which goes back to the saved level.
 */
export default function LevelSelect({ project, company, companyName, level }: LevelSelectProps) {
  const t = useTranslations('projects.settings.companies');
  const tLevels = useTranslations('projects.levels');
  const { formRef, formAction, onSubmit, result, pending, shown, pick, save } = useSaveOnPick(
    changeLevelAction,
    { name: 'level', saved: level },
  );

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-1">
      <input type="hidden" name="project" value={project} />
      <input type="hidden" name="company" value={company} />
      <div className="flex items-center gap-2">
        <div className="w-36">
          <SelectField
            label={t('levelOf', { company: companyName })}
            hideLabel
            name="level"
            options={PROJECT_LEVELS.map((value) => ({
              value,
              label: tLevels(`${value}.label`),
              description: tLevels(`${value}.description`),
            }))}
            value={shown}
            busy={pending}
            onValueChange={(next) => {
              if (next === shown) {
                return;
              }
              pick(next);
              save(next);
            }}
          />
        </div>
        {pending && (
          <>
            <Spinner className="text-muted-foreground" />
            <span className="sr-only" role="status">
              {t('saving')}
            </span>
          </>
        )}
      </div>
      {result && !result.ok && (
        <span role="alert" className="max-w-56 text-xs font-medium text-danger">
          {result.message}
        </span>
      )}
    </form>
  );
}
