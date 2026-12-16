/**
 * @file Shows someone on a task (decision 0088): who created it, wrote a
 * comment or changed it. By their name and picture only, never an email
 * address: everyone who reads the project reads its tasks. Someone without
 * a name, or whose account is gone, is "Someone". For the readers who get
 * their ID (`TaskPerson.userId`: the staff, with `users:view`), the name
 * links to the user's page. Its text comes from `tasks.person` (and the
 * "You" badge's from `people`).
 */
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import Avatar from '@/components/ui/avatar';
import TextLink from '@/components/ui/text-link';
import type { TaskPerson } from '@/server/tasks';

import YouBadge from '../_people/you-badge';

/**
 * The address of someone's user page, for the readers who may open it.
 *
 * @param person - The person.
 * @returns The path, or `null` when the reader got no ID or the person has no name to link.
 */
export function taskPersonHref(person: TaskPerson): string | null {
  return person.userId !== null && person.name !== null ? `/admin/users/${person.userId}` : null;
}

/**
 * The name to show for someone on a task: their own, or "Someone".
 *
 * @returns A function that names a person.
 */
export function useTaskPersonName(): (person: TaskPerson) => string {
  const t = useTranslations('tasks.person');
  const someone = t('someone');
  return (person) => person.name ?? someone;
}

/**
 * Someone's avatar on a task: their picture, or their initials, in the
 * brand colour for the staff.
 *
 * @param props - Component props.
 * @param props.person - The person.
 * @param props.size - Its size: `sm` next to what someone wrote, `xs` in a row of details.
 */
export function TaskAvatar({ person, size = 'sm' }: { person: TaskPerson; size?: 'xs' | 'sm' }) {
  const nameOf = useTaskPersonName();
  return <Avatar name={nameOf(person)} size={size} brand={person.staff} src={person.picture} />;
}

/**
 * Someone's name, with "You" for the reader, in a line that wraps, followed
 * by whatever belongs after it (when they wrote something). The name links
 * to the user's page for readers who got their ID; "Someone" stays plain
 * text.
 *
 * @param props - Component props.
 * @param props.person - The person.
 * @param props.children - What follows the name, e.g. a time.
 */
export default function TaskPersonLine({
  person,
  children = null,
}: {
  person: TaskPerson;
  children?: ReactNode;
}) {
  const nameOf = useTaskPersonName();
  const href = taskPersonHref(person);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {href ? (
        <TextLink standalone href={href} className="wrap-anywhere">
          {nameOf(person)}
        </TextLink>
      ) : (
        <span className="font-medium wrap-anywhere text-foreground">{nameOf(person)}</span>
      )}
      {person.isViewer && <YouBadge />}
      {children}
    </p>
  );
}
