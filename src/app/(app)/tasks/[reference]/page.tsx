/**
 * @file A task's page, served at `/tasks/[reference]` (decision 0088): its
 * title and description, with its checklist, subtasks and linked tasks as
 * sections of the Description card (each shown once it has something), its
 * activity (comments and changes, newest first), and next to them its
 * details (the task it's a subtask of, status, priority, due date, project,
 * and who created it and when) and its linked requests. Its address names it the way people see it
 * (`/tasks/ABC-12`); the key in other capitals redirects there. Everyone who may see the task's project
 * may open it; anyone else gets the 404 page, as for a task that doesn't
 * exist, and so does everyone while projects are off. A subtask's Back link
 * goes to its parent.
 *
 * Whoever works on the project (`mayChangeTask`) changes the task's status,
 * title, priority and due date, and edits its description while it's open;
 * whoever may comment (`mayCommentOnTask`) comments, in any status, and
 * edits their own comments while it's open (the service decides that, with
 * `edit`), mentioning people in what they write. Whoever works on the
 * project also changes who the task is assigned to (`mayAssign`) and who's
 * subscribed to it (`maySubscribeOthers`), each in a dialog that names
 * people by their key, keeps its checklist (`mayChangeChecklist`),
 * breaks it down into subtasks (`mayChangeSubtasks`), links it to other
 * tasks (`mayLinkTasks`) and logs time on it (`task.time`, decision 0093):
 * the header's Add menu opens the form of the checklist's or the subtasks'
 * section (or the dialog that puts an existing task under this one, the one
 * that links a task, the one that logs time, or, while the task has none,
 * the one that puts it in a milestone or labels it), each section's own
 * button does too once it has items, and each line has a "⋯" menu of its
 * actions. The Details card's Milestone and Labels rows show once the task
 * has them, each with a "⋯" menu that changes them (`choices`, which the
 * service gives only to whoever may). The Requests card
 * shows the linked requests its reader may read, and the staff who work on
 * requests link more (`requestsOfTask`, decision 0090); everyone in the
 * project subscribes and unsubscribes themselves (`maySubscribeToTask`). An archived project's
 * tasks show no controls, nor does anything while a staff member is signed
 * in as someone: both are only read, which a notice says. Who may do what
 * comes from the rules in `src/lib/tasks`, which the services apply too.
 *
 * Files (decision 0089): while people can attach files, what the reader
 * writes takes files; each text shows its files under it, with Remove for
 * whoever may remove them; the Files card under the details lists every
 * file on the task, and the viewer steps through them all.
 */
import { notFound, redirect } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { getTimeZone, getTranslations } from 'next-intl/server';
import { cache, type ReactNode, Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Alert from '@/components/ui/alert';
import Card from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import RelativeTime from '@/components/ui/relative-time';
import RowAction from '@/components/ui/row-action';
import SaveOnPickSelect from '@/components/ui/save-on-pick-select';
import { PageSkeleton } from '@/components/ui/skeleton';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import { todayIn } from '@/lib/calendar';
import cn from '@/lib/cn';
import displayName from '@/lib/display-name';
import ClientMessages from '@/lib/i18n/client-messages';
import {
  MAX_CHECKLIST_ITEMS,
  MAX_SUBTASKS,
  MAX_TASK_LINKS,
  MAX_TASK_TIME_ENTRIES,
} from '@/lib/input-rules';
import { searchParam, type SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import {
  mayAssign,
  mayChangeChecklist,
  mayChangeSubtasks,
  mayChangeTask,
  mayCommentOnTask,
  mayLinkTasks,
  maySubscribeOthers,
  maySubscribeToTask,
  formatTaskNumber,
  projectTasksPath,
  TASK_DESCRIPTION_ANCHOR,
  TASK_STATUSES,
  taskPath,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { attachmentsOn } from '@/server/attachments';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { checkedPageMetadata } from '@/server/page-metadata';
import { requestsOfTask } from '@/server/request-tasks';
import {
  getTask,
  listAssignable,
  listTaskSubscribable,
  MAX_EARLIER_TASK_CHUNKS,
  type TaskView,
} from '@/server/tasks';

import { attachedCount } from '../../_attachments/attachment-list';
import type { Attaching } from '../../_attachments/attachment-picker';
import AttachmentViewer from '../../_attachments/attachment-viewer';
import TaskPersonLine, { TaskAvatar, useTaskPersonName } from '../../_tasks/task-person';
import TaskText from '../../_tasks/task-text';
import { changeTaskStatusAction, changeTaskSubscriptionAction } from './actions';
import { ChangeTaskAssignees, ChangeTaskSubscribers } from './change-task-people';
import ChecklistSection from './checklist-section';
import CommentForm from './comment-form';
import DeleteTaskDialog from './delete-task-dialog';
import EditTaskDetails from './edit-task-details';
import EditableTaskText from './editable-task-text';
import LinkedTasksSection from './linked-tasks-section';
import { LabelsMenu, MilestoneDialogHost, MilestoneMenu } from './milestone-labels';
import SubtasksSection, { EXAMPLE_NUMBER } from './subtasks-section';
import TaskActivity from './task-activity';
import TaskAttachmentList from './task-attachment-list';
import TaskDetails from './task-details';
import TaskEditedNote from './task-edited-note';
import TaskFiles from './task-files';
import TaskRequestsCard from './task-requests-card';
import { AddToTaskMenu, TaskSections } from './task-sections';
import TaskTimeSection from './task-time-section';

/** How many earlier chunks of the activity an address asks for: `?earlier=2`. */
const EARLIER_PATTERN = /^[1-9]\d?$/;

/** What a task's address may ask of its page, kept when another spelling redirects to it. */
const KEPT_PARAMS = ['earlier', 'created'] as const;

/**
 * How many earlier chunks of the activity an address asks for.
 *
 * @param query - The address's query.
 * @returns The chunks to add to the latest one, at most `MAX_EARLIER_TASK_CHUNKS`.
 */
function earlierOf(query: SearchParams): number {
  const asked = searchParam(query.earlier);
  return asked && EARLIER_PATTERN.test(asked)
    ? Math.min(Number(asked), MAX_EARLIER_TASK_CHUNKS)
    : 0;
}

/**
 * Reads a task for the actor, once per request for the same actor, address
 * and chunks (`getActor` gives the same actor throughout a request), so the
 * page's title and the page itself read it once.
 */
const loadTask = cache((actor: Actor, segment: string, earlier: number) =>
  getTask(appContext, actor, segment, { earlier }),
);

/**
 * Reads a task the actor may see, or `null` when it doesn't exist, isn't
 * visible to them or projects are off.
 *
 * @param actor - Who reads it.
 * @param segment - The task, as the address names it.
 * @param earlier - How many earlier chunks of the activity to add.
 * @returns The task, or `null`.
 */
async function findTask(actor: Actor, segment: string, earlier: number): Promise<TaskView | null> {
  try {
    return await loadTask(actor, segment, earlier);
  } catch (error) {
    if (error instanceof ServiceError) {
      return null;
    }
    throw error;
  }
}

/**
 * Page metadata: "Task ABC-12 · Adiutor" for those who may see the task,
 * and the 404 page's title for everyone else, who get the 404 page. It
 * names the task by its number, never by its title: titles end up in the
 * browser history, and a task's title is something a person wrote.
 */
// i18n-check t('tasks.detail.title')
export const generateMetadata = checkedPageMetadata(
  'tasks.detail.title',
  async (actor, { params, searchParams }: PageProps<'/tasks/[reference]'>) => {
    const [{ reference }, query] = await Promise.all([params, searchParams]);
    const task = await findTask(actor, reference, earlierOf(query));
    return task && { reference: task.reference };
  },
);

/**
 * The current address of a task someone opened at another spelling of its
 * number (`/tasks/abc-12`), asking the same of the page.
 *
 * @param reference - The task's number with its key, e.g. "ABC-12".
 * @param query - The query of the address that was opened.
 * @returns The path, e.g. `/tasks/ABC-12?earlier=1`.
 */
function currentAddress(reference: string, query: SearchParams): string {
  const kept = new URLSearchParams();
  for (const name of KEPT_PARAMS) {
    const value = searchParam(query[name]);
    if (value) {
      kept.set(name, value);
    }
  }
  return kept.size > 0 ? `${taskPath(reference)}?${kept}` : taskPath(reference);
}

/**
 * The task's description: who created it and when, then what they wrote,
 * with its Edit button for whoever may edit it now (`description.edit`),
 * then its files, then the Checklist, Subtasks and Linked tasks sections. An empty
 * description says there is none. Its card's anchor
 * (`TASK_DESCRIPTION_ANCHOR`) is where the Files card links to.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.address - The whole address of the task's page, for the note above copied code.
 * @param props.attaching - What attaching needs, while people can attach files.
 * @param props.sections - The Checklist, Subtasks and Linked tasks sections, under the files.
 */
function TaskDescription({
  task,
  address,
  attaching,
  sections,
}: {
  task: TaskView;
  address: string;
  attaching: Attaching | null;
  sections: ReactNode;
}) {
  const t = useTranslations('tasks.detail');
  const nameOf = useTaskPersonName();
  const { description } = task;
  const source = { url: address, writer: nameOf(task.createdBy), at: task.createdAt };
  const text =
    description.text === '' ? (
      <p className="text-sm text-muted-foreground">{t('noDescription')}</p>
    ) : (
      <TaskText
        text={description}
        id="description"
        className="text-sm text-foreground"
        source={source}
      />
    );
  return (
    <Card id={TASK_DESCRIPTION_ANCHOR} title={t('description')}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <TaskAvatar person={task.createdBy} />
          <TaskPersonLine person={task.createdBy}>
            <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
              <RelativeTime date={task.createdAt} />
              <TaskEditedNote
                text={description}
                id="description"
                source={source}
                deleteFrom={task.permissions.includes('project:delete') ? task.reference : null}
              />
            </span>
          </TaskPersonLine>
        </div>
        {description.edit ? (
          <EditableTaskText
            task={task.reference}
            comment={null}
            edit={description.edit}
            attaching={attaching}
            attached={attachedCount(description.attachments)}
          >
            {text}
          </EditableTaskText>
        ) : (
          text
        )}
        <TaskAttachmentList task={task.reference} attachments={description.attachments} />
        {sections}
      </div>
    </Card>
  );
}

/**
 * Loads and shows a task, with the controls its reader may use. An address
 * that names it another way than its page's own (`abc-12`) redirects there
 * first. The client components below (`EditTaskDetails`, the Add menu,
 * `EditableTaskText`, `CommentForm`, `ChangeTaskAssignees`,
 * `ChangeTaskSubscribers`, the Checklist section's controls, the Subtasks
 * section's `QuickAddSubtask` and menus, `AddExistingSubtask`, the Linked
 * tasks section's menus, the link dialogs, and the files' tiles, picker and
 * viewer) get their part of
 * `tasks.detail`, `tasks.priority` and `attachments` through
 * `ClientMessages`. `TaskSections` goes around the header and the cards, so
 * the Add menu can open a section's form, and so does `MilestoneDialogHost`,
 * so the milestone dialog stays open when a refresh takes away the Add
 * menu's entry or the Milestone row that opened it.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the task's number with its project's key.
 * @param props.searchParams - Query parameters: `earlier`, how many earlier chunks of the
 *   activity to show besides the latest, and `created`, set by the redirect after the task was
 *   created.
 */
async function TaskContent({
  params,
  searchParams,
}: {
  params: Promise<{ reference: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [t, tStatus, timeZone, actor, { reference: segment }, query] = await Promise.all([
    getTranslations('tasks.detail'),
    getTranslations('tasks.status'),
    getTimeZone(),
    getActor(),
    params,
    searchParams,
  ]);
  const task = await findTask(actor, segment, earlierOf(query));
  // A task the reader may not see ends on the 404 page, like one that doesn't exist.
  if (task === null) {
    notFound();
  }
  const { reference, project, history } = task;
  // The key in other capitals: the page is at the number as people see it.
  if (segment !== reference) {
    redirect(currentAddress(reference, query));
  }
  const permissions = new Set(task.permissions);
  // An archived project is only read (its permissions say so already), and so is every project
  // while a staff member is signed in as someone: the services refuse it too.
  const readOnly = project.archived || actor.signedInAs !== null;
  const changes = !readOnly && mayChangeTask(permissions);
  const comments = !readOnly && mayCommentOnTask(permissions);
  const assigns = !readOnly && mayAssign(permissions);
  const subscribesOthers = !readOnly && maySubscribeOthers(permissions);
  const subscribes = !readOnly && maySubscribeToTask(permissions);
  const breaksDown = !readOnly && mayChangeSubtasks(permissions);
  const keepsChecklist = !readOnly && mayChangeChecklist(permissions);
  const links = !readOnly && mayLinkTasks(permissions);
  // Who the dialogs offer, for whoever may change it: never a user ID, a key in the project each.
  // The linked requests are the ones the reader may read, with what they may change. Files go
  // with what the reader writes, while people can attach files: whoever works on the project may
  // also comment, so this covers the description's editor too.
  const [assignable, subscribable, requests, on] = await Promise.all([
    assigns ? listAssignable(appContext, actor, reference) : [],
    subscribesOthers ? listTaskSubscribable(appContext, actor, reference) : [],
    requestsOfTask(appContext, actor, reference),
    comments ? attachmentsOn(appContext) : null,
  ]);
  const attaching = on && { maxFileMb: on.maxFileMb };
  // Who time can be logged for: the people who work on the project, the reader among them, by
  // their key, for whoever may log for others (they may assign, so the list is loaded).
  const timeWorkers = task.time.mayLogForOthers
    ? assignable.map(({ key, name, isViewer }) => ({ key, name, isViewer }))
    : [];
  // What the Add menu offers: only what the reader may add now, and room is left for.
  const addsItem = keepsChecklist && task.checklist.length < MAX_CHECKLIST_ITEMS;
  const addsSubtask = breaksDown && task.parent === null && task.subtasks.length < MAX_SUBTASKS;
  const addsLink = links && task.links.length < MAX_TASK_LINKS;
  const logsTime = task.time.mayLog && task.time.entries.length < MAX_TASK_TIME_ENTRIES;
  // The milestone and the labels are changed by whoever the service gave choices to; a task that
  // has neither starts in the Add menu, one that has changes them from its row's menu.
  const { choices } = task;
  const addsMilestone =
    choices !== null && task.milestone === null && choices.milestones.length > 0;
  const addsLabels = choices !== null && task.labels.length === 0 && choices.labels.length > 0;
  // Another task's number, for the hints of the dialogs that take one.
  const example = formatTaskNumber(project.key, EXAMPLE_NUMBER);
  let notice: string | null = null;
  if (project.archived) {
    notice = t('archived');
  } else if (actor.signedInAs) {
    notice = t('signedInAs', { name: displayName(actor) });
  }

  // The task's whole address, for the note above code copied from its texts.
  const address = `${appContext.baseUrl}${taskPath(reference)}`;
  // One chunk more than the page shows, while there's more than it shows and it may show more.
  const earlierHref =
    history.total > history.entries.length && history.earlierChunks < MAX_EARLIER_TASK_CHUNKS
      ? `${taskPath(reference)}?${new URLSearchParams({ earlier: String(history.earlierChunks + 1) })}`
      : null;

  return (
    <ClientMessages
      namespaces={[
        'tasks.detail.add',
        'tasks.detail.edit',
        'tasks.detail.comment',
        'tasks.detail.editDetails',
        'tasks.detail.checklist',
        'tasks.detail.people',
        'tasks.detail.subtasks',
        'tasks.detail.links',
        'tasks.detail.time',
        'tasks.detail.requests',
        'tasks.detail.milestone',
        'tasks.detail.labels',
        'tasks.detail.deletion',
        'tasks.priority',
        'attachments',
      ]}
    >
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        // Each control adds its card's anchor.
        returnTo={currentAddress(reference, { earlier: query.earlier })}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        {/* Every file on the task, in the Files card's order, for the viewer to step through: also
        those on comments further back than the page shows. */}
        <AttachmentViewer
          files={task.files.map(({ id, name, size, preview }) => ({ id, name, size, preview }))}
        >
          <TaskSections>
            <MilestoneDialogHost
              task={reference}
              current={task.milestone}
              milestones={choices?.milestones ?? []}
            >
              <PageHeader
                title={<span className="wrap-anywhere">{task.title}</span>}
                description={<span className="font-mono">{reference}</span>}
                back={
                  task.parent
                    ? {
                        href: taskPath(task.parent.reference),
                        label: t('backToParent', { reference: task.parent.reference }),
                      }
                    : {
                        href: projectTasksPath(project.key),
                        label: t('back', { project: project.name }),
                      }
                }
                actions={
                  (addsItem ||
                    addsSubtask ||
                    addsLink ||
                    addsMilestone ||
                    addsLabels ||
                    logsTime ||
                    changes) && (
                    <>
                      <AddToTaskMenu
                        checklist={addsItem}
                        subtask={addsSubtask}
                        existing={addsSubtask ? { task: reference, example } : null}
                        link={addsLink ? { task: reference, example } : null}
                        milestone={addsMilestone}
                        labels={addsLabels ? { task: reference, choices: choices.labels } : null}
                        time={logsTime ? { task: reference, workers: timeWorkers } : null}
                      />
                      {changes && (
                        <EditTaskDetails
                          task={reference}
                          details={{
                            title: task.title,
                            priority: task.priority,
                            due: task.dueOn,
                            estimate: task.estimateMinutes,
                          }}
                        />
                      )}
                    </>
                  )
                }
              />

              {/* Set by the redirect after the task was created; not part of any link on this page. */}
              {searchParam(query.created) === '1' && (
                <ToastOnArrival message={t('justCreated')} param="created" />
              )}

              {notice && <Alert tone="info">{notice}</Alert>}

              {/* On a wide screen the details stand next to the description and the activity; on a
        narrower one they come between the two, in the order they're read. The first row is as
        tall as the description, so no gap opens between it and the activity. */}
              <div className="flex flex-col gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr] xl:items-start">
                <div className="flex flex-col gap-6 xl:col-start-1 xl:row-start-1">
                  <TaskDescription
                    task={task}
                    address={address}
                    attaching={attaching}
                    sections={
                      <>
                        <ChecklistSection task={task} changes={keepsChecklist} />
                        <SubtasksSection
                          task={task}
                          today={todayIn(timeZone)}
                          changes={breaksDown}
                        />
                        <LinkedTasksSection task={task} today={todayIn(timeZone)} changes={links} />
                        <TaskTimeSection task={task} workers={timeWorkers} logs={logsTime} />
                      </>
                    }
                  />
                </div>

                <div className="flex flex-col gap-6 xl:col-start-2 xl:row-span-2 xl:row-start-1">
                  <TaskDetails
                    task={task}
                    actions={
                      task.permissions.includes('project:delete') && (
                        <DeleteTaskDialog
                          reference={task.reference}
                          project={task.project.key}
                          hasTime={task.time.entries.length > 0}
                          hasSubtasks={task.subtasks.length > 0}
                        />
                      )
                    }
                    statusControl={
                      changes ? (
                        <SaveOnPickSelect
                          action={changeTaskStatusAction}
                          // The status the page showed: the change is refused when someone changed it first.
                          fields={{ task: reference, from: task.status }}
                          name="status"
                          saved={task.status}
                          options={TASK_STATUSES.map((status) => ({
                            value: status,
                            label: tStatus('label', { status }),
                          }))}
                          label={t('status')}
                          savingLabel={t('saving')}
                        />
                      ) : null
                    }
                    changeAssignees={
                      assigns && <ChangeTaskAssignees task={reference} choices={assignable} />
                    }
                    // One button that stays where it is, so the keyboard keeps its place when its text
                    // changes.
                    subscription={
                      subscribes && (
                        <RowAction
                          action={changeTaskSubscriptionAction}
                          fields={{ task: reference, subscribe: task.subscribed ? 'no' : 'yes' }}
                          label={task.subscribed ? t('unsubscribe') : t('subscribe')}
                        />
                      )
                    }
                    changeSubscribers={
                      subscribesOthers && (
                        <ChangeTaskSubscribers task={reference} choices={subscribable} />
                      )
                    }
                    milestoneMenu={
                      choices && task.milestone ? (
                        <MilestoneMenu
                          task={reference}
                          milestone={task.milestone}
                          milestones={choices.milestones}
                        />
                      ) : null
                    }
                    labelsMenu={
                      choices && task.labels.length > 0 ? (
                        <LabelsMenu
                          task={reference}
                          labels={task.labels}
                          choices={choices.labels}
                        />
                      ) : null
                    }
                  />
                  <TaskRequestsCard task={reference} view={requests} />
                  <TaskFiles task={task} />
                </div>

                <div className="xl:col-start-1 xl:row-start-2">
                  <Card title={t('activity')}>
                    {/* The newest entry comes first, so the comment form stands before it, where a new
              comment appears, set apart from the entries by a line. */}
                    <div className="flex flex-col gap-6">
                      {comments && (
                        <div
                          className={cn(
                            history.entries.length > 0 && 'border-b border-border pb-6',
                          )}
                        >
                          <CommentForm task={reference} attaching={attaching} />
                        </div>
                      )}
                      <TaskActivity
                        task={task}
                        address={address}
                        earlierHref={earlierHref}
                        attaching={attaching}
                      />
                    </div>
                  </Card>
                </div>
              </div>
            </MilestoneDialogHost>
          </TaskSections>
        </AttachmentViewer>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * The task page.
 */
export default function TaskPage({ params, searchParams }: PageProps<'/tasks/[reference]'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TaskContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
