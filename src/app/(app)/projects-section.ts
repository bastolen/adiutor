/**
 * @file The Projects section of the app (decision 0088), declared once for
 * the sidebar (`NavLinks`) and the dashboard's tiles (`Shortcuts`), like
 * Requests (`requests-section.ts`): Projects, and My tasks after it. Projects
 * shows while projects are on, for the staff who manage projects and
 * everyone who sees a project that's worked on (`showsProjects`); My tasks
 * for whoever works on one, who may be assigned its tasks (`showsMyTasks`),
 * its tile only while open tasks are assigned to them.
 * Their text is in `navigation.items` and `dashboard.shortcuts`.
 */
import { FolderKanban, ListTodo } from 'lucide-react';

import { MY_TASKS_PATH } from '@/lib/tasks';

/**
 * The Projects section: every project the viewer may see. Its sidebar link
 * is current on its path and everything under it (a project, the form for a
 * new one), and on a task's page.
 */
const PROJECTS_SECTION = {
  key: 'projects',
  href: '/projects',
  icon: FolderKanban,
  // A task's page belongs to its project, though its address is its own; `/tasks` itself is
  // My tasks.
  alsoUnder: [MY_TASKS_PATH],
} as const;

/**
 * My tasks: the tasks assigned to the viewer across their projects. Its
 * sidebar link is current on its own path only, since a task's page under it
 * belongs to the task's project.
 */
export const MY_TASKS_SECTION = {
  key: 'myTasks',
  href: MY_TASKS_PATH,
  icon: ListTodo,
  exact: true,
} as const;

export default PROJECTS_SECTION;
