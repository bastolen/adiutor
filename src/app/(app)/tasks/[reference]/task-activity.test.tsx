/**
 * @file Tests for a task's activity: its comments, a sentence for each kind
 * of change, for everyone assigned or removed and for every subtask or
 * parent added or removed, a milestone changed, a label added or removed, the "Edited" mark with the
 * staff's earlier versions, the Edit button a comment's author gets, a
 * comment's files and anchor, and the link to earlier activity.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TaskEntryView, TaskPerson, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import TaskActivity from './task-activity';

// An editable comment's editor sends its text through a server action.
vi.mock('./actions', () => ({
  deleteTaskVersionAction: vi.fn(),
  editTaskCommentAction: vi.fn(),
  editTaskDescriptionAction: vi.fn(),
  removeTaskAttachmentAction: vi.fn(),
}));
// The editor asks the server whom its text can mention.
vi.mock('../../_tasks/mention-actions', () => ({ taskMentionChoicesAction: vi.fn() }));
// The texts are shown with Adiutor's own address, whose staff pages they don't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z'), toFake: ['Date'] });
  return () => vi.useRealTimers();
});

/** The address of the task's page. */
const ADDRESS = 'https://adiutor.test/tasks/WR-12';

/** Someone on the staff, as someone at a company reads them. */
const SAM: TaskPerson = {
  userId: null,
  name: 'Sam Support',
  staff: true,
  isViewer: false,
  picture: null,
};

/** A milestone, as the history names it. */
const ALPHA = { id: 'm-1', name: 'Alpha', dueOn: null, closed: false };

/** Another milestone. */
const BETA = { id: 'm-2', name: 'Beta', dueOn: null, closed: false };

/** Someone at a company, who reads the page. */
const CASEY: TaskPerson = {
  userId: null,
  name: 'Casey Client',
  staff: false,
  isViewer: true,
  picture: null,
};

/**
 * An entry of a task's history.
 *
 * @param id - Its ID.
 * @param entry - What it is: a change of the status by Sam by default.
 * @returns The entry.
 */
function entryOf(id: string, entry: Partial<TaskEntryView> = {}): TaskEntryView {
  return {
    id,
    kind: 'status',
    author: SAM,
    createdAt: new Date('2026-12-16T10:00:00Z'),
    body: null,
    from: 'todo',
    to: 'in_progress',
    person: null,
    personIsAuthor: false,
    workerIsAuthor: false,
    otherTask: null,
    linkKind: null,
    time: null,
    milestone: null,
    fromMilestone: null,
    label: null,
    ...entry,
  };
}

/**
 * A task as its page loads it.
 *
 * @param entries - Its history, newest first.
 * @param total - How many entries it has in all.
 * @returns The task.
 */
function taskOf(entries: TaskEntryView[], total = entries.length): TaskView {
  return {
    reference: 'WR-12',
    title: 'Draw the banner',
    status: 'in_progress',
    priority: 'normal',
    dueOn: null,
    estimateMinutes: null,
    time: { entries: [], totalMinutes: 0, mayLog: false, mayLogForOthers: false },
    milestone: null,
    labels: [],
    choices: null,
    description: { text: '', format: 'markdown', editedAt: null },
    createdBy: SAM,
    assignees: [],
    subscribers: [],
    subscribed: false,
    parent: null,
    subtasks: [],
    checklist: [],
    links: [],
    createdAt: new Date('2026-12-15T09:00:00Z'),
    project: { key: 'WR', name: 'Website relaunch', archived: false },
    permissions: ['project:view', 'project:comment'],
    files: [],
    history: { entries, total, earlierChunks: 0 },
  };
}

/**
 * The texts of the activity's entries, in order.
 *
 * @returns One string per entry.
 */
const entryTexts = () =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('TaskActivity', () => {
  it('says so when nothing happened yet', () => {
    render(<TaskActivity task={taskOf([])} address={ADDRESS} earlierHref={null} />);

    expect(screen.getByText('No comments or changes yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows a comment with who wrote it and when, without a link for a reader at a company', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'comment',
            author: CASEY,
            body: { text: 'Which **colours**?', format: 'markdown', editedAt: null },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    const [item] = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(item).toHaveTextContent('Casey Client');
    expect(item).toHaveTextContent('You');
    expect(item).toHaveTextContent('2 hours ago');
    expect(item).toHaveTextContent('Which colours?');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
  });

  it.each<[string, Partial<TaskEntryView>, string]>([
    [
      'a new status',
      { kind: 'status', from: 'todo', to: 'in_review' },
      'Sam Support changed the status from To do to In review.',
    ],
    [
      'a new priority',
      { kind: 'priority', from: 'normal', to: 'high' },
      'Sam Support changed the priority from Normal to High.',
    ],
    [
      'a due date set',
      { kind: 'due', from: null, to: '2026-12-18' },
      'Sam Support set the due date to Fri, Dec 18, 2026.',
    ],
    [
      'a due date moved',
      { kind: 'due', from: '2026-12-18', to: '2026-12-21' },
      'Sam Support changed the due date from Fri, Dec 18, 2026 to Mon, Dec 21, 2026.',
    ],
    [
      'a due date removed',
      { kind: 'due', from: '2026-12-18', to: null },
      'Sam Support removed the due date.',
    ],
    [
      'a new title',
      { kind: 'title', from: 'Draw a banner', to: 'Draw the banner' },
      'Sam Support renamed the task from “Draw a banner” to “Draw the banner”.',
    ],
    [
      'an estimate set',
      { kind: 'estimate', from: null, to: '90' },
      'Sam Support set the estimate to 1 h 30 min.',
    ],
    [
      'an estimate changed',
      { kind: 'estimate', from: '90', to: '300' },
      'Sam Support changed the estimate from 1 h 30 min to 5 h.',
    ],
    [
      'an estimate taken off',
      { kind: 'estimate', from: '90', to: null },
      'Sam Support removed the estimate.',
    ],
    [
      'a status this version does not know',
      { kind: 'status', from: 'todo', to: 'parked' },
      'Sam Support changed the status from To do to parked.',
    ],
  ])('says what %s did in one sentence', (_, entry, sentence) => {
    render(
      <TaskActivity task={taskOf([entryOf('1', entry)])} address={ADDRESS} earlierHref={null} />,
    );

    expect(entryTexts()[0]).toContain(sentence);
  });

  /** Pat, someone at a company the reader is told of by name. */
  const PAT: TaskPerson = { ...CASEY, name: 'Pat Client', isViewer: false };

  /**
   * Time as a change left it.
   *
   * @param worker - Who worked it.
   * @returns The time.
   */
  const timeBy = (worker: TaskPerson) => ({
    worker,
    day: '2026-12-12',
    minutes: 90,
    description: 'Drew the banner',
  });

  it.each<[string, Partial<TaskEntryView>, string]>([
    [
      'their own time logged',
      { to: 'logged', time: timeBy(SAM), workerIsAuthor: true },
      'Sam Support logged 1 h 30 min worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'time logged for someone',
      { to: 'logged', time: timeBy(PAT) },
      'Sam Support logged 1 h 30 min that Pat Client worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'time logged for someone who goes by the same name',
      { to: 'logged', time: timeBy({ ...PAT, name: 'Sam Support' }) },
      'Sam Support logged 1 h 30 min that Sam Support worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'time logged for the reader',
      { to: 'logged', time: timeBy(CASEY) },
      'Sam Support logged 1 h 30 min that you worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'time logged for someone without a name',
      { to: 'logged', time: timeBy({ ...PAT, name: null }) },
      'Sam Support logged 1 h 30 min that someone worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'their own time corrected',
      { to: 'changed', time: timeBy(SAM), workerIsAuthor: true },
      'Sam Support corrected their time to 1 h 30 min worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'someone else’s time corrected',
      { to: 'changed', time: timeBy(PAT) },
      'Sam Support corrected Pat Client’s time to 1 h 30 min worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'their own time removed',
      { to: 'removed', time: timeBy(SAM), workerIsAuthor: true },
      'Sam Support removed the 1 h 30 min they worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
    [
      'someone else’s time removed',
      { to: 'removed', time: timeBy(PAT) },
      'Sam Support removed the 1 h 30 min Pat Client worked on Sat, Dec 12, 2026: “Drew the banner”.',
    ],
  ])('says what %s did, with a clock', (_, entry, sentence) => {
    render(
      <TaskActivity
        task={taskOf([entryOf('1', { kind: 'time', from: null, ...entry })])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()[0]).toContain(sentence);
    expect(
      within(screen.getByRole('list')).getByRole('listitem').querySelector('svg'),
    ).not.toBeNull();
  });

  it('says “You” for the reader’s own time, and leaves out time an entry lost', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'time',
            author: CASEY,
            to: 'logged',
            time: timeBy(CASEY),
            workerIsAuthor: true,
          }),
          entryOf('2', { kind: 'time', to: 'logged', time: null }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()).toHaveLength(1);
    expect(entryTexts()[0]).toContain(
      'You logged 1 h 30 min worked on Sat, Dec 12, 2026: “Drew the banner”.',
    );
  });

  it.each<[string, Partial<TaskEntryView>, string]>([
    ['someone assigned', { person: PAT }, 'Sam Support assigned Pat Client to this task.'],
    [
      'someone removed',
      { to: 'unassigned', person: PAT },
      'Sam Support removed Pat Client from this task.',
    ],
    ['the reader assigned', { person: CASEY }, 'Sam Support assigned you to this task.'],
    [
      'the reader removed',
      { to: 'unassigned', person: CASEY },
      'Sam Support removed you from this task.',
    ],
    [
      'who made it, assigned',
      { person: SAM, personIsAuthor: true },
      'Sam Support assigned themselves to this task.',
    ],
    [
      'who made it, removed',
      { to: 'unassigned', person: SAM, personIsAuthor: true },
      'Sam Support removed themselves from this task.',
    ],
    [
      'the reader’s own assignment of someone',
      { author: CASEY, person: PAT },
      'You assigned Pat Client to this task.',
    ],
    [
      'the reader assigning themselves',
      { author: CASEY, person: CASEY, personIsAuthor: true },
      'You assigned yourself to this task.',
    ],
    [
      'the reader removing themselves',
      { author: CASEY, to: 'unassigned', person: CASEY, personIsAuthor: true },
      'You removed yourself from this task.',
    ],
    [
      'someone without a name',
      { person: { ...PAT, name: null } },
      'Sam Support assigned someone to this task.',
    ],
    [
      'someone without a name, by the reader',
      { author: CASEY, to: 'unassigned', person: { ...PAT, name: null } },
      'You removed someone from this task.',
    ],
  ])('says whom an assignment is about in one sentence: %s', (_, entry, sentence) => {
    render(
      <TaskActivity
        task={taskOf([entryOf('1', { kind: 'assignees', from: null, to: 'assigned', ...entry })])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()[0]).toContain(sentence);
  });

  it('shows a comment’s files under it, and gives the comment its anchor', () => {
    const comment = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a01';
    renderInLocale(
      'en-US',
      <TaskActivity
        task={taskOf([
          entryOf(comment, {
            kind: 'comment',
            author: CASEY,
            body: {
              text: 'The logo.',
              format: 'markdown',
              editedAt: null,
              attachments: [
                {
                  id: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a',
                  name: 'logo.svg',
                  size: 2_000,
                  preview: false,
                  mayRemove: false,
                  removed: null,
                },
              ],
            },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByRole('link', { name: 'Download logo.svg, 2 kB' })).toHaveAttribute(
      'href',
      '/attachments/0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a',
    );
    // Where the Files card links to; focused only by that link, never by Tab.
    const entry = document.getElementById(`comment-${comment}`);
    expect(entry).toHaveAttribute('tabindex', '-1');
    expect(entry).toHaveTextContent('The logo.');
  });

  it('links both names of an assignment for a reader who got their IDs', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'assignees',
            author: { ...SAM, userId: 'user-1' },
            from: null,
            to: 'assigned',
            person: { ...PAT, userId: 'user-2' },
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByRole('link', { name: 'Sam Support' })).toHaveAttribute(
      'href',
      '/admin/users/user-1',
    );
    expect(screen.getByRole('link', { name: 'Pat Client' })).toHaveAttribute(
      'href',
      '/admin/users/user-2',
    );
  });

  it.each<[string, Partial<TaskEntryView>, string]>([
    [
      'a subtask added',
      { kind: 'subtasks', to: 'added' },
      'Sam Support added the subtask WR-13 “Pick the photos”.',
    ],
    [
      'a subtask removed',
      { kind: 'subtasks', to: 'removed' },
      'Sam Support removed the subtask WR-13 “Pick the photos”.',
    ],
    [
      'the task put under a parent',
      { kind: 'parent', to: 'added' },
      'Sam Support made this task a subtask of WR-13 “Pick the photos”.',
    ],
    [
      'the task taken off its parent',
      { kind: 'parent', to: 'removed' },
      'Sam Support removed this task from the subtasks of WR-13 “Pick the photos”.',
    ],
    [
      'a subtask the reader can’t be told of',
      { kind: 'subtasks', to: 'added', otherTask: null },
      'Sam Support added a subtask.',
    ],
    [
      'a parent the reader can’t be told of',
      { kind: 'parent', to: 'removed', otherTask: null, author: CASEY },
      'You removed this task from its parent task.',
    ],
    [
      'a related task linked',
      { kind: 'link', to: 'added', linkKind: 'related' },
      'Sam Support linked this task to WR-13 “Pick the photos”.',
    ],
    [
      'a related task unlinked',
      { kind: 'link', to: 'removed', linkKind: 'related', author: CASEY },
      'You unlinked this task from WR-13 “Pick the photos”.',
    ],
    [
      'a task this one blocks',
      { kind: 'link', to: 'added', linkKind: 'blocks' },
      'Sam Support marked this task as blocking WR-13 “Pick the photos”.',
    ],
    [
      'a task this one no longer blocks',
      { kind: 'link', to: 'removed', linkKind: 'blocks' },
      'Sam Support marked this task as no longer blocking WR-13 “Pick the photos”.',
    ],
    [
      'a task this one is blocked by',
      { kind: 'link', to: 'added', linkKind: 'blocked_by', author: CASEY },
      'You marked this task as blocked by WR-13 “Pick the photos”.',
    ],
    [
      'a task this one is no longer blocked by',
      { kind: 'link', to: 'removed', linkKind: 'blocked_by' },
      'Sam Support marked this task as no longer blocked by WR-13 “Pick the photos”.',
    ],
    [
      'a linked task the reader can’t be told of',
      { kind: 'link', to: 'added', linkKind: 'blocks', otherTask: null },
      'Sam Support linked this task to another task.',
    ],
  ])('says what %s did, naming the other task', (_, entry, sentence) => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            from: null,
            otherTask: { reference: 'WR-13', title: 'Pick the photos' },
            ...entry,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()[0]).toContain(sentence);
    const link = screen.queryByRole('link', { name: 'WR-13' });
    if (entry.otherTask === null) {
      expect(link).not.toBeInTheDocument();
    } else {
      expect(link).toHaveAttribute('href', '/tasks/WR-13');
    }
  });

  it.each([
    [
      'puts the task in a milestone',
      { milestone: BETA, fromMilestone: null },
      'Sam Support put this task in the milestone “Beta”.',
    ],
    [
      'moves the task between milestones',
      { milestone: BETA, fromMilestone: ALPHA },
      'Sam Support moved this task from the milestone “Alpha” to “Beta”.',
    ],
    [
      'takes the task out of its milestone',
      { milestone: null, fromMilestone: ALPHA },
      'Sam Support removed this task from the milestone “Alpha”.',
    ],
    [
      'changes the milestone without naming it for a reader who can’t be told which',
      { milestone: null, fromMilestone: null },
      'Sam Support changed the milestone of this task.',
    ],
  ])('says who %s', (_name, milestones, text) => {
    render(
      <TaskActivity
        task={taskOf([entryOf('e-1', { kind: 'milestone', from: null, to: null, ...milestones })])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByRole('listitem')).toHaveTextContent(text);
  });

  it('says which label was added or removed, in a badge, and leaves one it can’t name unnamed', () => {
    const design = { key: 'design', name: 'Design', tone: 'blue', archived: false } as const;
    render(
      <TaskActivity
        task={taskOf([
          entryOf('e-1', { kind: 'labels', from: null, to: 'added', label: design }),
          entryOf('e-2', { kind: 'labels', from: null, to: 'removed', label: design }),
          entryOf('e-3', { kind: 'labels', from: null, to: 'added', label: null }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Sam Support added the label Design.');
    expect(items[1]).toHaveTextContent('Sam Support removed the label Design.');
    expect(items[2]).toHaveTextContent('Sam Support added a label.');
    expect(within(items[0] as HTMLElement).getByText('Design')).toBeInTheDocument();
  });

  it('says “You” for the reader’s own milestone and label changes', () => {
    const me = { ...SAM, isViewer: true };
    render(
      <TaskActivity
        task={taskOf([
          entryOf('e-1', { kind: 'milestone', author: me, from: null, to: null, milestone: BETA }),
          entryOf('e-2', {
            kind: 'labels',
            author: me,
            from: null,
            to: 'added',
            label: { key: 'design', name: 'Design', tone: 'blue', archived: false },
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('You put this task in the milestone “Beta”.');
    expect(items[1]).toHaveTextContent('You added the label Design.');
  });

  it('leaves out an entry of a kind this version doesn’t know', () => {
    render(
      <TaskActivity
        task={taskOf([entryOf('2', { kind: 'archived' as TaskEntryView['kind'] }), entryOf('1')])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()).toHaveLength(1);
    expect(entryTexts()[0]).toContain('Sam Support changed the status from To do to In progress.');
  });

  it('says “You” for the reader’s own change, and “Someone” for a person without a name', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('2', { author: CASEY }),
          entryOf('1', { author: { ...SAM, name: null } }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()[0]).toContain('You changed the status from To do to In progress.');
    expect(entryTexts()[1]).toContain('Someone changed the status from To do to In progress.');
  });

  it('links the name of who made a change for a reader who got their ID', () => {
    render(
      <TaskActivity
        task={taskOf([entryOf('1', { author: { ...SAM, userId: 'user-1' } })])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByRole('link', { name: 'Sam Support' })).toHaveAttribute(
      'href',
      '/admin/users/user-1',
    );
  });

  it('never links a title, even one that looks like an address', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', { kind: 'title', from: 'Banner', to: 'See https://adiutor.dev/docs' }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(entryTexts()[0]).toContain('to “See https://adiutor.dev/docs”.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('gives a comment its author may edit an Edit button', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'comment',
            author: CASEY,
            body: {
              text: 'On it.',
              format: 'markdown',
              editedAt: null,
              edit: { markdown: 'On it.', edits: 0 },
            },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByRole('button', { name: 'Edit comment' })).toBeInTheDocument();
  });

  it('marks an edited comment, and opens its earlier versions for the staff', async () => {
    const user = userEvent.setup();
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'comment',
            body: {
              text: 'On it, today.',
              format: 'markdown',
              editedAt: new Date('2026-12-16T11:00:00Z'),
              versions: [
                {
                  id: 'first',
                  deleted: false,
                  text: 'On it.',
                  format: 'markdown',
                  editedBy: SAM,
                  at: new Date('2026-12-16T11:00:00Z'),
                },
              ],
            },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Edited' }));

    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' });
    expect(dialog).toHaveTextContent('Sam Support changed this on Dec 16, 2026, 11:00.');
    expect(dialog).toHaveTextContent('On it.');
    // Every version is there: nothing says some aren't.
    expect(dialog).not.toHaveTextContent('older version');
  });

  it('says how many older versions there are besides the ones it shows', async () => {
    const user = userEvent.setup();
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'comment',
            body: {
              text: 'On it, today.',
              format: 'markdown',
              editedAt: new Date('2026-12-16T11:00:00Z'),
              versions: [
                {
                  id: 'first',
                  deleted: false,
                  text: 'On it.',
                  format: 'markdown',
                  editedBy: SAM,
                  at: new Date('2026-12-16T11:00:00Z'),
                },
              ],
              olderVersions: 31,
            },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Edited' }));

    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' });
    expect(dialog.querySelectorAll('li')).toHaveLength(1);
    expect(dialog).toHaveTextContent("31 older versions aren't shown.");
  });

  it('marks an edited comment with a word for a reader without its versions', () => {
    render(
      <TaskActivity
        task={taskOf([
          entryOf('1', {
            kind: 'comment',
            body: {
              text: 'On it, today.',
              format: 'markdown',
              editedAt: new Date('2026-12-16T11:00:00Z'),
            },
            from: null,
            to: null,
          }),
        ])}
        address={ADDRESS}
        earlierHref={null}
      />,
    );

    expect(screen.getByText('Edited')).toHaveAttribute('title', 'Edited Dec 16, 2026, 11:00');
    expect(screen.queryByRole('button', { name: 'Edited' })).not.toBeInTheDocument();
  });

  it('ends with a link to earlier activity that says how much more there is', () => {
    render(
      <TaskActivity
        task={taskOf([entryOf('2'), entryOf('1')], 52)}
        address={ADDRESS}
        earlierHref="/tasks/WR-12?earlier=1"
      />,
    );

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(within(items[2] ?? document.body).getByRole('link')).toHaveAttribute(
      'href',
      '/tasks/WR-12?earlier=1',
    );
    expect(items[2]).toHaveTextContent('Show earlier activity (50 more)');
  });

  it.each([
    ['nl-NL', 'Sam Support heeft de status gewijzigd van Te doen naar Bezig.'],
    ['es-ES', 'Sam Support cambió el estado de Por hacer a En curso.'],
  ] as const)('says what changed in the reader’s language: %s', (locale, sentence) => {
    renderInLocale(
      locale,
      <TaskActivity task={taskOf([entryOf('1')])} address={ADDRESS} earlierHref={null} />,
    );

    expect(entryTexts()[0]).toContain(sentence);
  });

  it.each([
    ['nl-NL', 'Sam Support heeft je aan deze taak toegewezen.'],
    ['es-ES', 'Sam Support te asignó esta tarea.'],
  ] as const)(
    'says whom an assignment is about in the reader’s language: %s',
    (locale, sentence) => {
      renderInLocale(
        locale,
        <TaskActivity
          task={taskOf([
            entryOf('1', { kind: 'assignees', from: null, to: 'assigned', person: CASEY }),
          ])}
          address={ADDRESS}
          earlierHref={null}
        />,
      );

      expect(entryTexts()[0]).toContain(sentence);
    },
  );
});
