/**
 * @file What a copy of a company's data holds of its projects (decisions 0102
 * and 0103): `project.json` for each project, and for each task `task.json`
 * with its whole history and its files under their own names. Texts are
 * Markdown with each mention as "@" and the name, as in `request.json`;
 * people are named as the project's pages name them to the copy's reader, and
 * earlier versions of texts are never in it.
 */
import { mentionsAsText, nameStoredMentions } from '@/lib/requests';

import type { ProjectView } from '../projects';
import type {
  TaskEntryView,
  TaskLabelView,
  TaskMilestoneView,
  TaskPerson,
  TaskTextView,
  TaskView,
} from '../tasks';
import type { NewEntry } from './parts';
import { jsonFile } from './request-json';
import { zipNames } from './zip-path';

/** A project's milestones and labels, as its pages list them. */
export interface ProjectContents {
  /** Its milestones, closed ones too. */
  milestones: readonly {
    id: string;
    name: string;
    description: string;
    dueOn: string | null;
    closedAt: Date | null;
  }[];
  /** Its labels, archived ones too. */
  labels: readonly TaskLabelView[];
}

/**
 * Someone a task names.
 *
 * @param person - As the tasks give them.
 * @returns The answer: their name, which side they're on, and their ID where the reader gets it.
 */
function personOf(person: TaskPerson) {
  return {
    name: person.name,
    side: person.staff ? 'staff' : 'company',
    ...(person.userId !== null && { userId: person.userId }),
  };
}

/**
 * A task's text in Markdown, each of its mentions as "@" and the name.
 *
 * @param text - As the tasks give it.
 * @returns The Markdown.
 */
function markdownOf(text: TaskTextView): string {
  return mentionsAsText(nameStoredMentions(text.text, (id) => text.mentions?.[id]?.name ?? null));
}

/**
 * A milestone a task names.
 *
 * @param milestone - The milestone, or `null`.
 * @returns The answer, or `null`.
 */
function milestoneOf(milestone: TaskMilestoneView | null) {
  return milestone && { name: milestone.name, dueOn: milestone.dueOn, closed: milestone.closed };
}

/**
 * A label a task names.
 *
 * @param label - The label.
 * @returns The answer.
 */
function labelOf(label: TaskLabelView) {
  return { key: label.key, name: label.name, archived: label.archived };
}

/**
 * Turns a project into its file in the copy, `project.json`.
 *
 * @param project - The project, as the copy's reader gets it.
 * @param contents - Its milestones and labels.
 * @param companyId - The company the copy is of: the staff's copy names a deactivated company
 *   only when it's this one, as the company's own copy does (decision 0103).
 * @returns The entry for the ZIP.
 */
export function projectEntry(
  project: ProjectView,
  contents: ProjectContents,
  companyId: string,
): NewEntry {
  return {
    path: `projects/${project.key}/project.json`,
    content: jsonFile({
      key: project.key,
      name: project.name,
      description: project.description,
      archived: project.archived,
      createdAt: project.createdAt.toISOString(),
      lead: project.lead && { name: project.lead.name, staff: project.lead.staff },
      members: project.members.map(({ name, role }) => ({ name, ...(role && { role }) })),
      companies: project.companies
        .filter(({ id, deactivated }) => !deactivated || id === companyId)
        .map(({ name, level }) => ({ name, level })),
      milestones: contents.milestones.map((milestone) => ({
        name: milestone.name,
        description: milestone.description,
        dueOn: milestone.dueOn,
        closedAt: milestone.closedAt?.toISOString() ?? null,
      })),
      labels: contents.labels.map(labelOf),
    }),
  };
}

/**
 * Turns a task into its files in the copy: `task.json`, and each attached
 * file under its own name.
 *
 * @param projectKey - Its project's key.
 * @param view - The task, as the copy's reader gets it.
 * @param entries - Its whole history, the oldest first.
 * @returns The entries for the ZIP.
 */
export function taskEntries(
  projectKey: string,
  view: TaskView,
  entries: readonly TaskEntryView[],
): NewEntry[] {
  const folder = `projects/${projectKey}/tasks/${view.reference}`;
  const names = zipNames(view.files.map(({ name }) => name));
  const files = view.files.map((file, index) => ({
    id: file.id,
    entryId: file.comment?.id ?? null,
    size: file.size,
    name: file.name,
    path: `files/${names[index] ?? file.id}`,
  }));
  /**
   * The files of one text.
   *
   * @param entryId - The comment, or `null` for the description.
   * @returns Their names, sizes and paths, from the task's folder.
   */
  const filesOf = (entryId: string | null) =>
    files
      .filter((file) => file.entryId === entryId)
      .map(({ name, size, path }) => ({ name, size, path }));

  const json = {
    reference: view.reference,
    title: view.title,
    status: view.status,
    priority: view.priority,
    dueOn: view.dueOn,
    estimateMinutes: view.estimateMinutes,
    createdAt: view.createdAt.toISOString(),
    createdBy: personOf(view.createdBy),
    description: markdownOf(view.description),
    files: filesOf(null),
    assignees: view.assignees.map(personOf),
    subscribers: view.subscribers.map(personOf),
    milestone: milestoneOf(view.milestone),
    labels: view.labels.map(labelOf),
    parent: view.parent && { reference: view.parent.reference, title: view.parent.title },
    subtasks: view.subtasks.map((subtask) => ({
      reference: subtask.reference,
      title: subtask.title,
      status: subtask.status,
    })),
    links: view.links.map((link) => ({
      reference: link.reference,
      title: link.title,
      kind: link.kind,
    })),
    checklist: view.checklist.map((item) => ({
      text: item.text,
      checkedAt: item.checkedAt?.toISOString() ?? null,
      checkedBy: item.checkedBy && personOf(item.checkedBy),
    })),
    time: {
      totalMinutes: view.time.totalMinutes,
      entries: view.time.entries.map((entry) => ({
        day: entry.day,
        worker: personOf(entry.worker),
        minutes: entry.minutes,
        description: entry.description,
      })),
    },
    history: entries.map((entry) => ({
      kind: entry.kind,
      at: entry.createdAt.toISOString(),
      by: personOf(entry.author),
      ...(entry.body && { text: markdownOf(entry.body), files: filesOf(entry.id) }),
      ...(entry.from !== null && { from: entry.from }),
      ...(entry.to !== null && { to: entry.to }),
      ...(entry.person && { person: personOf(entry.person) }),
      ...(entry.otherTask && {
        task: { reference: entry.otherTask.reference, title: entry.otherTask.title },
      }),
      ...(entry.linkKind !== null && { linkKind: entry.linkKind }),
      ...(entry.milestone && { milestone: milestoneOf(entry.milestone) }),
      ...(entry.fromMilestone && { fromMilestone: milestoneOf(entry.fromMilestone) }),
      ...(entry.label && { label: labelOf(entry.label) }),
      ...(entry.time && {
        time: {
          day: entry.time.day,
          worker: personOf(entry.time.worker),
          minutes: entry.time.minutes,
          description: entry.time.description,
        },
      }),
    })),
  };
  return [
    { path: `${folder}/task.json`, content: jsonFile(json) },
    ...files.map(({ id, size, path }) => ({ path: `${folder}/${path}`, attachmentId: id, size })),
  ];
}
