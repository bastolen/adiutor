/**
 * @file Shows someone on a task (decision 0088): who created it, wrote a
 * comment or changed it, and who it's assigned to or who's subscribed (one
 * by one, or as a row of avatars). By their name and picture only, never an email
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
import cn from '@/lib/cn';
import type { TaskPerson } from '@/server/tasks';

import YouBadge from '../_people/you-badge';

/**
 * The address of someone's user page, for the readers who may open it.
 *
 * @param person - The person.
 * @returns The path, or `null` when the reader got no ID or the person has no name to link.
 */
export function taskPersonHref(person: Pick<TaskPerson, 'userId' | 'name'>): string | null {
  return person.userId !== null && person.name !== null ? `/admin/users/${person.userId}` : null;
}

/**
 * The name to show for someone on a task: their own, or "Someone".
 *
 * @returns A function that names a person.
 */
export function useTaskPersonName(): (person: Pick<TaskPerson, 'name'>) => string {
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
 * The avatars of several people on a task in a row, overlapping a little,
 * each with the person's name on hover (where the names don't fit, as in a
 * table). The avatars are hidden from screen readers: whoever uses this
 * gives the names as text too. Where only the first few people are shown, a
 * block of the same size after them says how many more there are (`more`).
 * In a narrow place a long row can wrap onto more rows (`wrap`): then they
 * sit side by side with a small gap instead of overlapping, so the rows line
 * up (an overlap's negative margin would push each row's first avatar out).
 *
 * @param props - Component props.
 * @param props.people - The people, in the order to show them.
 * @param props.more - What the block after the avatars says, e.g. "+3"; no block when left out.
 * @param props.wrap - Let a long row wrap, as in the Tasks table's Assigned to column, which
 *   would otherwise widen the table.
 */
export function TaskPeopleAvatars({
  people,
  more = null,
  wrap = false,
}: {
  people: readonly TaskPerson[];
  more?: string | null;
  wrap?: boolean;
}) {
  const nameOf = useTaskPersonName();
  return (
    <span aria-hidden="true" className={cn('flex', wrap ? 'flex-wrap gap-1' : '-space-x-1')}>
      {people.map((person, index) => {
        const name = nameOf(person);
        return (
          <Avatar
            // eslint-disable-next-line react/no-array-index-key -- names can repeat and readers at a company get no IDs; the row is read whole on each render
            key={index}
            name={name}
            size="sm"
            brand={person.staff}
            title={name}
            src={person.picture}
            className="ring-2 ring-surface"
          />
        );
      })}
      {more !== null && (
        <span className="relative inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg bg-muted px-1 text-xs font-semibold text-foreground ring-2 ring-surface">
          {more}
        </span>
      )}
    </span>
  );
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
