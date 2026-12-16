/**
 * @file The projects list, served at `/projects` (decision 0088): the
 * projects the viewer may see, worked on or archived, searchable, sortable
 * and paginated. Everyone who sees a project gets it while projects are on;
 * the staff who manage projects also get "New project". While projects are
 * off it's the 404 page, like every project page.
 */
import { ChevronRight, FolderKanban, Plus } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import PageHeader from '@/components/ui/page-header';
import { paginationFooter } from '@/components/ui/pagination';
import RowLink from '@/components/ui/row-link';
import SearchForm from '@/components/ui/search-form';
import SegmentedNav from '@/components/ui/segmented-nav';
import { PageSkeleton } from '@/components/ui/skeleton';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import formatDate from '@/lib/format';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { PROJECTS_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { getActor, getGlobalPermissions } from '@/server/authz';
import { checkedPageMetadata } from '@/server/page-metadata';
import { listProjects, readProjectsEnabled } from '@/server/projects';

/** The list's two views: the projects worked on, and the archived ones. */
const PROJECT_FILTERS = ['active', 'archived'] as const;

/** One of the list's views. */
type ProjectFilter = (typeof PROJECT_FILTERS)[number];

/**
 * Page metadata: "Projects · Adiutor" while projects are on, and the 404
 * page's title while they're off, when everyone gets the 404 page.
 */
// i18n-check t('projects.list.title')
export const generateMetadata = checkedPageMetadata('projects.list.title', async () =>
  (await readProjectsEnabled(appContext.db)) ? {} : null,
);

/**
 * Searchable, sortable and paginated table of the projects the viewer may
 * see. Its text comes from `projects.list`.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: `q` is the search text, `filter=archived` shows
 *   the archived projects; the table's sort and page (see `PROJECTS_TABLE`).
 */
async function ProjectList({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [locale, timeZone, t] = await Promise.all([
    getLocale(),
    getTimeZone(),
    getTranslations('projects.list'),
  ]);
  const actor = await getActor();
  if (!(await readProjectsEnabled(appContext.db))) {
    notFound();
  }
  const params = await searchParams;
  const search = searchParam(params.q)?.trim() ?? '';
  const filter: ProjectFilter = searchParam(params.filter) === 'archived' ? 'archived' : 'active';
  const requested = parseTableState(PROJECTS_TABLE, params);
  const projects = await listProjects(appContext, actor, {
    search,
    archived: filter === 'archived',
    ...requested,
  });
  // Filter before search in links, the order the search form submits them in.
  const table = createPageUrl(
    '/projects',
    { filter: filter === 'active' ? undefined : filter, q: search },
    await getTranslations('tables'),
  ).table(PROJECTS_TABLE, { ...requested, page: projects.page });
  const manages = getGlobalPermissions(actor).has('projects:manage');
  const newButton = manages && (
    <Button asChild>
      <Link href="/projects/new">
        <Plus aria-hidden="true" className="size-4" />
        {t('new')}
      </Link>
    </Button>
  );

  let empty = {
    title: t('empty.none.title'),
    description: manages ? t('empty.none.manager') : t('empty.none.description'),
  };
  if (search) {
    empty = {
      title: t('empty.search.title'),
      description: t('empty.search.description', { search }),
    };
  } else if (filter === 'archived') {
    empty = {
      title: t('empty.archived.title'),
      description: t('empty.archived.description'),
    };
  }

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} actions={newButton} />

      <div className="flex flex-col gap-4">
        {/* The search, with Sort beside it, on a row that wraps only on phones (where Sort just
            says Sort): the search gives up room first, so a longer sort only narrows it. */}
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <SearchForm
            id="project-search"
            label={t('searchLabel')}
            placeholder={t('searchPlaceholder')}
            defaultValue={search}
            hiddenFields={{
              ...(filter === 'active' ? {} : { filter }),
              ...table.hiddenFields(),
            }}
          />
          {projects.total > 0 && (
            <div className="shrink-0 sm:ml-auto">
              <SortMenu label={t('rows')} options={table.sortOptions()} />
            </div>
          )}
        </div>
        {/* Active or archived on a row of its own, so neither moves the search or Sort. */}
        <SegmentedNav
          label={t('filters.label')}
          items={PROJECT_FILTERS.map((value) => ({
            href: table.withParams({ filter: value === 'active' ? undefined : value }),
            label: t('filters.option', { filter: value }),
            current: value === filter,
          }))}
        />
      </div>

      <Card flush footer={paginationFooter(table, projects, t('rows'))}>
        {projects.total === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title={empty.title}
            description={empty.description}
            action={!search && filter === 'active' && newButton ? newButton : undefined}
          />
        ) : (
          <Table
            caption={table.caption(
              t('caption', { filter, matching: search ? 'yes' : 'no', search }),
              projects,
            )}
          >
            <thead>
              <tr>
                <Th className="w-28">{t('columns.key')}</Th>
                <Th aria-sort={table.ariaSort('name')}>{t('columns.name')}</Th>
                {/* Below tablet width the lead and the companies go under the name. */}
                <Th className="hidden md:table-cell">{t('columns.lead')}</Th>
                <Th className="hidden md:table-cell">{t('columns.companies')}</Th>
                <Th aria-sort={table.ariaSort('created')} className="hidden lg:table-cell">
                  {t('columns.created')}
                </Th>
                <Th>
                  <span className="sr-only">{t('columns.open')}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {projects.items.map((listed) => {
                const lead = listed.lead ?? (
                  <span className="text-muted-foreground">{t('noLead')}</span>
                );
                return (
                  <Tr key={listed.key} className="group relative">
                    <Td className="font-mono text-sm font-medium whitespace-nowrap">
                      {listed.key}
                    </Td>
                    <Td>
                      <div className="flex min-w-0 flex-col">
                        {/* The link covers the whole row, so the row is one click target. */}
                        <RowLink href={`/projects/${listed.key}`}>
                          <span className="wrap-anywhere">{listed.name}</span>
                        </RowLink>
                        {/* Below tablet width, the lead and the companies go here. */}
                        <span className="text-xs wrap-anywhere text-muted-foreground md:hidden">
                          {listed.lead
                            ? t('leadUnderName', { name: listed.lead })
                            : t('noLeadUnderName')}
                        </span>
                        <span className="text-xs text-muted-foreground md:hidden">
                          {t('companiesUnderName', { count: listed.companies })}
                        </span>
                        {/* Below laptop width, when it was created goes here. */}
                        <span className="text-xs text-muted-foreground lg:hidden">
                          {t('createdOn', {
                            date: formatDate(listed.createdAt, locale, timeZone),
                          })}
                        </span>
                      </div>
                    </Td>
                    <Td className="hidden wrap-anywhere md:table-cell">{lead}</Td>
                    <Td className="hidden text-muted-foreground tabular-nums md:table-cell">
                      {t('companiesCount', { count: listed.companies })}
                    </Td>
                    <Td className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                      {formatDate(listed.createdAt, locale, timeZone)}
                    </Td>
                    <Td className="w-10 text-right">
                      <ChevronRight
                        aria-hidden="true"
                        className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      />
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

/**
 * The projects page.
 */
export default function ProjectsPage({ searchParams }: PageProps<'/projects'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProjectList searchParams={searchParams} />
    </Suspense>
  );
}
