/**
 * @file The Checklist section of a task's Description card (decision 0088),
 * under the description and above the subtasks: the task's one checklist,
 * its items in order, each with its box and who ticked it and when, and how
 * many are done beside its name. Whoever works on the project ticks and
 * unticks items, and edits, moves and removes one from its "⋯" menu; they
 * add items with the form the section's "Add item" button (or the page's Add
 * menu) opens at the end of the list, in any status of the task; none of it
 * goes in the task's history. A checklist without items shows only while
 * that form is open (`TaskSection`). Its text comes from
 * `tasks.detail.checklist`.
 */
import { useTranslations } from 'next-intl';

import RelativeTime from '@/components/ui/relative-time';
import { MAX_CHECKLIST_ITEMS } from '@/lib/input-rules';
import type { TaskChecklistItemView, TaskView } from '@/server/tasks';

import { useTaskPersonName } from '../../_tasks/task-person';
import { AddChecklistItem, ChecklistItemMenu, ChecklistTick } from './checklist-controls';
import { TaskSection } from './task-sections';

/**
 * Who ticked an item and when, beside its text on a wide screen and under it
 * on a narrow one.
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
 * An item's line: its box and text, who ticked it, and for whoever may
 * change it the "⋯" menu with Edit, Move up, Move down (off where the item
 * can't go further) and Remove, which asks first.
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
  const { id, text } = item;
  return (
    <li className="flex items-start gap-2">
      <ChecklistTick
        task={task}
        item={id}
        text={text}
        checked={item.checkedAt !== null}
        changes={changes}
        note={item.checkedAt ? <TickedBy item={item} /> : null}
      />
      {changes && <ChecklistItemMenu task={task} item={id} text={text} first={first} last={last} />}
    </li>
  );
}

/**
 * The Checklist section. With items, its heading folds it (folded at first
 * once every item is ticked) and says how many are ticked; whoever may
 * change it gets "Add item", which opens the form at the end of the list,
 * or, once the checklist holds as many items as it may, a line saying so
 * instead. Without items it shows only while its form is open.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.changes - Whether the reader may change the checklist now.
 */
export default function ChecklistSection({ task, changes }: { task: TaskView; changes: boolean }) {
  const t = useTranslations('tasks.detail.checklist');
  const { checklist, reference } = task;
  const done = checklist.filter((item) => item.checkedAt !== null).length;
  const full = checklist.length >= MAX_CHECKLIST_ITEMS;
  const adds = changes && !full;
  return (
    <TaskSection
      name="checklist"
      title={t('title')}
      note={t('progress', { done, total: checklist.length })}
      count={checklist.length}
      startsFolded={checklist.length > 0 && done === checklist.length}
      addLabel={adds ? t('addItem') : null}
      form={adds ? <AddChecklistItem task={reference} /> : null}
    >
      <ul className="flex flex-col gap-1" aria-label={t('listLabel')}>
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
      {changes && full && (
        <p className="pt-2 text-sm text-muted-foreground">
          {t('full', { maximum: MAX_CHECKLIST_ITEMS })}
        </p>
      )}
    </TaskSection>
  );
}
