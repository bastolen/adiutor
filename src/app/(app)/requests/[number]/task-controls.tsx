/**
 * @file The controls of a request's Tasks card (decision 0090): Link a task,
 * a dialog that takes a task's number with its project's key, and Turn into
 * a task, a menu of the projects the reader works on, each opening that
 * project's new-task form filled in from the request. Their text comes from
 * `requests.tasks`, which the page passes through `ClientMessages`.
 */
'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import {
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRoot,
  MenuTrigger,
} from '@/components/ui/dropdown-menu';
import TextField from '@/components/ui/text-field';
import { TASK_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';
import { newTaskPath } from '@/lib/tasks';

import { linkTaskToRequestAction } from './task-actions';

/** A project a task can be linked from or made in, as the controls name it. */
export interface TaskProjectChoice {
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
}

/**
 * A button that opens a dialog to link a task to the request, by its number
 * with its project's key.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.example - A task's number as it's shown, e.g. "WEB-12", for the hint.
 */
export function LinkTaskToRequestDialog({
  request,
  example,
}: {
  request: number;
  example: string;
}) {
  const t = useTranslations('requests.tasks');
  return (
    <ActionDialog
      action={linkTaskToRequestAction}
      fields={{ request: String(request) }}
      triggerLabel={t('add')}
      title={t('addTitle')}
      description={t('addDescription')}
      confirmLabel={t('addConfirm')}
      tone="primary"
    >
      <TextField
        label={t('numberLabel')}
        name="task"
        maxLength={TASK_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}

/**
 * Turn into a task: a menu of the projects, each a link to its new-task
 * form with the request in the address (`?request=AD-142`), which fills the
 * form in and links the task once it's created. Nothing changes until then.
 *
 * @param props - Component props.
 * @param props.request - The request's number with the prefix, e.g. "AD-142".
 * @param props.projects - The projects the reader may make a task in, by name.
 */
export function TurnIntoTaskMenu({
  request,
  projects,
}: {
  request: string;
  projects: readonly TaskProjectChoice[];
}) {
  const t = useTranslations('requests.tasks');
  return (
    <MenuRoot>
      <MenuTrigger asChild>
        <Button variant="secondary" size="sm">
          {t('turn')}
          <ChevronDown aria-hidden="true" />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuLabel>{t('turnProject')}</MenuLabel>
        {projects.map((project) => (
          <MenuItem key={project.key} asChild>
            <Link href={`${newTaskPath(project.key)}?${new URLSearchParams({ request })}`}>
              <span className="wrap-anywhere">{project.name}</span>
            </Link>
          </MenuItem>
        ))}
      </MenuContent>
    </MenuRoot>
  );
}
