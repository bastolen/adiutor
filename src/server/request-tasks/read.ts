/**
 * @file What a page shows of the links between requests and tasks (decision
 * 0089): a task's requests and a request's tasks, each only to a reader of
 * both. A task's page shows the linked requests its reader may read (the
 * requests module decides), a request's page the linked tasks in projects
 * its reader sees (the tasks module decides, nothing while projects are
 * off), and either one offers changes only to those who work on both.
 */
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import {
  mayLinkRequests,
  readableRequest,
  readableRequests,
  type RequestSeenElsewhere,
} from '../requests';
import {
  listProjectsForNewTask,
  type ProjectForNewTask,
  requestHasAllTasks,
  requestIdsOfTask,
  type RequestTaskView,
  tasksOfRequest,
} from '../tasks';

/** A request linked to a task, as the task's page shows it. */
export type TaskRequestView = Omit<RequestSeenElsewhere, 'id' | 'mayLink'> & {
  /** Whether the reader may remove the link: they work on both. */
  mayRemove: boolean;
};

/** The requests linked to a task, as its page shows them. */
export interface TaskRequestsView {
  /** The request prefix, to show their numbers. */
  prefix: string;
  /** Whether the reader is one of the staff, who see each request's company. */
  staff: boolean;
  /** The linked requests the reader may read, lowest number first. */
  requests: TaskRequestView[];
  /** Whether the reader may link a request: they work on the task's project and on requests. */
  mayLink: boolean;
}

/**
 * The requests linked to a task that its reader may read.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param taskRef - The task, as its address names it.
 * @returns What the task's page shows.
 * @throws {ServiceError} `not_found` when the reader may not see the task.
 */
export async function requestsOfTask(
  ctx: ServiceContext,
  actor: Actor,
  taskRef: string,
): Promise<TaskRequestsView> {
  const linked = await requestIdsOfTask(ctx, actor, taskRef);
  const seen = await readableRequests(ctx, actor, linked.requestIds);
  return {
    prefix: seen.prefix,
    staff: seen.staff,
    // The ID stays on the server: the page names a request by its number.
    requests: seen.requests.map(({ id, mayLink, ...request }) => ({
      ...request,
      mayRemove: linked.mayChange && mayLink,
    })),
    mayLink: linked.mayChange && mayLinkRequests(actor),
  };
}

/** A task linked to a request, as the request's page shows it. */
export type RequestTaskLinkView = Omit<RequestTaskView, 'mayChange'> & {
  /** Whether the reader may remove the link: they work on both. */
  mayRemove: boolean;
};

/** The tasks linked to a request, as its page shows them. */
export interface RequestTasksView {
  /** The linked tasks in projects the reader sees, by project key and number. */
  tasks: RequestTaskLinkView[];
  /**
   * The projects the reader may make a task in from the request, and link
   * one of theirs to it: none for someone who may not change the request's
   * links, or who works on no project.
   */
  projects: ProjectForNewTask[];
  /**
   * Whether no more tasks can be linked to it, counting every link, also in
   * projects the reader doesn't see (decision 0090); only for a reader who
   * may link, else `false`.
   */
  full: boolean;
}

/**
 * The tasks linked to a request that its reader sees, and the projects
 * they may link one from.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param requestRef - The request's number or ID.
 * @returns What the request's page shows.
 * @throws {ServiceError} `not_found` when the reader may not see the request.
 */
export async function tasksOfRequestPage(
  ctx: ServiceContext,
  actor: Actor,
  requestRef: string,
): Promise<RequestTasksView> {
  const seen = await readableRequest(ctx, actor, requestRef);
  const tasks = await tasksOfRequest(ctx, actor, seen.id);
  const projects = seen.mayLink ? await listProjectsForNewTask(ctx, actor) : [];
  return {
    tasks: tasks.map(({ mayChange, ...linked }) => ({
      ...linked,
      mayRemove: seen.mayLink && mayChange,
    })),
    projects,
    full: projects.length > 0 && (await requestHasAllTasks(ctx, seen.id)),
  };
}
