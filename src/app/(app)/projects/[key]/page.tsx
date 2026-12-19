/**
 * @file A project's Overview, served at `/projects/[key]` (decision 0094),
 * numbers first: on the left its tasks per status, its milestones with how
 * far each is, the workload (each person's open tasks) and what it's about
 * (its description); on the right the overdue tasks, then who's in it: its
 * lead, its staff members and the companies given access, each with its
 * level. The cards stack on a narrow screen, the left column first. The
 * numbers come from `readProjectOverview` and link to the Tasks list.
 * Everyone who may see the project gets it; people are named, never shown
 * with an address, and linked to their page only for the staff, whom the
 * service gives their IDs. Who may edit the description does it here too,
 * with the pencil beside it (`EditableDescription`).
 */
import { getTimeZone, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Avatar from '@/components/ui/avatar';
import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import MarkdownText from '@/components/ui/markdown/markdown-text';
import { PageSkeleton } from '@/components/ui/skeleton';
import { readableWidth } from '@/components/ui/styles';
import TextLink from '@/components/ui/text-link';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import cn from '@/lib/cn';
import ClientMessages from '@/lib/i18n/client-messages';
import type { RequestTextFormat } from '@/lib/requests';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { PROJECT_WORKLOAD_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import type { ProjectCompanyView, ProjectLeadView, ProjectMemberView } from '@/server/projects';
import { readProjectOverview } from '@/server/tasks';

import LevelBadge from '../../_projects/level-badge';
import { projectPageMetadata, requireProject } from '../../_projects/load-project';
import EditableDescription from './editable-description';
import MilestonesCard from './milestones-card';
import OverdueCard from './overdue-card';
import tasksLinkFor from './overview-links';
import OverviewTasksCard from './overview-tasks-card';
import WorkloadCard from './workload-card';

/**
 * Page metadata: "Overview · <project> · Adiutor" for those who may see the
 * project, and the 404 page's title for everyone else. The layout's title
 * template doesn't reach the page in its own route segment, so this title
 * names the project itself.
 */
// i18n-check t('projects.overview.title')
export const generateMetadata = projectPageMetadata(async (project) => {
  const t = await getTranslations('projects.overview');
  return { title: t('title', { project: project.name }) };
});

/**
 * A person's name, linked to their page when the service gave their ID (the
 * staff), with their picture's initials.
 *
 * @param props - Component props.
 * @param props.id - Their user ID, or `null` for a reader who may not open their page.
 * @param props.name - Their name.
 * @param props.staff - Whether they're on the staff, which their initials show in the brand colour.
 */
function PersonName({ id, name, staff }: { id: string | null; name: string; staff: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar name={name} size="xs" brand={staff} />
      {id ? (
        <TextLink href={`/admin/users/${id}`} className="wrap-anywhere">
          {name}
        </TextLink>
      ) : (
        <span className="wrap-anywhere">{name}</span>
      )}
    </span>
  );
}

/**
 * A project's description in the format it was stored with, as a request's text is shown: a
 * plain text as it was written, a Markdown text formatted (as written when formatting it would
 * cost too much).
 *
 * @param props - The description.
 * @param props.text - Its text.
 * @param props.format - Its format.
 * @returns The description.
 */
function ProjectDescription({ text, format }: { text: string; format: RequestTextFormat }) {
  const asWritten = <p className={cn('text-sm whitespace-pre-wrap', readableWidth)}>{text}</p>;
  if (format !== 'markdown') {
    return asWritten;
  }
  return (
    <MarkdownText
      text={text}
      id="project-description"
      className={readableWidth}
      fallback={asWritten}
    />
  );
}

/**
 * The project's lead and its staff members, each by name. Its text comes
 * from `projects.overview.people`.
 *
 * @param props - Component props.
 * @param props.lead - The lead, or `null` without one.
 * @param props.members - The staff members.
 */
async function PeopleCard({
  lead,
  members,
}: {
  lead: ProjectLeadView | null;
  members: readonly ProjectMemberView[];
}) {
  const [t, tRoles] = await Promise.all([
    getTranslations('projects.overview.people'),
    getTranslations('roles'),
  ]);
  return (
    <Card title={t('title')}>
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">{t('lead')}</h3>
          {lead ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <PersonName id={lead.id} name={lead.name} staff={lead.staff} />
              {!lead.counts && <Badge tone="warning">{t('leadDoesNotCount')}</Badge>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('noLead')}</p>
          )}
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">{t('members')}</h3>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noMembers')}</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {members.map((member, index) => (
                <li
                  // Without IDs (company readers), two people may share a name: the list never
                  // reorders in the browser, so its order keeps each row apart.
                  key={member.id ?? `member-${index}`}
                  className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
                >
                  <PersonName id={member.id} name={member.name} staff />
                  {member.role && (
                    <span className="text-xs text-muted-foreground">
                      {tRoles(`${member.role}.label`)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Card>
  );
}

/**
 * The companies given access, each by name with its level; a deactivated
 * one (which only the staff see listed) says so. Its text comes from
 * `projects.overview.companies`.
 *
 * @param props - Component props.
 * @param props.companies - The companies.
 */
async function CompaniesCard({ companies }: { companies: readonly ProjectCompanyView[] }) {
  const t = await getTranslations('projects.overview.companies');
  return (
    <Card title={t('title')}>
      {companies.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {companies.map((company, index) => (
            <li
              // Without IDs (company readers), two companies may share a name: the list never
              // reorders in the browser, so its order keeps each row apart.
              key={company.id ?? `company-${index}`}
              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={company.name} size="xs" />
                {company.id ? (
                  <TextLink href={`/companies/${company.id}`} className="wrap-anywhere">
                    {company.name}
                  </TextLink>
                ) : (
                  <span className="wrap-anywhere">{company.name}</span>
                )}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {company.deactivated && <Badge tone="danger">{t('deactivated')}</Badge>}
                <LevelBadge level={company.level} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Loads the project and its numbers, and shows its tasks, milestones and
 * workload with its description in the left column, and its overdue tasks
 * with who's in it in the right one. Its text comes from `projects.overview`.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the project's key.
 * @param props.searchParams - Query parameters: `created=1` right after it was created.
 */
async function Overview({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ key }, query, t, tTables, timeZone] = await Promise.all([
    params,
    searchParams,
    getTranslations('projects.overview'),
    getTranslations('tables'),
    getTimeZone(),
  ]);
  const { project, permissions, actor } = await requireProject(key);
  const requested = parseTableState(PROJECT_WORKLOAD_TABLE, query);
  const overview = await readProjectOverview(appContext, actor, project.key, {
    timeZone,
    workload: requested,
  });
  const tasksLink = tasksLinkFor(project.key, tTables);
  // Set by the redirect after the project was created; not part of any link on this page.
  const created = searchParam(query.created) === '1';
  // An archived project's description stays as it is, and projects are read-only while signed in
  // as someone.
  const edits = permissions.has('project:edit') && !project.archived && actor.signedInAs === null;
  const { lead } = project;
  const description = project.description ? (
    <ProjectDescription text={project.description} format={project.descriptionFormat} />
  ) : (
    <p className="text-sm text-muted-foreground">{t('about.none')}</p>
  );

  return (
    <>
      {created && <ToastOnArrival message={t('created')} param="created" />}
      <div className="flex flex-col gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <OverviewTasksCard
            projectKey={project.key}
            archived={project.archived}
            permissions={permissions}
            actor={actor}
            overview={overview}
            tasksLink={tasksLink}
          />
          <MilestonesCard
            projectKey={project.key}
            archived={project.archived}
            permissions={permissions}
            signedInAs={actor.signedInAs !== null}
            milestones={overview.milestones}
            timeZone={timeZone}
            tasksLink={tasksLink}
          />
          {overview.workload && (
            <WorkloadCard
              workload={overview.workload}
              table={createPageUrl(`/projects/${project.key}`, {}, tTables).table(
                PROJECT_WORKLOAD_TABLE,
                { ...requested, page: overview.workload.people.page },
              )}
              tasksLink={tasksLink}
            />
          )}
          <Card title={t('about.title')} description={t('about.description', { key: project.key })}>
            {edits ? (
              <ClientMessages namespaces={['projects.overview.about.edit']}>
                <EditableDescription project={project.key} markdown={project.description}>
                  {description}
                </EditableDescription>
              </ClientMessages>
            ) : (
              description
            )}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {overview.overdue && (
            <OverdueCard overdue={overview.overdue} timeZone={timeZone} tasksLink={tasksLink} />
          )}
          <PeopleCard lead={lead} members={project.members} />
          <CompaniesCard companies={project.companies} />
        </div>
      </div>
    </>
  );
}

/**
 * A project's Overview.
 */
export default function ProjectOverviewPage({
  params,
  searchParams,
}: PageProps<'/projects/[key]'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <Overview params={params} searchParams={searchParams} />
    </Suspense>
  );
}
