/**
 * @file Projects (decision 0088). This is the module's public API: whether
 * projects are on, who reads a project and what they may do there (and the
 * checks and locks a change to one of its tasks starts with, and the
 * conditions that find who reads it or works on it now), creating and
 * changing projects, deleting one for good, who's in them, their milestones and labels (and
 * reading those for a project's tasks and its overview), reading them for the pages, the
 * projects someone works on for a list that spans them (My tasks), and
 * whether someone gets the Projects section of the navigation. The code
 * lives in the files next to it, and nothing outside this folder imports
 * them directly.
 */
export {
  assertMayChange,
  assertNotArchived,
  getProjectAccess,
  getProjectAccessById,
  inProjectSql,
  type LockedProject,
  lockProjectForChange,
  type PersonColumns,
  type ProjectAccess,
  type ProjectRow,
  visibleProjects,
  worksOnProjectSql,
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
  addProjectLabel,
  archiveProjectLabel,
  changeProjectLabel,
  findProjectLabels,
  type LabelSummary,
  labelsByIds,
  labelsToChoose,
  type LabelView,
  listProjectLabels,
  restoreProjectLabel,
} from './labels';
export {
  addProjectMilestone,
  changeProjectMilestone,
  closeProjectMilestone,
  findProjectMilestone,
  listProjectMilestones,
  type MilestoneSummary,
  milestonesByIds,
  milestonesForOverview,
  milestonesToChoose,
  type MilestoneView,
  type OverviewMilestones,
  reopenProjectMilestone,
} from './milestones';
export {
  cancelProjectDeletion,
  finishProjectDeletion,
  lockProjectBeingDeleted,
  nextProjectToDelete,
  planProjectDeletion,
  startProjectDeletion,
} from './deletion';
export { default as companyProjectKeys } from './copy';
export { deletionPlannedEmailFor } from './deletion-notice';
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
export {
  commentsInAnyProject,
  projectsSeenBy,
  projectsWorkedOnBy,
  type ProjectsWorkedOn,
  seesProjectWithKey,
  worksOnAnyProject,
} from './worked-on';
export {
  assertProjectsOn,
  getProjectsEnabled,
  readProjectsEnabled,
  setProjectsEnabled,
} from './setting';
