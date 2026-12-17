/**
 * @file The Projects section of the app (decision 0088), declared once for
 * the sidebar (`NavLinks`) and the dashboard's tile (`Shortcuts`), like
 * Requests (`requests-section.ts`). It shows while projects are on, for the
 * staff who manage projects and everyone who sees a project that's worked
 * on (`showsProjects`). Its text is in `navigation.items` and
 * `dashboard.shortcuts`.
 */
import { FolderKanban } from 'lucide-react';

/**
 * The Projects section: every project the viewer may see. Its sidebar link
 * is current on its path and everything under it (a project, the form for a
 * new one), and on a task's page.
 */
const PROJECTS_SECTION = {
  key: 'projects',
  href: '/projects',
  icon: FolderKanban,
  // A task's page belongs to its project, though its address is its own.
  alsoOn: ['/tasks'],
} as const;

export default PROJECTS_SECTION;
