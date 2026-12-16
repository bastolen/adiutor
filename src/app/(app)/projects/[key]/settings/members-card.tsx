/**
 * @file The Members card of a project's Settings (decision 0088): the staff
 * members of the project, each with a button that takes them off it, and
 * buttons that add one ("Add member") or the reader themself ("Add
 * myself", for a staff Admin or Manager who isn't a member yet). For the
 * staff who manage the project; while it's archived it only lists them.
 */
import { Users } from 'lucide-react';
import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import Avatar from '@/components/ui/avatar';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import TextLink from '@/components/ui/text-link';
import type { MemberChoice, ProjectMemberView } from '@/server/projects';

import { addMemberAction, removeMemberAction } from './actions';

/** The note that says why "Add member" is off: everyone on the staff is a member already. */
const NONE_LEFT_ID = 'project-members-none-left';

/**
 * Props for {@link MembersCard}.
 */
interface MembersCardProps {
  /** The project's key and name. */
  project: { key: string; name: string; archived: boolean };
  /** Its staff members. */
  members: readonly ProjectMemberView[];
  /** The staff who could be added, by name with their address. */
  choices: readonly MemberChoice[];
  /** Whether the reader may add themself: they manage it and aren't a member yet. */
  canAddSelf: boolean;
}

/**
 * The members, by name with their staff role, and the buttons that change
 * who they are. Removing someone asks first; their row goes, and focus moves
 * to the card's heading (`RowAction`). Its text comes from
 * `projects.settings.members` and `roles`.
 */
export default function MembersCard({ project, members, choices, canAddSelf }: MembersCardProps) {
  const t = useTranslations('projects.settings.members');
  const tRoles = useTranslations('roles');
  const changes = !project.archived;
  // With nobody left to add, "Add member" is off but stays reachable, and points to the note
  // that says why (`describedBy`).
  const noneLeft = changes && choices.length === 0;
  const actions = changes && (
    <div className="flex flex-wrap items-center gap-2">
      {canAddSelf && (
        <RowAction
          action={addMemberAction}
          fields={{ project: project.key, user: 'me' }}
          label={t('addYourself')}
        />
      )}
      <ActionDialog
        action={addMemberAction}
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
          label={t('person')}
          name="user"
          options={choices.map(({ id, name, email }) => ({
            value: id,
            label: name,
            description: email,
          }))}
          placeholder={t('personPlaceholder')}
        />
      </ActionDialog>
    </div>
  );

  return (
    <Card title={t('title')} description={t('description')} actions={actions || undefined}>
      {noneLeft && (
        <p id={NONE_LEFT_ID} className="mb-6 text-xs text-muted-foreground">
          {t('noneLeft')}
        </p>
      )}
      {members.length === 0 ? (
        <EmptyState icon={Users} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul aria-label={t('listLabel')} className="-my-3 divide-y divide-border">
          {members.map((member) => (
            <li
              key={member.id ?? member.name}
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex min-w-0 items-center gap-3 text-sm">
                <Avatar name={member.name} size="sm" brand />
                <span className="flex min-w-0 flex-col">
                  {member.id ? (
                    <TextLink
                      standalone
                      href={`/admin/users/${member.id}`}
                      className="font-medium wrap-anywhere"
                    >
                      {member.name}
                    </TextLink>
                  ) : (
                    <span className="font-medium wrap-anywhere">{member.name}</span>
                  )}
                  {member.role && (
                    <span className="text-xs text-muted-foreground">
                      {tRoles(`${member.role}.label`)}
                    </span>
                  )}
                </span>
              </span>
              {changes && member.id && (
                <div>
                  <RowAction
                    action={removeMemberAction}
                    fields={{ project: project.key, user: member.id }}
                    label={t('remove')}
                    ariaLabel={t('removeLabel', { name: member.name })}
                    variant="danger-subtle"
                    confirm={{
                      title: t('removeTitle', { name: member.name, project: project.name }),
                      description: t('removeDescription'),
                      confirmLabel: t('removeConfirm'),
                    }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
