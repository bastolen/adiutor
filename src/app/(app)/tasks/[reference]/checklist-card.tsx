/**
 * @file The Checklist card of a task's page (decision 0088), between its
 * description and its subtasks: the task's one checklist, its items in
 * order, each with its box, who ticked it and when, and how many are done.
 * Whoever works on the project ticks and unticks items, edits what they
 * say, moves them up and down, removes them and adds new ones at the end,
 * in any status of the task; none of it goes in the task's history. Its
 * text comes from `tasks.detail.checklist`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RelativeTime from '@/components/ui/relative-time';
import RowAction from '@/components/ui/row-action';
import { MAX_CHECKLIST_ITEMS } from '@/lib/input-rules';
import type { TaskChecklistItemView, TaskView } from '@/server/tasks';

import { useTaskPersonName } from '../../_tasks/task-person';
import { moveChecklistItemAction, removeChecklistItemAction } from './checklist-actions';
import { AddChecklistItem, ChecklistTick, EditChecklistItem } from './checklist-controls';

/**
 * Who ticked an item and when, under its text.
 *
 * @param props - Component props.
 * @param props.item - The ticked item.
 */
function TickedBy({ item }: { item: TaskChecklistItemView }) {
  const t = useTranslations('tasks.detail.checklist');
  const nameOf = useTaskPersonName();
  const { checkedBy, checkedAt } = item;
  if (!checkedBy || !checkedAt) {
    return null;
  }
  return (
    <span className="flex flex-wrap gap-x-2">
      <span>
        {t('tickedBy', { self: checkedBy.isViewer ? 'yes' : 'no', name: nameOf(checkedBy) })}
      </span>{' '}
      <RelativeTime date={checkedAt} />
    </span>
  );
}

/**
 * An item's line: its box and text, and for whoever may change it, Edit,
 * Up and Down (each off, but focusable, where the item can't go further)
 * and Remove, which asks first.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.item - The item.
 * @param props.first - Whether it's the first item.
 * @param props.last - Whether it's the last item.
 * @param props.changes - Whether the reader may change the checklist.
 */
function ChecklistItem({
  task,
  item,
  first,
  last,
  changes,
}: {
  task: string;
  item: TaskChecklistItemView;
  first: boolean;
  last: boolean;
  changes: boolean;
}) {
  const t = useTranslations('tasks.detail.checklist');
  const { id, text } = item;
  const fields = { task, item: id };
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <ChecklistTick
        task={task}
        item={id}
        text={text}
        checked={item.checkedAt !== null}
        changes={changes}
        note={item.checkedAt ? <TickedBy item={item} /> : null}
      />
      {changes && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 sm:pl-0">
          <EditChecklistItem task={task} item={id} text={text} />
          <RowAction
            action={moveChecklistItemAction}
            fields={{ ...fields, direction: 'up' }}
            label={t('moveUp')}
            ariaLabel={t('moveUpLabel', { text })}
            variant="ghost"
            disabled={first}
            focusableWhenDisabled
          />
          <RowAction
            action={moveChecklistItemAction}
            fields={{ ...fields, direction: 'down' }}
            label={t('moveDown')}
            ariaLabel={t('moveDownLabel', { text })}
            variant="ghost"
            disabled={last}
            focusableWhenDisabled
          />
          <RowAction
            action={removeChecklistItemAction}
            fields={fields}
            label={t('remove')}
            ariaLabel={t('removeLabel', { text })}
            confirm={{
              title: t('removeTitle'),
              description: t('removeDescription', { text }),
              confirmLabel: t('removeConfirm'),
            }}
          />
        </div>
      )}
    </li>
  );
}

/**
 * The Checklist card: to whoever works on the project always (with a line
 * saying it's empty, and the field that adds an item), to everyone else
 * only once it has items. Its description says how many are ticked. A
 * checklist with as many items as it may have says so instead of the
 * field.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.changes - Whether the reader may change the checklist now.
 * @returns The card, or nothing.
 */
export default function ChecklistCard({ task, changes }: { task: TaskView; changes: boolean }) {
  const t = useTranslations('tasks.detail.checklist');
  const { checklist, reference } = task;
  if (checklist.length === 0 && !changes) {
    return null;
  }
  const done = checklist.filter((item) => item.checkedAt !== null).length;
  const full = checklist.length >= MAX_CHECKLIST_ITEMS;
  return (
    <Card
      id="checklist"
      title={t('title')}
      description={
        checklist.length > 0 ? t('progress', { done, total: checklist.length }) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        {checklist.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="flex flex-col" aria-label={t('listLabel')}>
            {checklist.map((item, index) => (
              <ChecklistItem
                key={item.id}
                task={reference}
                item={item}
                first={index === 0}
                last={index === checklist.length - 1}
                changes={changes}
              />
            ))}
          </ul>
        )}
        {changes &&
          (full ? (
            <p className="text-sm text-muted-foreground">
              {t('full', { maximum: MAX_CHECKLIST_ITEMS })}
            </p>
          ) : (
            <div className="border-t border-border pt-4">
              <AddChecklistItem task={reference} />
            </div>
          ))}
      </div>
    </Card>
  );
}
