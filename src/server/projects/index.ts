/**
 * @file Projects (decision 0088). This is the module's public API: whether
 * projects are on, who reads a project and what they may do there (and the
 * checks and locks a change to one of its tasks starts with), creating and
 * changing projects, who's in them, reading them for the pages, and
 * whether someone gets the Projects section of the navigation. The code
 * lives in the files next to it, and nothing outside this folder imports
 * them directly.
 */
export {
  assertMayChange,
  getProjectAccess,
  type LockedProject,
  lockProjectForChange,
  type ProjectAccess,
  type ProjectRow,
  visibleProjects,
} from './access';
export {
  addProjectMember,
  changeCompanyLevel,
  type CompanyChoice,
  endProjectMemberships,
  giveCompanyAccess,
  listProjectChoices,
  type MemberChoice,
  type ProjectChoices,
  removeCompanyAccess,
  removeProjectMember,
} from './people';
export {
  archiveProject,
  createProject,
  describeProject,
  lockProjectKeys,
  projectHasKey,
  renameProject,
  restoreProject,
  setProjectLead,
  takeTaskNumber,
} from './projects';
export {
  getProject,
  type LeadChoice,
  listLeadChoices,
  listProjects,
  type ListProjectsOptions,
  type ProjectCompanyView,
  type ProjectLeadView,
  type ProjectListItem,
  type ProjectMemberView,
  type ProjectView,
} from './read';
export { default as showsProjects } from './navigation';
export { getProjectsEnabled, readProjectsEnabled, setProjectsEnabled } from './setting';
