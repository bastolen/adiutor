/**
 * @file The board of requests across companies (`/requests/board`), or of
 * one company on its page (`/companies/<URL name>/board`), on the server: it
 * loads what the list loads and reads the same filters
 * (`loadRequestFilters`), loads the lanes (`listBoard`) and renders each
 * card's content, then hands the lanes to the browser part (`board.tsx`),
 * which moves cards. Its text comes from `requests` (the lanes' names, the
 * cards' labels, `requests.board`) and `common.board` (the cards per lane).
 */
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';

import { PageSizeLinks } from '@/components/ui/pagination';
import RelativeTime from '@/components/ui/relative-time';
import RowLink from '@/components/ui/row-link';
import cn from '@/lib/cn';
import { formatList } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';
import {
  BOARD_LANES,
  type BoardLaneState,
  formatRequestNumber,
  laneAudience,
  ONLY_STATUS_PARAM,
  type RequestAudience,
  requestPath,
  type RequestStatus,
} from '@/lib/requests';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { PAGE_SIZES } from '@/lib/tables/table-state';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getInternalRequestPermissions } from '@/server/authz';
import { type BoardCard, listBoard } from '@/server/requests';

import Board, { type BoardCardView } from './board';
import InternalLabel from './internal-label';
import loadRequestFilters from './load-request-filters';
import { DeadlineBadge, PriorityBadge, ReopenedBadge, StatusBadge } from './request-badges';
import { RequestFilterBar, viewParams } from './request-filters';
import { PeopleAvatars, personName, type SideNames } from './request-person';
import RequestViewToggle, {
  REQUEST_VIEW_PATHS,
  type RequestViewPaths,
} from './request-view-toggle';
import RequestsHeader from './requests-header';
import SearchFound from './search-found';
import TagBadge from './tag-badge';

/** The statuses whose words depend on who reads them. */
const WORDED_STATUSES: readonly RequestStatus[] = ['waiting', 'proposed'];

/**
 * What a card says above its footer: its number and type, its title (a link
 * stretched over the card, so the whole card opens the request), its
 * company when the reader sees several, and the labels that apply: the
 * priority (the staff only: the service gives no one else one), Reopened,
 * its SLA deadlines that ask for attention or stand still (for every reader),
 * every tag it has (the staff only, wrapping onto more lines as needed),
 * and its status in its own words when they differ from its lane's (someone
 * who is a Client of one company and a Watcher of another reads "Waiting
 * for your company" on the second's cards in "Waiting for your reply").
 * With a search, it says where the search found the request when that's
 * outside its title and number.
 *
 * @param props - Component props.
 * @param props.card - The card's request.
 * @param props.reference - Its number as people see it.
 * @param props.showsCompany - Whether to name its company.
 * @param props.audience - The words its lane is in.
 * @param props.names - The names that stand in for someone without one.
 */
function CardBody({
  card,
  reference,
  showsCompany,
  audience,
  names,
}: {
  card: BoardCard;
  reference: string;
  showsCompany: boolean;
  audience: RequestAudience;
  names: SideNames;
}) {
  const ownWords = WORDED_STATUSES.includes(card.status) && card.audience !== audience;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span
        className={cn(
          'flex flex-wrap items-center gap-x-2 text-xs wrap-anywhere text-muted-foreground',
          // Room for the grip a card that can be dragged gets from tablet width, in its corner.
          card.moves.length > 0 && 'md:pr-7',
        )}
      >
        <span className="font-mono">{reference}</span>
        <span aria-hidden="true">·</span>
        <span>{card.typeName}</span>
      </span>
      {/* The link covers the whole card, so the card is one click target. It isn't dragged
          itself: a drag from the grip moves the card, never the link's address. */}
      <span className="text-sm">
        <RowLink href={requestPath(reference)} draggable={false}>
          {card.title}
        </RowLink>
      </span>
      {showsCompany && (
        <span className="text-xs wrap-anywhere text-muted-foreground">
          {card.company ? card.company.name : <InternalLabel />}
        </span>
      )}
      {/* Where a search found it, when that's outside its title and number. */}
      {card.found && (
        <SearchFound found={card.found} names={{ ...names, company: card.company?.name ?? '' }} />
      )}
      {(card.priority ||
        card.reopened ||
        ownWords ||
        card.deadlineLabels.length > 0 ||
        card.tags.length > 0) && (
        <span className="flex flex-wrap items-center gap-1.5">
          {card.priority && <PriorityBadge priority={card.priority} />}
          {card.reopened && <ReopenedBadge />}
          {ownWords && <StatusBadge status={card.status} audience={card.audience} wrap />}
          {card.deadlineLabels.map((label) => (
            <DeadlineBadge key={label.kind} label={label} />
          ))}
          {card.tags.map((tag) => (
            <TagBadge key={tag.key} name={tag.name} tone={tag.tone} wrap />
          ))}
        </span>
      )}
    </div>
  );
}

/**
 * A card's footer: who it's assigned to, as avatars with each name on hover
 * (in a copy of the card's link, above the stretched one, left out of the
 * keyboard's and screen readers' way, which get the names as text), and
 * when it last had activity.
 *
 * @param props - Component props.
 * @param props.card - The card's request.
 * @param props.reference - Its number as people see it, for its address.
 * @param props.names - The names that stand in for someone without one.
 * @param props.locale - The reader's language, to list the names.
 */
function CardMeta({
  card,
  reference,
  names,
  locale,
}: {
  card: BoardCard;
  reference: string;
  names: SideNames;
  locale: Locale;
}) {
  const t = useTranslations('requests');
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {card.assignees.length > 0 && (
        <>
          <Link
            href={requestPath(reference)}
            tabIndex={-1}
            aria-hidden="true"
            draggable={false}
            className="relative z-10 inline-flex w-fit"
          >
            <PeopleAvatars people={card.assignees} names={names} />
          </Link>
          <span className="sr-only">
            {t('list.assignedToNames', {
              names: formatList(
                card.assignees.map((person) => personName(person, names)),
                locale,
              ),
            })}
          </span>
        </>
      )}
      <span>
        <span className="sr-only">{t('board.lastActivity')}</span>{' '}
        <RelativeTime date={card.lastActivityAt} />
      </span>
    </span>
  );
}

/**
 * Props for {@link RequestBoard}.
 */
interface RequestBoardProps {
  /** The page's query parameters: the search, the filters, the sort and the cards per lane. */
  searchParams: SearchParams;
  /** The viewer. */
  actor: Actor;
  /**
   * The company whose board this is (its URL name), on a company's own page.
   * Without it, the board covers every company the viewer sees, and can be
   * filtered by one.
   */
  company?: string;
  /**
   * Where the board and its list are: what the board's links (the filters,
   * the cards per lane, the toggle) and each lane's "See all" are built
   * from. Defaults to the requests across companies'.
   */
  paths?: RequestViewPaths;
}

/**
 * The board of the requests the viewer may see across companies, or of one
 * company's on its page: the same header as the list (with the List | Board
 * toggle; on a company's page the company's header is above it, so only the
 * toggle), the list's filter bar without its status links (the lanes are
 * the statuses) and with "Cards per lane" (25, 50 or 100, as links, like the
 * list's rows per page), and the lanes, in five columns (Waiting and Closed
 * hold two lanes each, a half each). Lanes aren't tables, so they have no
 * pages: an open lane shows the first cards in the list's sort, a closed one
 * its latest five, and a lane with more links to the list of them all ("See
 * all 132": `?only=` with the board's filters and sort, on the company's
 * list for a company's board).
 *
 * Each lane is named in the words of the viewer's strongest part
 * (`laneAudience`: the staff's, or "Waiting for your reply" for someone who
 * takes part in a company), and a card whose company addresses them
 * otherwise says its status in its own words.
 *
 * @returns The header (or the toggle), the filters and the board.
 */
export default async function RequestBoard({
  searchParams,
  actor,
  company = undefined,
  paths = REQUEST_VIEW_PATHS,
}: RequestBoardProps) {
  const [{ companies, settings, assignable, types, tags, filters }, locale, t, tRequests, tTables] =
    await Promise.all([
      loadRequestFilters(actor, searchParams, company),
      getLocale(),
      getTranslations('common.board'),
      getTranslations('requests'),
      getTranslations('tables'),
    ]);
  const board = await listBoard(appContext, actor, {
    search: filters.search,
    company: company ?? filters.company,
    type: filters.type,
    priority: filters.priority,
    assignee: filters.assignee,
    deadline: filters.deadline,
    tags: filters.tags,
    outcome: filters.outcome,
    month: filters.month,
    sort: filters.requested.sort,
    dir: filters.requested.dir,
    size: filters.requested.size,
  });

  const params = viewParams(filters);
  const state = { ...filters.requested, page: 1 };
  const boardTable = createPageUrl(paths.board, params, tTables).table(filters.definition, state);
  // "See all" opens the list with the board's filters, sort and size, and the lane's status.
  const listTable = createPageUrl(paths.list, params, tTables).table(filters.definition, state);
  const audience = laneAudience([
    filters.audience,
    ...board.lanes.flatMap(({ items }) => items.map((card) => card.audience)),
  ]);
  const names = Object.fromEntries(
    BOARD_LANES.map((status) => [status, tRequests('status', { status, audience })]),
  ) as Record<RequestStatus, string>;
  const seeAll = Object.fromEntries(
    BOARD_LANES.map((status) => [status, listTable.withParams({ [ONLY_STATUS_PARAM]: status })]),
  ) as Record<RequestStatus, string>;
  const sideNames: SideNames = { company: '', staff: settings.staffName };
  const lanes = board.lanes.map((lane): BoardLaneState<BoardCardView> => ({
    status: lane.status,
    total: lane.total,
    items: lane.items.map((card) => {
      const reference = formatRequestNumber(settings.prefix, card.number);
      return {
        id: card.id,
        number: card.number,
        reference,
        status: card.status,
        moves: card.moves,
        audience: card.audience,
        internal: card.company === null,
        body: (
          <CardBody
            card={card}
            reference={reference}
            showsCompany={filters.showsCompany}
            audience={audience}
            names={sideNames}
          />
        ),
        meta: <CardMeta card={card} reference={reference} names={sideNames} locale={locale} />,
      };
    }),
  }));
  // The staff who work on requests may also raise an internal one.
  const canRaise =
    companies.some(({ canRaise: may }) => may) ||
    (!company && getInternalRequestPermissions(actor).has('requests:contribute'));

  return (
    <>
      {company ? (
        <RequestViewToggle view="board" filters={filters} paths={paths} />
      ) : (
        <RequestsHeader
          actor={actor}
          staffName={settings.staffName}
          canRaise={canRaise}
          view="board"
          filters={filters}
        />
      )}
      <RequestFilterBar
        filters={filters}
        table={boardTable}
        actor={actor}
        companies={companies}
        types={types}
        assignable={assignable}
        tags={tags}
        showStatusTabs={false}
      >
        <PageSizeLinks
          label={t('cardsPerLane')}
          groupLabel={t('cardsPerLane')}
          optionLabel={(size) => t('cardsPerLaneOption', { size })}
          sizes={PAGE_SIZES.map((size) => ({
            size,
            href: boardTable.sizeHref(size),
            current: size === board.size,
          }))}
        />
      </RequestFilterBar>
      <Board lanes={lanes} names={names} seeAll={seeAll} staffName={settings.staffName} />
    </>
  );
}
