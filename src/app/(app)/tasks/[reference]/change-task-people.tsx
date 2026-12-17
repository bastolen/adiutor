/**
 * @file The dialogs on a task's page that change who it's assigned to and
 * who's subscribed to it (decision 0088), for whoever works on the project:
 * a checkbox for everyone who can be chosen, those on the task now ticked.
 * People are named by their key in the project, never a user ID. Their text
 * comes from `tasks.detail.people`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import CheckboxField from '@/components/ui/checkbox-field';
import type { AssignableTaskPerson, SubscribableTaskPerson } from '@/server/tasks';

import { changeTaskAssigneesAction, changeTaskSubscribersAction } from './actions';

/** Someone a dialog offers, whether they're on the task now. */
interface PersonChoice {
  /** The key that stands for them in the project (never a user ID). */
  key: string;
  /** Their name. */
  name: string;
  /** Whether they're the one who opened the dialog. */
  isViewer: boolean;
  /** Whether they're the project's lead. */
  lead: boolean;
  /** Whether they're on the task now: assigned, or subscribed. */
  on: boolean;
}

/**
 * The checkboxes of a dialog: the viewer first, then everyone else in the
 * order given (the lead, then by name, as the service sorts them). Who was
 * on the task when the dialog opened goes with them (`was_<name>`), so only
 * what its user changed is saved: someone a colleague added or removed since
 * the page loaded, whom they left alone, stays as the colleague left them.
 * Both are kept while the dialog is open, also when the page behind it is
 * refreshed: the checkboxes don't follow a refresh either, and the two have
 * to stay what its user saw. With nobody to choose, it says so.
 *
 * @param props - Component props.
 * @param props.name - The checkboxes' name: `assignee` or `subscriber`.
 * @param props.legend - What the people are, e.g. "People who work on the project".
 * @param props.choices - The people to offer.
 */
function PeopleFields({
  name,
  legend,
  choices,
}: {
  name: string;
  legend: string;
  choices: readonly PersonChoice[];
}) {
  const t = useTranslations('tasks.detail.people');
  // A stable sort: the viewer first, the rest as they came.
  const [started] = useState(() =>
    [...choices].sort((a, b) => Number(b.isViewer) - Number(a.isViewer)),
  );

  if (started.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noChoices')}</p>;
  }
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-sm font-medium text-foreground">{legend}</legend>
      {started
        .filter(({ on }) => on)
        .map(({ key }) => (
          <input key={key} type="hidden" name={`was_${name}`} value={key} />
        ))}
      {started.map((choice) => (
        <CheckboxField
          key={choice.key}
          name={name}
          value={choice.key}
          label={t('person', {
            name: choice.name,
            you: choice.isViewer ? 'yes' : 'no',
            lead: choice.lead ? 'yes' : 'no',
          })}
          defaultChecked={choice.on}
        />
      ))}
    </fieldset>
  );
}

/**
 * A button that opens a dialog to change who a task is assigned to, with a
 * checkbox for everyone who works on its project, the lead first. Each person
 * assigned or removed shows in the task's activity, and assigning someone
 * subscribes them.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-12`.
 * @param props.choices - Who can be assigned (`listAssignable`), with who is now.
 */
export function ChangeTaskAssignees({
  task,
  choices,
}: {
  task: string;
  choices: readonly AssignableTaskPerson[];
}) {
  const t = useTranslations('tasks.detail.people');
  const tActions = useTranslations('common.actions');
  return (
    <ActionDialog
      action={changeTaskAssigneesAction}
      fields={{ task }}
      triggerLabel={tActions('change')}
      triggerAriaLabel={t('changeAssignees')}
      triggerVariant="quiet"
      title={t('assigneesTitle')}
      description={t('assigneesDescription')}
      confirmLabel={t('saveAssignees')}
      tone="primary"
    >
      <PeopleFields
        name="assignee"
        legend={t('assigneesLabel')}
        choices={choices.map(({ key, name, isViewer, lead, assigned }) => ({
          key,
          name,
          isViewer,
          lead,
          on: assigned,
        }))}
      />
    </ActionDialog>
  );
}

/**
 * A button that opens a dialog to change who is subscribed to a task, with a
 * checkbox for everyone in its project (its staff members and its companies'
 * people) and for whoever is subscribed now, so everyone the task shows as
 * subscribed can be unsubscribed. Subscribing leaves nothing in the task's
 * activity.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-12`.
 * @param props.choices - Who can be subscribed or unsubscribed (`listTaskSubscribable`), with who
 *   is now.
 */
export function ChangeTaskSubscribers({
  task,
  choices,
}: {
  task: string;
  choices: readonly SubscribableTaskPerson[];
}) {
  const t = useTranslations('tasks.detail.people');
  const tActions = useTranslations('common.actions');
  return (
    <ActionDialog
      action={changeTaskSubscribersAction}
      fields={{ task }}
      triggerLabel={tActions('change')}
      triggerAriaLabel={t('changeSubscribers')}
      triggerVariant="quiet"
      title={t('subscribersTitle')}
      description={t('subscribersDescription')}
      confirmLabel={t('saveSubscribers')}
      tone="primary"
    >
      <PeopleFields
        name="subscriber"
        legend={t('subscribersLabel')}
        choices={choices.map(({ key, name, isViewer, subscribed }) => ({
          key,
          name,
          isViewer,
          lead: false,
          on: subscribed,
        }))}
      />
    </ActionDialog>
  );
}
